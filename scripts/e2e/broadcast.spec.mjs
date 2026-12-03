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

test(
  'public match centre and OBS viewer receive the same ordered live score events',
  async ({ browser }) => {
    const publicPage = await browser.newPage();
    const overlayPage = await browser.newPage();
    const updatedScore = {
      ...score,
      runs: 46,
      legalBalls: 25,
      eventVersion: 25,
      eventId: 'delivery-e2e-25',
      sequenceNo: 25,
      eventType: 'RUN',
    };
    const staleScore = {
      ...score,
      runs: 44,
      eventVersion: 24,
      eventId: 'delivery-e2e-24',
    };
    const duplicateScore = { ...updatedScore, runs: 99 };

    const installLiveFeed = async (page) => {
      await stubPublicMatchApi(page);
      await page.route(
        '**/api/public/matches/match-e2e/broadcast-state',
        (route) =>
          route.fulfill({
          json: {
            match,
            innings: [
              { score, battingTeamId: 'team-a', bowlingTeamId: 'team-b' },
            ],
          },
        }),
      );
      page.routeWebSocket('**/ws', (socket) => {
        socket.onMessage((message) => {
          const frame = String(message).replace(/\r\n/g, '\n');
          if (frame.startsWith('CONNECT\n') || frame.startsWith('STOMP\n')) {
            socket.send('CONNECTED\nversion:1.2\nheart-beat:0,0\n\n\0');
            return;
          }
          if (!frame.startsWith('SUBSCRIBE\n')) return;
          const id =
            frame.match(/(?:^|\n)id:([^\n]+)/)?.[1] || 'public-viewer';
          const destination = frame.match(/(?:^|\n)destination:([^\n]+)/)?.[1];
          if (destination !== '/topic/public/innings/innings-e2e') return;
          const send = (payload, messageId) => {
            socket.send(
              'MESSAGE\n' +
                'subscription:' +
                id +
                '\n' +
                'message-id:' +
                messageId +
                '\n' +
                'destination:' +
                destination +
                '\n' +
                'content-type:application/json\n\n' +
                JSON.stringify(payload) +
                '\0',
            );
          };
          // Send a committed event, then duplicate and stale frames.
          send(updatedScore, 'live-event-25');
          send(duplicateScore, 'duplicate-event-25');
          send(staleScore, 'delayed-event-24');
        });
      });
    };

    await Promise.all([
      installLiveFeed(publicPage),
      installLiveFeed(overlayPage),
    ]);
    await Promise.all([
      publicPage.goto('/match/match-e2e'),
      overlayPage.goto('/broadcast/match-e2e/overlay?mode=strip'),
    ]);

    await expect(publicPage.locator('.score')).toContainText('42');
    await expect(overlayPage.locator('.legacy-score')).toContainText('42');
    await expect(publicPage.locator('.score')).toContainText('46', {
      timeout: 10_000,
    });
    await expect(overlayPage.locator('.legacy-score')).toContainText('46', {
      timeout: 10_000,
    });
    await expect(publicPage.locator('.score')).not.toContainText('99');
    await expect(overlayPage.locator('.legacy-score')).not.toContainText('99');
    await expect(publicPage.locator('.score')).not.toContainText('44');
    await expect(overlayPage.locator('.legacy-score')).not.toContainText('44');

    await publicPage.close();
    await overlayPage.close();
  },
);
