import { expect, test } from '@playwright/test';

const match = {
  id: 'match-e2e',
  name: 'CricPulse Browser Cup',
  format: 'T20',
  status: 'LIVE',
  totalOvers: 20,
  teamAId: 'team-a',
  teamBId: 'team-b',
  teamAName: 'Falcons',
  teamBName: 'Titans',
  currentInningsId: 'innings-e2e',
};

const innings = {
  inningsId: 'innings-e2e',
  matchId: 'match-e2e',
  inningsNumber: 1,
  battingTeamId: 'team-a',
  bowlingTeamId: 'team-b',
  runs: 42,
  wickets: 1,
  legalBalls: 24,
  status: 'LIVE',
};

const score = {
  ...innings,
  totalOvers: 20,
  eventVersion: 24,
  strikerId: 'batter-a',
  strikerName: 'A Batter',
  nonStrikerId: 'batter-b',
  nonStrikerName: 'B Batter',
  currentBowlerId: 'bowler-a',
  currentBowlerName: 'C Bowler',
  recentBalls: [],
  batters: [],
  bowlers: [],
};

async function stubPublicMatchApi(page) {
  page.on('pageerror', (error) => console.log('browser pageerror:', error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') console.log('browser console error:', message.text());
  });
  await page.route('**/api/auth/ws-ticket', (route) =>
    route.fulfill({ json: { token: 'browser-test-ticket' } }),
  );
  await page.route('**/api/public/matches/match-e2e/scorecard', (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route('**/api/public/matches/match-e2e/current-innings', (route) =>
    route.fulfill({ json: innings }),
  );
  await page.route('**/api/public/matches/match-e2e', (route) => route.fulfill({ json: match }));
  await page.route('**/api/public/innings/innings-e2e', (route) => route.fulfill({ json: score }));
}

test('public match centre renders the authoritative live score in a real browser', async ({
  page,
}) => {
  await stubPublicMatchApi(page);

  await page.goto('/match/match-e2e');
  await page.waitForTimeout(500);
  console.log('public match browser body:', await page.locator('body').innerText());

  await expect(page.locator('.hero h1')).toHaveText('CricPulse Browser Cup');
  await expect(page.locator('.score')).toContainText('42');
  await expect(page.locator('.score')).toContainText('/1');
  await expect(page.locator('.overs')).toContainText('4.0');
});

test('OBS broadcast overlay renders the same public innings snapshot', async ({ page }) => {
  await stubPublicMatchApi(page);
  await page.route('**/api/public/matches/match-e2e/broadcast-state', (route) =>
    route.fulfill({
      json: {
        match,
        innings: [{ score, battingTeamId: 'team-a', bowlingTeamId: 'team-b' }],
      },
    }),
  );

  await page.goto('/broadcast/match-e2e/overlay?mode=strip');
  await page.waitForTimeout(500);
  console.log('broadcast overlay browser body:', await page.locator('body').innerText());

  await expect(page.locator('.legacy-team')).toContainText('Falcons');
  await expect(page.locator('.legacy-score')).toContainText('42');
  await expect(page.locator('.legacy-score')).toContainText('/1');
  await expect(page.locator('.legacy-over')).toContainText('4.0');
});

test('OBS overlay recovers after the first broadcast-state snapshot request fails', async ({
  page,
}) => {
  let snapshotAttempts = 0;
  await stubPublicMatchApi(page);
  // Make the fallback match lookup fail too, so this scenario exercises the
  // bounded broadcast-state retry instead of recovering via the fallback REST path.
  await page.route('**/api/public/matches/match-e2e', (route) =>
    route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }),
  );
  await page.route('**/api/public/matches/match-e2e/broadcast-state', (route) => {
    snapshotAttempts += 1;
    if (snapshotAttempts === 1) {
      return route.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
    }
    return route.fulfill({
      json: {
        match,
        innings: [{ score, battingTeamId: 'team-a', bowlingTeamId: 'team-b' }],
      },
    });
  });

  await page.goto('/broadcast/match-e2e/overlay?mode=strip');

  await expect(page.locator('.legacy-team')).toContainText('Falcons', { timeout: 12_000 });
  await expect(page.locator('.legacy-score')).toContainText('42');
  await expect(page.locator('.legacy-score')).toContainText('/1');
  await expect(page.locator('.legacy-over')).toContainText('4.0');
  expect(snapshotAttempts).toBeGreaterThanOrEqual(2);
});

