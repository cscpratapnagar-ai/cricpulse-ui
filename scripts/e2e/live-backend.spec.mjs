import { chromium, expect, test } from '@playwright/test';

const baseUrl = process.env.CRICPULSE_BASE_URL;
const matchId = process.env.CRICPULSE_MATCH_ID;
const timeoutMs = Number(process.env.CRICPULSE_WAIT_TIMEOUT_MS || 300_000);

function parseScore(value, label) {
  const match = String(value || '')
    .trim()
    .match(/^(\d+)\s*\/\s*(\d+)$/);
  if (!match) throw new Error(label + ' must use runs/wickets format, e.g. 46/1');
  return { runs: Number(match[1]), wickets: Number(match[2]) };
}

function normalizeText(value) {
  return String(value || '').replace(/\s+/g, '');
}

function parseStompFrame(raw) {
  const frame = String(raw).replace(/\r\n/g, '\n').replace(/^\n+/, '');
  const separator = frame.indexOf('\n\n');
  if (separator < 0) return null;

  const lines = frame.slice(0, separator).split('\n');
  const command = lines.shift()?.trim();
  if (!command) return null;

  const headers = {};
  for (const line of lines) {
    if (!line) continue;
    const index = line.indexOf(':');
    if (index <= 0) continue;
    const key = line.slice(0, index);
    if (!(key in headers)) headers[key] = line.slice(index + 1);
  }

  const body = frame
    .slice(separator + 2)
    .split('\0', 1)[0]
    .trim();
  return { command, headers, body };
}

function parseScoreMessage(frame) {
  const parsed = parseStompFrame(frame);
  if (parsed?.command !== 'MESSAGE' || !parsed.body) return null;
  try {
    const event = JSON.parse(parsed.body);
    if (!Number.isFinite(Number(event.eventVersion))) return null;
    return { destination: parsed.headers.destination, event };
  } catch {
    return null;
  }
}

async function waitForScore(locator, score, message, timeout) {
  await expect
    .poll(async () => normalizeText(await locator.innerText()), {
      timeout,
      message,
      intervals: [250, 500, 1000, 2000],
    })
    .toContain(score);
}

