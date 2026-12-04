import { expect, test } from '@playwright/test';

const matchId = 'match-control-room-e2e';

function playingXi(teamACount, teamBCount) {
  return [
    ...Array.from({ length: teamACount }, (_, index) => ({
      teamId: 'team-a',
      playerId: 'a-' + (index + 1),
    })),
    ...Array.from({ length: teamBCount }, (_, index) => ({
      teamId: 'team-b',
      playerId: 'b-' + (index + 1),
    })),
  ];
}

async function authenticateAs(page, role = 'TOURNAMENT_OWNER') {
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (
      path.endsWith('/sponsors') ||
      path.endsWith('/sponsor-report') ||
      path.endsWith('/staff')
    ) {
      return route.fulfill({ json: [] });
    }
    return route.fulfill({ json: {} });
  });
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        userId: 'control-room-browser-user',
        id: 'control-room-browser-user',
        displayName: 'Control Room Browser User',
        email: 'control-room-e2e@example.test',
        role,
      },
    }),
  );
}

test(
  'match lifecycle guards enforce balanced XI, toss and live-innings order',
  async ({ page }) => {
    await authenticateAs(page);

    let xi = playingXi(12, 10);
    let tossRecorded = false;
    let inningsStatus = 'SCHEDULED';

    await page.route('**/api/matches/' + matchId + '/playing-xi', (route) =>
      route.fulfill({ json: xi }),
    );
    await page.route('**/api/matches/' + matchId + '/toss', (route) =>
      route.fulfill({ json: { recorded: tossRecorded } }),
    );
    await page.route('**/api/matches/' + matchId + '/current-innings', (route) =>
      route.fulfill({ json: { inningsNumber: 1, status: inningsStatus } }),
    );

    await page.goto('/matches/' + matchId + '/toss');
    await expect(page).toHaveURL(new RegExp('/matches/' + matchId + '/playing-xi$'));

    xi = playingXi(11, 11);
    await page.goto('/matches/' + matchId + '/toss');
    await expect(page).toHaveURL(new RegExp('/matches/' + matchId + '/toss$'));

    await page.goto('/matches/' + matchId + '/live-scoring');
    await expect(page).toHaveURL(new RegExp('/matches/' + matchId + '/toss$'));

    tossRecorded = true;
    await page.goto('/matches/' + matchId + '/live-scoring');
    await expect(page).toHaveURL(
      new RegExp('/matches/' + matchId + '/opening-players\\?innings=1$'),
    );

    inningsStatus = 'LIVE';
    await page.goto('/matches/' + matchId + '/live-scoring');
    await expect(page).toHaveURL(new RegExp('/matches/' + matchId + '/live-scoring$'));
  },
);

test(
  'broadcast control and OBS routes require an affirmative match access check',
  async ({ page }) => {
    await authenticateAs(page);

    let broadcastAllowed = false;
    await page.route('**/api/matches/' + matchId + '/broadcast-access', (route) =>
      route.fulfill({ json: { matchId, allowed: broadcastAllowed } }),
    );

    await page.goto('/broadcast/' + matchId + '/control');
    await expect(page).toHaveURL(new RegExp('/broadcast/' + matchId + '/access$'));

    broadcastAllowed = true;
    await page.goto('/broadcast/' + matchId + '/control');
    await expect(page).toHaveURL(new RegExp('/broadcast/' + matchId + '/control$'));

    await page.goto('/broadcast/' + matchId + '/obs');
    await expect(page).toHaveURL(new RegExp('/broadcast/' + matchId + '/obs$'));
  },
);

test('backend access-check failure fails closed to the match overview', async ({ page }) => {
  await authenticateAs(page);
  await page.route('**/api/matches/' + matchId + '/broadcast-access', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ message: 'Access service unavailable' }),
    }),
  );

  await page.goto('/broadcast/' + matchId + '/control');
  await expect(page).toHaveURL(new RegExp('/matches/' + matchId + '$'));
});