test('public match centre recovers after the first score snapshot request fails', async ({
  page,
}) => {
  let snapshotAttempts = 0;
  await stubPublicMatchApi(page);
  await page.unroute('**/api/public/innings/innings-e2e');
  await page.route('**/api/public/innings/innings-e2e', (route) => {
    snapshotAttempts += 1;
    if (snapshotAttempts === 1) {
      return route.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
    }
    return route.fulfill({ json: score });
  });

  await page.goto('/match/match-e2e');

  await expect(page.locator('.score')).toContainText('42', { timeout: 12_000 });
  expect(snapshotAttempts).toBeGreaterThanOrEqual(2);
});

// prettier-ignore
function sendPublicScore(socket, subscription, messageId, payload, destination = '/topic/public/innings/innings-e2e') {
  const headers = [
    'MESSAGE',
    'subscription:' + subscription,
    'message-id:' + messageId,
    'destination:' + destination,
    'content-type:application/json',
    '',
  ];
  socket.send(headers.join('\n') + '\n' + JSON.stringify(payload) + '\0');
}

// prettier-ignore
test('public and OBS viewers reject duplicate and stale scores', async ({ browser }) => {
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  const pages = await Promise.all(contexts.map((context) => context.newPage()));
  const updated = { ...score, runs: 46, legalBalls: 25, eventVersion: 25 };
  const duplicate = { ...updated, runs: 99 };
  const stale = { ...score, runs: 44, eventVersion: 24 };
  const broadcastState = {
    match,
    innings: [{ score, battingTeamId: 'team-a', bowlingTeamId: 'team-b' }],
  };

  for (const page of pages) {
    await page.addInitScript(() => {
      // Runtime-config.js is loaded after init scripts and otherwise replaces
      // this test origin with the deployment's configured broker. Keep the
      // browser certification hermetic even when that script executes.
      const testConfig = {
        get wsOrigin() {
          return 'ws://127.0.0.1:4200';
        },
        set wsOrigin(_value) {
          // Ignore deployment-provided overrides in this isolated browser test.
        },
      };
      Object.defineProperty(globalThis, '__CRICPULSE_CONFIG__', {
        configurable: false,
        enumerable: true,
        get: () => testConfig,
        set: (_value) => {
          // Preserve the local WebSocket origin for the lifetime of the page.
        },
      });
    });
    await stubPublicMatchApi(page);
    await page.route('**/broadcast-state', (route) =>
      route.fulfill({ json: broadcastState }),
    );
    // Register on the page before navigation. Playwright's page-level
    // WebSocket route reliably intercepts the browser's STOMP upgrade before
    // Angular's dev-server /ws proxy can forward it to an unavailable backend.
    await page.routeWebSocket(/^ws:\/\/127\.0\.0\.1:4200\/ws(?:\?.*)?$/, (socket) => {
      // The overlay also opens its optional local OBS relay at :8765/ws.
      // Leave that local-only channel idle; only the app's STOMP feed gets frames.
      if (socket.url().includes(':8765/')) return;

      socket.onMessage((message) => {
        const frame = String(message).replace(/\r\n/g, '\n');
        if (frame.startsWith('CONNECT\n') || frame.startsWith('STOMP\n')) {
          socket.send('CONNECTED\nversion:1.2\nheart-beat:0,0\n\n\0');
          return;
        }
        if (!frame.startsWith('SUBSCRIBE\n')) return;
        const subscription = frame.match(/(?:^|\n)id:([^\n]+)/)?.[1] || 'viewer';
        const destination = frame.match(/(?:^|\n)destination:([^\n]+)/)?.[1];
        if (destination !== '/topic/public/innings/innings-e2e') return;
        sendPublicScore(socket, subscription, 'event-25', updated);
        sendPublicScore(socket, subscription, 'duplicate-25', duplicate);
        sendPublicScore(socket, subscription, 'stale-24', stale);
      });
    });
  }

  await Promise.all([
    pages[0].goto('/match/match-e2e'),
    pages[1].goto('/broadcast/match-e2e/overlay?mode=strip'),
  ]);
  await expect(pages[0].locator('.score')).toContainText('46', { timeout: 10_000 });
  await expect(pages[1].locator('.legacy-score')).toContainText('46', {
    timeout: 10_000,
  });
  await expect(pages[0].locator('.score')).not.toContainText('99');
  await expect(pages[1].locator('.legacy-score')).not.toContainText('99');
  await expect(pages[0].locator('.score')).not.toContainText('44');
  await expect(pages[1].locator('.legacy-score')).not.toContainText('44');

  await Promise.all(contexts.map((context) => context.close()));
});

