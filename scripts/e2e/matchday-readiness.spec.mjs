import { expect, test } from '@playwright/test';

const tournamentId = 'tournament-matchday-e2e';
const readinessUrl = `**/api/tournaments/${tournamentId}/matchday-readiness`;

const readyFixture = {
  matchId: 'match-ready-e2e',
  fixtureNumber: 1,
  stage: 'LEAGUE',
  matchName: 'Falcons vs Titans',
  teamAId: 'team-falcons',
  teamAName: 'Falcons',
  teamBId: 'team-titans',
  teamBName: 'Titans',
  status: 'SCHEDULED',
  scheduledAt: '2026-12-05T10:00:00+05:30',
  teamAXiCount: 11,
  teamBXiCount: 11,
  tossRecorded: true,
  scorerCount: 1,
  umpireCount: 2,
  streamerCount: 1,
  broadcastPackageActive: true,
};

const attentionFixture = {
  ...readyFixture,
  matchId: 'match-attention-e2e',
  fixtureNumber: 2,
  matchName: 'Royals vs Rangers',
  teamAName: 'Royals',
  teamBName: 'Rangers',
  teamAXiCount: 8,
  teamBXiCount: 11,
  tossRecorded: false,
  scorerCount: 0,
  umpireCount: 0,
  streamerCount: 0,
  broadcastPackageActive: false,
};

const liveFixture = {
  ...readyFixture,
  matchId: 'match-live-e2e',
  fixtureNumber: 3,
  matchName: 'Warriors vs Strikers',
  teamAName: 'Warriors',
  teamBName: 'Strikers',
  status: 'LIVE',
};

const completedFixture = {
  ...readyFixture,
  matchId: 'match-completed-e2e',
  fixtureNumber: 4,
  matchName: 'Kings vs Knights',
  teamAName: 'Kings',
  teamBName: 'Knights',
  status: 'COMPLETED',
};

const snapshot = {
  tournament: {
    id: tournamentId,
    name: 'Match-Day Browser Cup',
    format: 'T20',
    overs: 20,
    status: 'ACTIVE',
  },
  fixtures: [readyFixture, attentionFixture, liveFixture, completedFixture],
  totalFixtures: 4,
};

async function authenticateAs(page, role = 'TOURNAMENT_OWNER') {
  await page.route('**/api/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }),
  );
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        userId: 'matchday-browser-user',
        id: 'matchday-browser-user',
        displayName: 'Match-Day Browser User',
        email: 'matchday-e2e@example.test',
        role,
      },
    }),
  );
}

async function openReadiness(page, response = snapshot) {
  await authenticateAs(page);
  await page.route(readinessUrl, (route) => route.fulfill({ json: response }));
  await page.goto(`/tournaments/${tournamentId}/matchday`);
  await expect(page.getByRole('heading', { name: 'Match-Day Browser Cup' })).toBeVisible();
}

test('match-day board loads one aggregate API snapshot and renders readiness data', async ({
  page,
}) => {
  const readinessRequests = [];
  page.on('request', (request) => {
    if (request.url().includes(`/api/tournaments/${tournamentId}/matchday-readiness`)) {
      readinessRequests.push(request);
    }
  });

  await openReadiness(page);
  await expect(page.locator('.summary-card')).toHaveCount(4);
  await expect(page.locator('.summary-card').nth(0)).toContainText('1');
  await expect(page.locator('.summary-card').nth(1)).toContainText('1');
  await expect(page.locator('.summary-card').nth(2)).toContainText('1');
  await expect(page.locator('.summary-card').nth(3)).toContainText('1');

  await expect(page.locator('.fixture-card')).toHaveCount(4);
  await expect(
    page.locator('.fixture-card').filter({ hasText: 'Falcons vs Titans' }),
  ).toContainText('11/11');
  await expect(
    page.locator('.fixture-card').filter({ hasText: 'Falcons vs Titans' }),
  ).toContainText('2');
  await expect(
    page.locator('.fixture-card').filter({ hasText: 'Falcons vs Titans' }),
  ).toContainText('Package active for this tournament');

  expect(readinessRequests).toHaveLength(1);
  expect(readinessRequests[0].method()).toBe('GET');
});

test('filters fixtures locally and points primary actions to the correct routes', async ({
  page,
}) => {
  await openReadiness(page);

  await page.getByRole('button', { name: 'Needs attention' }).click();
  await expect(page.locator('.fixture-card')).toHaveCount(1);
  await expect(page.locator('.fixture-card')).toContainText('Royals');
  await expect(page.locator('.fixture-card .primary-button').first()).toHaveAttribute(
    'href',
    `/matches/${attentionFixture.matchId}/playing-xi`,
  );

  await page.getByRole('button', { name: 'Ready', exact: true }).click();
  await expect(page.locator('.fixture-card')).toHaveCount(1);
  await expect(page.locator('.fixture-card .primary-button').first()).toHaveAttribute(
    'href',
    `/matches/${readyFixture.matchId}`,
  );

  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await expect(page.locator('.fixture-card .primary-button').first()).toHaveAttribute(
    'href',
    `/matches/${liveFixture.matchId}/live-scoring`,
  );

  await page.getByRole('button', { name: 'Completed' }).click();
  await expect(page.locator('.fixture-card .primary-button').first()).toHaveAttribute(
    'href',
    `/matches/${completedFixture.matchId}/result`,
  );
});

