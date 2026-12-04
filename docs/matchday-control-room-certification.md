# Match-Day Control Room — UI and E2E Certification

## Goal

Certify the complete operator route and permission sequence from the tournament Match-Day Readiness board through match setup, live scoring, result review, and OBS broadcast control. This change also fixes a lifecycle guard defect that previously treated any 22 selected rows across two teams as a complete Playing XI.

## UI route map and operator checks

| Order | UI screen | Route | What to verify |
|---|---|---|---|
| 1 | Match-Day Readiness | `/tournaments/:tournamentId/matchday` | Aggregate fixture status, Ready/Attention/Live/Completed filters, refresh/retry, and fixture action links |
| 2 | Tournament schedule | `/tournaments/:tournamentId/schedule` | Missing schedule action opens the correct tournament schedule |
| 3 | Playing XI | `/matches/:matchId/playing-xi` | Both teams have at least 11 distinct selected players; 12/10 must remain incomplete |
| 4 | Toss | `/matches/:matchId/toss` | Toss is reachable only after balanced Playing XI is saved |
| 5 | Opening players | `/matches/:matchId/opening-players` | Opening selection is required after toss and before live scoring |
| 6 | Live scoring | `/matches/:matchId/live-scoring` | Route is allowed only after 11/11 XI, saved toss, and a LIVE current innings |
| 7 | Match result | `/matches/:matchId/result` | Completed fixture action opens the result screen |
| 8 | Match scorecard | `/matches/:matchId/scorecard` | Final innings data is visible and remains tied to the same match |
| 9 | Broadcast control | `/broadcast/:matchId/control` | Access guard must receive an explicit `allowed: true` response |
| 10 | OBS scene controller | `/broadcast/:matchId/obs` | Same access guard protects scene-control operations |
| 11 | Public live score | `/match/:matchId` | Public match view remains available without authenticated dashboard access |
| 12 | OBS overlay | `/broadcast/:matchId/overlay` | Public overlay renders the same authoritative match/innings snapshot |

## Lifecycle invariants

- Exactly two teams must be represented in the selected XI.
- Each team must have at least 11 distinct player IDs; duplicate rows do not count twice.
- Toss and opening-player routes cannot bypass the Playing XI prerequisite.
- Live scoring cannot bypass Playing XI, saved toss, or LIVE innings state.
- A broadcast control/OBS route is denied unless the backend access endpoint returns `allowed: true`.
- A failed broadcast access check fails closed and redirects to the match overview.
- Public score and overlay routes remain separate from authenticated operator routes.

## Automated browser certification

`scripts/e2e/matchday-control-room.spec.mjs` exercises the route guards in Chromium with deterministic API fixtures:

1. A 12/10 XI (22 total rows) is rejected and redirected to Playing XI.
2. A balanced 11/11 XI can open Toss.
3. Live Scoring redirects to Toss until toss is recorded.
4. Live Scoring redirects to Opening Players until the authoritative innings is LIVE.
5. Live Scoring is allowed after all prerequisites are met.
6. Broadcast Control and OBS routes redirect to Broadcast Access when access is denied.
7. Broadcast Control and OBS routes are allowed only when the backend check returns `allowed: true`.
8. A broadcast access API failure redirects to the match overview rather than granting access.

Unit tests in `match-lifecycle.guard.spec.ts` cover balanced selection, duplicate identities, malformed rows, and extra teams. Existing Match-Day and Broadcast Playwright suites continue to cover readiness rendering, filters, action links, refresh/retry, public score and overlay parity, stale/duplicate event rejection, and reconnect behavior.

These browser tests use deterministic API fixtures. They verify Angular route behavior and the client permission contract; they do not replace a live staging rehearsal with a real scorer, PostgreSQL, broker, OBS workstation, and separate viewer devices.

## How to run locally

```bash
npm ci
npm install --no-save --package-lock=false --ignore-scripts --no-audit --no-fund @playwright/test@1.56.1
npx playwright install chromium
npx playwright test --config scripts/e2e/playwright.config.mjs
npm run test
npm run build -- --configuration production
```

## Pull request certification

- Ordinary fast PR checks remain enabled.
- Full quality/build certification can be requested by applying the `full-integration` label or including `[full-integration]` in the PR title.
- Browser E2E can be requested by applying the `full-e2e` label or including `[full-e2e]` in the PR title.
- This PR uses both title markers so the full and browser suites run before merge.
- Production deployment, release promotion, and tag creation are outside this task and remain approval-gated.
