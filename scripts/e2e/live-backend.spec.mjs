import { chromium, expect, test } from '@playwright/test';

const baseUrl = process.env.CRICPULSE_BASE_URL;
const matchId = process.env.CRICPULSE_MATCH_ID;
const initialScoreText = process.env.CRICPULSE_INITIAL_SCORE;
const expectedScoreText = process.env.CRICPULSE_EXPECTED_SCORE;
const timeoutMs = Number(process.env.CRICPULSE_WAIT_TIMEOUT_MS || 300_000);

function parseScore(value, label) {
  const match = String(value || '')
    .trim()
    .match(/^(\d+)\s*\/\s*(\d+)$/);
  if (!match) {
    throw new Error(
      label + ' must use runs/wickets format, for example 46/1',
    );
  }
  return { runs: Number(match[1]), wickets: Number(match[2]) };
}

function normalizeText(value) {
  return String(value || '').replace(/\s+/g, '');
}

function readMessageFrame(raw) {
  const normalized = String(raw)
    .replace(/\r\n/g, '\n')
    .replace(/^\n+/, '');
  if (!normalized.startsWith('MESSAGE\n')) return null;

  const separator = normalized.indexOf('\n\n');
  if (separator < 0) return null;

  const body = normalized.slice(separator + 2).split('\0', 1)[0].trim();
  if (!body) return null;

  try {
    const payload = JSON.parse(body);
    if (!Number.isFinite(Number(payload.eventVersion))) return null;
    return payload;
  } catch {
    return null;
  }
}

test(
  'live backend score reaches independent Match Centre and OBS browser viewers',
  async () => {
    expect(baseUrl, 'CRICPULSE_BASE_URL is required').toBeTruthy();
    expect(matchId, 'CRICPULSE_MATCH_ID is required').toBeTruthy();

    const initial = parseScore(
      initialScoreText,
      'CRICPULSE_INITIAL_SCORE',
    );
    const expected = parseScore(
      expectedScoreText,
      'CRICPULSE_EXPECTED_SCORE',
    );
    expect(timeoutMs).toBeGreaterThan(0);

    const browser = await chromium.launch({ headless: true });
    const contexts = await Promise.all([
      browser.newContext(),
      browser.newContext(),
    ]);
    const pages = await Promise.all(
      contexts.map((context) => context.newPage()),
    );
    const received = pages.map(() => []);
    const startedAt = Date.now();

    try {
      const snapshotResponse = await contexts[0].request.get(
        new URL(
          '/api/public/matches/' +
            encodeURIComponent(matchId) +
            '/broadcast-state',
          baseUrl,
        ).toString(),
      );
      expect(
        snapshotResponse.ok(),
        'public broadcast-state endpoint must return HTTP 2xx',
      ).toBeTruthy();

      const snapshot = await snapshotResponse.json();
      const scoreRows = Array.isArray(snapshot.innings)
        ? snapshot.innings
        : [];
      const currentScore = scoreRows
        .map((row) => row.score || row)
        .filter(
          (row) =>
            row && Number.isFinite(Number(row.eventVersion)),
        )
        .sort(
          (a, b) =>
            Number(b.eventVersion) - Number(a.eventVersion),
        )[0];

      expect(
        currentScore,
        'broadcast snapshot must contain a versioned innings score',
      ).toBeTruthy();
      expect(Number(currentScore.runs)).toBe(initial.runs);
      expect(Number(currentScore.wickets)).toBe(initial.wickets);
      const baselineVersion = Number(currentScore.eventVersion);

      pages.forEach((page, pageIndex) => {
        page.on('websocket', (socket) => {
          if (!new URL(socket.url()).pathname.endsWith('/ws')) return;
          socket.on('framereceived', (frame) => {
            const payload = readMessageFrame(frame);
            if (payload) received[pageIndex].push(payload);
          });
        });
      });

      await Promise.all([
        pages[0].goto(
          new URL(
            '/match/' + encodeURIComponent(matchId),
            baseUrl,
          ).toString(),
        ),
        pages[1].goto(
          new URL(
            '/broadcast/' +
              encodeURIComponent(matchId) +
              '/overlay?mode=strip',
            baseUrl,
          ).toString(),
        ),
      ]);

      const publicScore = pages[0].locator('.score');
      const obsScore = pages[1].locator('.legacy-score');

      await expect
        .poll(
          async () => normalizeText(await publicScore.innerText()),
          {
            timeout: 30_000,
            message: 'public Match Centre should load the starting score',
          },
        )
        .toContain(initial.runs + '/' + initial.wickets);

      await expect
        .poll(
          async () => normalizeText(await obsScore.innerText()),
          {
            timeout: 30_000,
            message: 'OBS overlay should load the starting score',
          },
        )
        .toContain(initial.runs + '/' + initial.wickets);

      await expect
        .poll(
          async () => normalizeText(await publicScore.innerText()),
          {
            timeout: timeoutMs,
            message:
              'waiting for the scorer to commit the expected score to Match Centre',
            intervals: [250, 500, 1000, 2000],
          },
        )
        .toContain(expected.runs + '/' + expected.wickets);

      await expect
        .poll(
          async () => normalizeText(await obsScore.innerText()),
          {
            timeout: timeoutMs,
            message:
              'waiting for the same committed score to render in OBS overlay',
            intervals: [250, 500, 1000, 2000],
          },
        )
        .toContain(expected.runs + '/' + expected.wickets);

      await expect
        .poll(
          () =>
            received.every((messages) =>
              messages.some(
                (message) =>
                  Number(message.eventVersion) > baselineVersion &&
                  Number(message.runs) === expected.runs &&
                  Number(message.wickets) === expected.wickets,
              ),
            ),
          {
            timeout: timeoutMs,
            message:
              'both independent browsers must receive the live STOMP revision',
            intervals: [250, 500, 1000, 2000],
          },
        )
        .toBeTruthy();

      const latestVersions = received.map((messages) =>
        Math.max(
          ...messages.map((message) => Number(message.eventVersion)),
        ),
      );
      expect(latestVersions[0]).toBe(latestVersions[1]);

      const latestEvents = received.map((messages, index) =>
        messages.find(
          (message) =>
            Number(message.eventVersion) === latestVersions[index],
        ),
      );
      expect(Number(latestEvents[0].runs)).toBe(expected.runs);
      expect(Number(latestEvents[0].wickets)).toBe(expected.wickets);
      expect(latestEvents[0].eventId).toBeTruthy();
      expect(latestEvents[0].eventId).toBe(latestEvents[1].eventId);

      console.log(
        JSON.stringify(
          {
            result: 'PASS',
            matchId,
            baselineVersion,
            committedVersion: latestVersions[0],
            expectedScore: expected.runs + '/' + expected.wickets,
            publicViewerEvents: received[0].length,
            obsViewerEvents: received[1].length,
            bothIndependentViewersConverged: true,
            observedUpdateWaitMs: Date.now() - startedAt,
            note:
              'Observed wait time is an end-to-end test duration, not a production latency SLO.',
          },
          null,
          2,
        ),
      );
    } finally {
      await Promise.all(contexts.map((context) => context.close()));
      await browser.close();
    }
  },
);