test('schedule and toss actions point to their dedicated setup routes', async ({ page }) => {
  const unscheduledFixture = {
    ...readyFixture,
    matchId: 'match-unscheduled-e2e',
    matchName: 'Eagles vs Panthers',
    scheduledAt: null,
  };
  const tossPendingFixture = {
    ...readyFixture,
    matchId: 'match-toss-pending-e2e',
    matchName: 'Chargers vs Sharks',
    tossRecorded: false,
  };
  await openReadiness(page, {
    ...snapshot,
    fixtures: [unscheduledFixture, tossPendingFixture],
    totalFixtures: 2,
  });

  const unscheduledCard = page.locator('.fixture-card').filter({ hasText: 'Eagles vs Panthers' });
  await expect(unscheduledCard.getByRole('link', { name: /Schedule fixture/ })).toHaveAttribute(
    'href',
    `/tournaments/${tournamentId}/schedule`,
  );

  const tossCard = page.locator('.fixture-card').filter({ hasText: 'Chargers vs Sharks' });
  await expect(tossCard.getByRole('link', { name: /Record toss/ })).toHaveAttribute(
    'href',
    `/matches/${tossPendingFixture.matchId}/toss`,
  );
});

test('readiness board remains usable at a narrow mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openReadiness(page);

  await expect(page.getByRole('heading', { name: 'Match-Day Browser Cup' })).toBeVisible();
  await expect(page.locator('.summary-grid')).toBeVisible();
  await expect(page.locator('.fixture-card').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh readiness' })).toBeVisible();
});

test('broadcast action selects access or control route from the entitlement flag', async ({
  page,
}) => {
  await openReadiness(page);

  const readyCard = page.locator('.fixture-card').filter({ hasText: 'Falcons vs Titans' });
  await expect(readyCard.getByRole('link', { name: /Open broadcast desk/ })).toHaveAttribute(
    'href',
    `/broadcast/${readyFixture.matchId}/control`,
  );

  const attentionCard = page.locator('.fixture-card').filter({ hasText: 'Royals vs Rangers' });
  await expect(attentionCard.getByRole('link', { name: /View broadcast access/ })).toHaveAttribute(
    'href',
    `/broadcast/${attentionFixture.matchId}/access`,
  );
});

test('empty tournament response renders the create-fixtures guidance', async ({ page }) => {
  await openReadiness(page, { ...snapshot, fixtures: [], totalFixtures: 0 });

  await expect(page.getByRole('heading', { name: 'No fixtures created yet' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open tournament' })).toHaveAttribute(
    'href',
    `/tournaments/${tournamentId}`,
  );
});

test('initial API failure exposes retry and recovers from the next aggregate response', async ({
  page,
}) => {
  let attempts = 0;
  await authenticateAs(page);
  await page.route(readinessUrl, (route) => {
    attempts += 1;
    if (attempts === 1) {
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Readiness service unavailable' }),
      });
    }
    return route.fulfill({ json: snapshot });
  });

  await page.goto(`/tournaments/${tournamentId}/matchday`);
  await expect(page.getByRole('heading', { name: 'Readiness board unavailable' })).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Match-Day Browser Cup' })).toBeVisible();
  expect(attempts).toBe(2);
});

test('refresh keeps the last successful snapshot visible when the next request fails', async ({
  page,
}) => {
  let attempts = 0;
  await authenticateAs(page);
  await page.route(readinessUrl, (route) => {
    attempts += 1;
    if (attempts === 1) return route.fulfill({ json: snapshot });
    return route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ message: 'Temporary refresh failure' }),
    });
  });

  await page.goto(`/tournaments/${tournamentId}/matchday`);
  await expect(page.getByRole('heading', { name: 'Match-Day Browser Cup' })).toBeVisible();
  await page.getByRole('button', { name: /Refresh readiness/ }).click();

  await expect(page.getByRole('alert')).toContainText('Temporary refresh failure');
  await expect(page.locator('.fixture-card')).toHaveCount(4);
  expect(attempts).toBe(2);
});

test('unauthenticated visitor is redirected to login before readiness data is requested', async ({
  page,
}) => {
  let readinessRequested = false;
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }),
  );
  await page.route(readinessUrl, (route) => {
    readinessRequested = true;
    return route.fulfill({ json: snapshot });
  });

  await page.goto(`/tournaments/${tournamentId}/matchday`);
  await expect(page).toHaveURL(/\/login$/);
  expect(readinessRequested).toBe(false);
});