// prettier-ignore
test('OBS auto overlay preserves event order through reconnect, replay and innings change', async ({
  page,
}) => {
  let broadcastState = {
    match,
    innings: [{ score, battingTeamId: 'team-a', bowlingTeamId: 'team-b' }],
  };
  let authoritativeScore = score;
  let activeSocket;
  let activeSubscription;
  let connectionCount = 0;
  let subscriptionCount = 0;

  const secondInningsScore = {
    ...score,
    inningsId: 'innings-e2e-2',
    inningsNumber: 2,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    eventVersion: 1,
    recentBalls: [],
  };

  await page.addInitScript(() => {
    const testConfig = {
      get wsOrigin() {
        return 'ws://127.0.0.1:4200';
      },
      set wsOrigin(_value) {},
    };
    Object.defineProperty(globalThis, '__CRICPULSE_CONFIG__', {
      configurable: false,
      enumerable: true,
      get: () => testConfig,
      set: (_value) => {},
    });
    const NativeWebSocket = globalThis.WebSocket;
    const trackedSockets = [];
    Object.defineProperty(globalThis, '__testWebSockets', {
      configurable: true,
      value: trackedSockets,
    });
    Object.defineProperty(globalThis, 'WebSocket', {
      configurable: true,
      value: class extends NativeWebSocket {
        constructor(url, protocols) {
          super(url, protocols);
          trackedSockets.push(this);
        }
      },
    });
  });
  await stubPublicMatchApi(page);
  await page.unroute('**/api/public/innings/innings-e2e');
  await page.route('**/api/public/innings/innings-e2e', (route) =>
    route.fulfill({ json: authoritativeScore }),
  );
  await page.route('**/api/public/matches/match-e2e/broadcast-state', (route) =>
    route.fulfill({ json: broadcastState }),
  );
  await page.route('**/api/public/matches/match-e2e/sponsors**', (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route('**/api/public/innings/innings-e2e-2', (route) =>
    route.fulfill({ json: secondInningsScore }),
  );
  await page.routeWebSocket(/^ws:\/\/127\.0\.0\.1:4200\/ws(?:\?.*)?$/, (socket) => {
    activeSocket = socket;
    socket.onMessage((message) => {
      const frame = String(message).replace(/\r\n/g, '\n');
      if (frame.startsWith('CONNECT\n') || frame.startsWith('STOMP\n')) {
        connectionCount += 1;
        socket.send('CONNECTED\nversion:1.2\nheart-beat:0,0\n\n\0');
        return;
      }
      if (!frame.startsWith('SUBSCRIBE\n')) return;
      activeSubscription = frame.match(/(?:^|\n)id:([^\n]+)/)?.[1] || 'overlay';
      const destination = frame.match(/(?:^|\n)destination:([^\n]+)/)?.[1];
      subscriptionCount += 1;
      if (destination === '/topic/public/innings/innings-e2e') {
        sendPublicScore(socket, activeSubscription, 'baseline-24', score);
      } else if (destination === '/topic/public/innings/innings-e2e-2') {
        sendPublicScore(
          socket,
          activeSubscription,
          'innings-two-1',
          secondInningsScore,
          destination,
        );
      }
    });
  });

  await page.goto('/broadcast/match-e2e/overlay?mode=auto');
  const momentTitle = page.locator('.moment .moment-copy strong');
  await expect(page.locator('.air-frame')).toBeVisible();
  await expect(page.locator('.innings-ribbon .active strong')).toHaveText('42/1');
  await expect.poll(() => subscriptionCount, { timeout: 10_000 }).toBeGreaterThan(0);

  const fourBall = {
    deliveryId: 'delivery-four-e2e',
    overNumber: 4,
    ballNumber: 1,
    strikerId: 'batter-a',
    nonStrikerId: 'batter-b',
    bowlerId: 'bowler-a',
    batRuns: 4,
    extraRuns: 0,
    legalDelivery: true,
    totalRuns: 4,
  };
  const fourScore = {
    ...score,
    runs: 46,
    legalBalls: 25,
    eventVersion: 25,
    recentBalls: [fourBall],
  };
  sendPublicScore(activeSocket, activeSubscription, 'four-25', fourScore);
  await expect(momentTitle).toHaveText('FOUR');

  const firstConnectionCount = connectionCount;
  const firstSubscriptionCount = subscriptionCount;
  await page.evaluate(() => {
    const sockets = globalThis.__testWebSockets || [];
    const socket = [...sockets]
      .reverse()
      .find((candidate) => candidate.url.includes(':4200') && candidate.readyState === 1);
    if (!socket) throw new Error('No active public scoring WebSocket was found');
    socket.close(4000, 'simulate a dropped broadcast connection');
  });
  await expect
    .poll(
      () =>
        connectionCount > firstConnectionCount &&
        subscriptionCount > firstSubscriptionCount,
      {
        timeout: 30_000,
        message: 'the OBS overlay must reconnect and resubscribe to its innings feed',
        intervals: [250, 500, 1000, 2000],
      },
    )
    .toBeTruthy();

  await expect(page.locator('.moment')).toHaveCount(0, { timeout: 10_000 });
  const sixBall = {
    ...fourBall,
    deliveryId: 'delivery-six-e2e',
    ballNumber: 2,
    batRuns: 6,
    totalRuns: 6,
  };
  const sixScore = {
    ...fourScore,
    runs: 52,
    legalBalls: 26,
    eventVersion: 27,
    recentBalls: [fourBall, sixBall],
  };
  authoritativeScore = sixScore;
  sendPublicScore(activeSocket, activeSubscription, 'six-27', sixScore);
  await expect(momentTitle).toHaveText('SIX', { timeout: 8000 });
  sendPublicScore(activeSocket, activeSubscription, 'six-27-replay', sixScore);

  const wicketBall = {
    ...fourBall,
    deliveryId: 'delivery-wicket-e2e',
    ballNumber: 3,
    batRuns: 0,
    wicketType: 'BOWLED',
    totalRuns: 0,
  };
  const wicketScore = {
    ...sixScore,
    wickets: 2,
    legalBalls: 27,
    eventVersion: 28,
    recentBalls: [fourBall, sixBall, wicketBall],
  };
  authoritativeScore = wicketScore;
  sendPublicScore(activeSocket, activeSubscription, 'wicket-28', wicketScore);
  await expect(momentTitle).toHaveText('WICKET', { timeout: 5000 });
  await expect(page.locator('.moment')).toHaveCount(0, { timeout: 8000 });

  broadcastState = {
    match: { ...match, currentInningsId: 'innings-e2e-2' },
    innings: [
      { score: { ...wicketScore, status: 'COMPLETED' }, battingTeamId: 'team-a' },
      { score: secondInningsScore, battingTeamId: 'team-b' },
    ],
  };
  await page.evaluate((nextScore) => {
    const channel = new BroadcastChannel('cricpulse-live-score');
    channel.postMessage({
      source: 'cricpulse-scorer',
      matchId: 'match-e2e',
      score: nextScore,
      match: { id: 'match-e2e', currentInningsId: 'innings-e2e-2' },
      battingTeamId: 'team-b',
      bowlingTeamId: 'team-a',
    });
    channel.close();
  }, secondInningsScore);

  await expect(page.locator('.innings-ribbon .active strong')).toHaveText('0/0', {
    timeout: 10_000,
  });
  await page.evaluate((staleScore) => {
    const channel = new BroadcastChannel('cricpulse-live-score');
    channel.postMessage({
      source: 'cricpulse-scorer',
      matchId: 'match-e2e',
      score: staleScore,
      match: { id: 'match-e2e', currentInningsId: 'innings-e2e' },
    });
    channel.close();
  }, { ...score, runs: 999, eventVersion: 999 });
  await expect(page.locator('.innings-ribbon .active strong')).toHaveText('0/0');
  await expect(page.locator('.innings-ribbon')).not.toContainText('999');
});

// prettier-ignore
test('OBS overlay certifies the full match lifecycle from innings break to official result', async ({
  page,
}) => {
  const firstInningsFinal = {
    ...score,
    runs: 46,
    wickets: 1,
    legalBalls: 30,
    status: 'COMPLETED',
    eventVersion: 30,
  };
  const chaseStart = {
    ...score,
    inningsId: 'innings-e2e-2',
    inningsNumber: 2,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    targetRuns: 47,
    status: 'LIVE',
    eventVersion: 1,
    recentBalls: [],
  };
  const chaseProgress = {
    ...chaseStart,
    runs: 40,
    wickets: 1,
    legalBalls: 30,
    eventVersion: 2,
    recentBalls: [
      {
        deliveryId: 'chase-progress-e2e',
        overNumber: 5,
        ballNumber: 1,
        strikerId: 'batter-a',
        nonStrikerId: 'batter-b',
        bowlerId: 'bowler-a',
        batRuns: 4,
        extraRuns: 0,
        legalDelivery: true,
        totalRuns: 4,
      },
    ],
  };
  const chaseFinal = {
    ...chaseProgress,
    runs: 47,
    wickets: 2,
    legalBalls: 34,
    status: 'COMPLETED',
    eventVersion: 6,
  };
  let finalMatchState = false;
  let broadcastState = {
    match,
    innings: [{ score, battingTeamId: 'team-a', bowlingTeamId: 'team-b' }],
  };
  let activeSocket;
  let activeSubscription;

  await page.addInitScript(() => {
    const testConfig = {
      get wsOrigin() {
        return 'ws://127.0.0.1:4200';
      },
      set wsOrigin(_value) {},
    };
    Object.defineProperty(globalThis, '__CRICPULSE_CONFIG__', {
      configurable: false,
      enumerable: true,
      get: () => testConfig,
      set: (_value) => {},
    });
  });
  await stubPublicMatchApi(page);
  await page.route('**/api/public/innings/innings-e2e-2', (route) =>
    route.fulfill({ json: chaseStart }),
  );
  await page.route('**/api/public/matches/match-e2e/broadcast-state', (route) =>
    route.fulfill({ json: broadcastState }),
  );
  await page.route('**/api/public/matches/match-e2e/sponsors**', (route) =>
    route.fulfill({ json: [] }),
  );
  await page.routeWebSocket(/^ws:\/\/127\.0\.0\.1:4200\/ws(?:\?.*)?$/, (socket) => {
    socket.onMessage((message) => {
      const frame = String(message).replace(/\r\n/g, '\n');
      if (frame.startsWith('CONNECT\n') || frame.startsWith('STOMP\n')) {
        socket.send('CONNECTED\nversion:1.2\nheart-beat:0,0\n\n\0');
        return;
      }
      if (!frame.startsWith('SUBSCRIBE\n')) return;
      activeSocket = socket;
      activeSubscription = frame.match(/(?:^|\n)id:([^\n]+)/)?.[1] || 'overlay-lifecycle';
      const destination = frame.match(/(?:^|\n)destination:([^\n]+)/)?.[1];
      if (destination === '/topic/public/innings/innings-e2e') {
        sendPublicScore(socket, activeSubscription, 'first-innings-baseline', score);
      }
      if (destination === '/topic/public/innings/innings-e2e-2') {
        sendPublicScore(
          socket,
          activeSubscription,
          'second-innings-baseline',
          chaseStart,
          destination,
        );
      }
    });
  });

  await page.goto('/broadcast/match-e2e/overlay?mode=auto');
  await expect(page.locator('.air-frame')).toBeVisible();
  await expect(page.locator('.innings-ribbon .active strong')).toHaveText('42/1');

  broadcastState = {
    match: { ...match, currentInningsId: 'innings-e2e-2' },
    innings: [
      {
        score: firstInningsFinal,
        battingTeamId: 'team-a',
        bowlingTeamId: 'team-b',
      },
      {
        score: chaseStart,
        battingTeamId: 'team-b',
        bowlingTeamId: 'team-a',
      },
    ],
  };
  await expect(page.locator('.innings-ribbon .active strong')).toHaveText('0/0', {
    timeout: 10_000,
  });
  await expect(page.locator('.chase-context')).toContainText('TARGET 47');
  await expect(page.locator('.chase-context')).toContainText('NEED 47');
  await expect(page.locator('.innings-ribbon')).toContainText('46/1');

  sendPublicScore(
    activeSocket,
    activeSubscription,
    'chase-progress-v2',
    chaseProgress,
    '/topic/public/innings/innings-e2e-2',
  );
  await expect(page.locator('.score-total')).toContainText('40');
  await expect(page.locator('.score-total')).toContainText('/1');
  await expect(page.locator('.chase-context')).toContainText('NEED 7');

  broadcastState = {
    match: {
      ...match,
      status: 'COMPLETED',
      currentInningsId: 'innings-e2e-2',
      winningTeamId: 'team-b',
      resultType: 'WIN',
      resultText: 'Titans won by 8 wickets',
    },
    innings: [
      {
        score: firstInningsFinal,
        battingTeamId: 'team-a',
        bowlingTeamId: 'team-b',
      },
      {
        score: chaseFinal,
        battingTeamId: 'team-b',
        bowlingTeamId: 'team-a',
      },
    ],
  };
  await expect(page.locator('.moment .moment-copy strong')).toHaveText('MATCH RESULT', {
    timeout: 10_000,
  });
  await expect(page.locator('.moment')).toContainText('Titans won by 8 wickets');
  const resultEventVersion = await page.locator('.moment').getAttribute('data-event-version');
  await page.waitForTimeout(2200);
  await expect(page.locator('.moment')).toHaveCount(1);
  await expect(page.locator('.moment')).toHaveAttribute('data-event-version', resultEventVersion);

  await page.evaluate((staleScore) => {
    const channel = new BroadcastChannel('cricpulse-live-score');
    channel.postMessage({
      source: 'cricpulse-scorer',
      matchId: 'match-e2e',
      score: staleScore,
      match: { id: 'match-e2e', currentInningsId: 'innings-e2e' },
      battingTeamId: 'team-a',
      bowlingTeamId: 'team-b',
    });
    channel.close();
  }, { ...score, runs: 999, eventVersion: 999 });
  await expect(page.locator('.innings-ribbon .active strong')).toHaveText('47/2');
  await expect(page.locator('.innings-ribbon')).not.toContainText('999');

  await page.goto('/broadcast/match-e2e/overlay?mode=match-result');
  await expect(page.locator('.match-result-graphic')).toBeVisible();
  await expect(page.locator('.match-result-heading')).toContainText('CHAMPIONS');
  await expect(page.locator('.match-result-heading')).toContainText('Titans');
  await expect(page.locator('.match-result-summary')).toHaveText('Titans won by 8 wickets');
  await expect(page.locator('.match-result-scores article')).toHaveCount(2);
  await expect(page.locator('.match-result-scores')).toContainText('46');
  await expect(page.locator('.match-result-scores')).toContainText('47');
  await expect(page.locator('.match-result-scores article.winner')).toContainText('WINNER');
});