test('live backend score reaches subscribed Match Centre and OBS browser viewers', async () => {
  expect(baseUrl, 'CRICPULSE_BASE_URL is required').toBeTruthy();
  expect(matchId, 'CRICPULSE_MATCH_ID is required').toBeTruthy();

  const initial = parseScore(process.env.CRICPULSE_INITIAL_SCORE, 'CRICPULSE_INITIAL_SCORE');
  const expected = parseScore(process.env.CRICPULSE_EXPECTED_SCORE, 'CRICPULSE_EXPECTED_SCORE');
  const reconnectExpected = parseScore(
    process.env.CRICPULSE_RECONNECT_EXPECTED_SCORE,
    'CRICPULSE_RECONNECT_EXPECTED_SCORE',
  );
  expect(timeoutMs).toBeGreaterThanOrEqual(10_000);

  const browser = await chromium.launch({ headless: true });
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  const pages = await Promise.all(contexts.map((context) => context.newPage()));
  const received = pages.map(() => []);
  const sessions = pages.map(() => ({
    connected: false,
    subscribed: false,
    connectedCount: 0,
    subscriptionCount: 0,
    closeCount: 0,
    socketUrl: null,
  }));
  const startedAt = Date.now();

  try {
    const snapshotUrl = new URL(
      '/api/public/matches/' + encodeURIComponent(matchId) + '/broadcast-state',
      baseUrl,
    );
    const response = await contexts[0].request.get(snapshotUrl.toString());
    expect(response.ok(), 'broadcast-state must return HTTP 2xx').toBeTruthy();

    const snapshot = await response.json();
    const scoreRows = Array.isArray(snapshot.innings) ? snapshot.innings : [];
    const currentScore = scoreRows
      .map((row) => row.score || row)
      .filter(
        (row) =>
          row &&
          row.inningsId &&
          row.matchId === matchId &&
          Number.isFinite(Number(row.eventVersion)),
      )
      .sort((a, b) => Number(b.eventVersion) - Number(a.eventVersion))[0];

    expect(
      currentScore,
      'snapshot must contain a versioned innings score for this match',
    ).toBeTruthy();
    expect(Number(currentScore.runs)).toBe(initial.runs);
    expect(Number(currentScore.wickets)).toBe(initial.wickets);

    const inningsId = currentScore.inningsId;
    const destination = '/topic/public/innings/' + inningsId;
    const baselineVersion = Number(currentScore.eventVersion);

    pages.forEach((page, index) => {
      page.on('websocket', (socket) => {
        const url = new URL(socket.url());
        if (url.pathname !== '/ws') return;
        sessions[index].socketUrl = socket.url();
        socket.on('close', () => {
          sessions[index].closeCount += 1;
        });

        socket.on('framesent', (frame) => {
          const parsed = parseStompFrame(frame);
          if (parsed?.command === 'SUBSCRIBE' && parsed.headers.destination === destination) {
            sessions[index].subscribed = true;
            sessions[index].subscriptionCount += 1;
          }
        });

        socket.on('framereceived', (frame) => {
          const parsed = parseStompFrame(frame);
          if (parsed?.command === 'CONNECTED') {
            sessions[index].connected = true;
            sessions[index].connectedCount += 1;
            return;
          }
          const message = parseScoreMessage(frame);
          if (
            message?.destination === destination &&
            message.event.inningsId === inningsId &&
            message.event.matchId === matchId
          ) {
            received[index].push(message.event);
          }
        });
      });
    });

    await Promise.all([
      pages[0].goto(new URL('/match/' + encodeURIComponent(matchId), baseUrl).toString()),
      pages[1].goto(
        new URL(
          '/broadcast/' + encodeURIComponent(matchId) + '/overlay?mode=strip',
          baseUrl,
        ).toString(),
      ),
    ]);

    const publicScore = pages[0].locator('.score');
    const obsScore = pages[1].locator('.legacy-score');
    await waitForScore(
      publicScore,
      initial.runs + '/' + initial.wickets,
      'Match Centre should load the initial score',
      30_000,
    );
    await waitForScore(
      obsScore,
      initial.runs + '/' + initial.wickets,
      'OBS overlay should load the initial score',
      30_000,
    );

    await expect
      .poll(() => sessions.every((session) => session.connected && session.subscribed), {
        timeout: 30_000,
        message: 'both browsers must complete STOMP CONNECTED and subscribe to ' + destination,
        intervals: [100, 250, 500, 1000],
      })
      .toBeTruthy();

    console.log(
      'READY: both independent browser sessions are connected and subscribed to ' + destination,
    );

    await waitForScore(
      publicScore,
      expected.runs + '/' + expected.wickets,
      'waiting for the scorer to commit the expected score to Match Centre',
      timeoutMs,
    );
    await waitForScore(
      obsScore,
      expected.runs + '/' + expected.wickets,
      'waiting for the same score to render in OBS overlay',
      timeoutMs,
    );

    await expect
      .poll(
        () =>
          received.every((events) =>
            events.some(
              (event) =>
                Number(event.eventVersion) > baselineVersion &&
                Number(event.runs) === expected.runs &&
                Number(event.wickets) === expected.wickets,
            ),
          ),
        {
          timeout: timeoutMs,
          message:
            'both browsers must receive the newer live STOMP event from the public innings topic',
          intervals: [250, 500, 1000, 2000],
        },
      )
      .toBeTruthy();

    const versions = received.map((events) =>
      Math.max(...events.map((event) => Number(event.eventVersion))),
    );
    expect(versions[0]).toBe(versions[1]);

    const latest = received.map((events, index) =>
      events.find((event) => Number(event.eventVersion) === versions[index]),
    );
    expect(Number(latest[0].runs)).toBe(expected.runs);
    expect(Number(latest[0].wickets)).toBe(expected.wickets);
    expect(latest[0].eventId).toBeTruthy();
    expect(latest[0].eventId).toBe(latest[1].eventId);

    const firstCommittedVersion = versions[0];
    const firstConnectionCounts = sessions.map((session) => session.connectedCount);
    const firstSubscriptionCounts = sessions.map((session) => session.subscriptionCount);
    const reconnectStartedAt = Date.now();

    console.log('NETWORK INTERRUPTION: taking both independent viewer contexts offline');
    await Promise.all(contexts.map((context) => context.setOffline(true)));
    await expect
      .poll(() => sessions.every((session) => session.closeCount > 0), {
        timeout: 30_000,
        message: 'both browser WebSocket connections must close during the network interruption',
        intervals: [100, 250, 500, 1000],
      })
      .toBeTruthy();

    await Promise.all(contexts.map((context) => context.setOffline(false)));
    await expect
      .poll(
        () =>
          sessions.every(
            (session, index) =>
              session.connectedCount > firstConnectionCounts[index] &&
              session.subscriptionCount > firstSubscriptionCounts[index],
          ),
        {
          timeout: 60_000,
          message: 'both viewers must reconnect and re-subscribe to the public innings topic',
          intervals: [250, 500, 1000, 2000],
        },
      )
      .toBeTruthy();

    console.log(
      'READY_AFTER_RECONNECT: both viewers reconnected and re-subscribed; record the second score now',
    );

    await waitForScore(
      publicScore,
      reconnectExpected.runs + '/' + reconnectExpected.wickets,
      'waiting for the post-reconnect score in Match Centre',
      timeoutMs,
    );
    await waitForScore(
      obsScore,
      reconnectExpected.runs + '/' + reconnectExpected.wickets,
      'waiting for the post-reconnect score in OBS overlay',
      timeoutMs,
    );
    await expect
      .poll(
        () =>
          received.every((events) =>
            events.some(
              (event) =>
                Number(event.eventVersion) > firstCommittedVersion &&
                Number(event.runs) === reconnectExpected.runs &&
                Number(event.wickets) === reconnectExpected.wickets,
            ),
          ),
        {
          timeout: timeoutMs,
          message: 'both reconnected viewers must receive the newer committed STOMP event',
          intervals: [250, 500, 1000, 2000],
        },
      )
      .toBeTruthy();

    const recoveredEvents = received.map(
      (events) =>
        events
          .filter(
            (event) =>
              Number(event.eventVersion) > firstCommittedVersion &&
              Number(event.runs) === reconnectExpected.runs &&
              Number(event.wickets) === reconnectExpected.wickets,
          )
          .sort((a, b) => Number(b.eventVersion) - Number(a.eventVersion))[0],
    );
    expect(Number(recoveredEvents[0].eventVersion)).toBe(Number(recoveredEvents[1].eventVersion));
    expect(recoveredEvents[0].eventId).toBeTruthy();
    expect(recoveredEvents[0].eventId).toBe(recoveredEvents[1].eventId);

    const reconnectDurationMs = Date.now() - reconnectStartedAt;
    console.log(
      JSON.stringify(
        {
          reconnectResult: 'PASS',
          reconnectExpectedScore: reconnectExpected.runs + '/' + reconnectExpected.wickets,
          reconnectCommittedVersion: recoveredEvents[0].eventVersion,
          reconnectEventId: recoveredEvents[0].eventId,
          reconnectDurationMs,
          viewerReconnects: sessions.map((session) => ({
            connectedCount: session.connectedCount,
            subscriptionCount: session.subscriptionCount,
            closeCount: session.closeCount,
          })),
        },
        null,
        2,
      ),
    );

    console.log(
      JSON.stringify(
        {
          result: 'PASS',
          matchId,
          inningsId,
          destination,
          baselineVersion,
          committedVersion: versions[0],
          expectedScore: expected.runs + '/' + expected.wickets,
          reconnectExpectedScore: reconnectExpected.runs + '/' + reconnectExpected.wickets,
          reconnectDurationMs: Date.now() - reconnectStartedAt,
          viewers: sessions.map((session) => ({
            socketUrl: session.socketUrl,
            connected: session.connected,
            subscribed: session.subscribed,
          })),
          publicViewerEvents: received[0].length,
          obsViewerEvents: received[1].length,
          bothIndependentViewersConverged: true,
          observedUpdateWaitMs: Date.now() - startedAt,
          note: 'Observed wait is not a production latency SLO.',
        },
        null,
        2,
      ),
    );
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
    await browser.close();
  }
});
