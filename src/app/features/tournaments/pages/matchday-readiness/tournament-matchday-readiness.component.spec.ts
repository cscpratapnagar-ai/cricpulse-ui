import { TournamentMatchdayReadinessComponent } from './tournament-matchday-readiness.component';

describe('TournamentMatchdayReadinessComponent', () => {
  function createComponent(): TournamentMatchdayReadinessComponent {
    const component = Object.create(
      TournamentMatchdayReadinessComponent.prototype,
    ) as TournamentMatchdayReadinessComponent;
    (component as any).id = 't-1';
    component.fixtures = [];
    component.matchStates = [];
    component.filter = 'ALL';
    component.loading = false;
    component.refreshing = false;
    component.error = '';
    return component;
  }

  function state(overrides: Partial<any> = {}): any {
    return {
      fixture: {
        matchId: 'm-1',
        fixtureNumber: 1,
        stage: 'LEAGUE',
        matchName: 'A vs B',
        teamAId: 'a',
        teamBId: 'b',
        teamAName: 'Team A',
        teamBName: 'Team B',
        status: 'SCHEDULED',
        scheduledAt: '2026-12-05T10:00:00Z',
      },
      playingXi: [
        ...Array.from({ length: 11 }, (_, i) => ({ teamId: 'a', playerId: 'a-' + i })),
        ...Array.from({ length: 11 }, (_, i) => ({ teamId: 'b', playerId: 'b-' + i })),
      ],
      toss: { recorded: true, tossWinnerTeamId: 'a', decision: 'BAT' },
      staff: [{ userId: 'scorer', fullName: 'Match Scorer', role: 'SCORER' }],
      broadcast: {
        permissionGranted: true,
        packageActive: true,
        allowed: true,
        canManageStaff: true,
      },
      ...overrides,
    };
  }

  it('marks a fixture ready only when schedule, both XIs, toss and scorer are complete', () => {
    const component = createComponent();

    expect(component.isReady(state())).toBeTrue();
    expect(component.isReady(state({ toss: { recorded: false } }))).toBeFalse();
    expect(component.isReady(state({ staff: [] }))).toBeFalse();
    expect(component.isReady(state({ playingXi: [] }))).toBeFalse();
    expect(
      component.isReady(state({ fixture: { ...state().fixture, scheduledAt: null } })),
    ).toBeFalse();
  });

  it('does not count a broadcast add-on as a prerequisite for match scoring readiness', () => {
    const component = createComponent();

    expect(
      component.isReady(state({ broadcast: { allowed: false, packageActive: false } })),
    ).toBeTrue();
  });

  it('routes incomplete fixtures to the first actionable setup step', () => {
    const component = createComponent();
    const fixture = state({ playingXi: [] });

    expect(component.primaryRoute(fixture)).toEqual(['/matches', 'm-1', 'playing-xi']);
    expect(component.primaryLabel(fixture)).toBe('Complete Playing XI');
    expect(
      component.primaryRoute(state({ fixture: { ...state().fixture, scheduledAt: null } })),
    ).toEqual(['/tournaments', 't-1', 'schedule']);
    expect(component.primaryRoute(state({ toss: { recorded: false } }))).toEqual([
      '/matches',
      'm-1',
      'toss',
    ]);
  });

  it('does not treat permission-limited XI or toss data as pending setup', () => {
    const component = createComponent();
    const xiUnavailable = state({ playingXi: null });
    const tossUnavailable = state({ toss: null });

    expect(component.checklist(xiUnavailable)[1].available).toBeFalse();
    expect(component.primaryRoute(xiUnavailable)).toEqual(['/tournaments', 't-1']);
    expect(component.primaryLabel(xiUnavailable)).toBe('Ask team manager to confirm XI');
    expect(component.checklist(tossUnavailable)[2].available).toBeFalse();
    expect(component.primaryRoute(tossUnavailable)).toEqual(['/tournaments', 't-1']);
    expect(component.primaryLabel(tossUnavailable)).toBe('Review toss access');
  });

  it('routes live and completed fixtures to scoring and results', () => {
    const component = createComponent();

    expect(
      component.primaryRoute(state({ fixture: { ...state().fixture, status: 'LIVE' } })),
    ).toEqual(['/matches', 'm-1', 'live-scoring']);
    expect(
      component.primaryRoute(state({ fixture: { ...state().fixture, status: 'COMPLETED' } })),
    ).toEqual(['/matches', 'm-1', 'result']);
  });

  it('filters readiness cards without mutating the underlying match list', () => {
    const component = createComponent();
    const ready = state();
    const pending = state({ fixture: { ...state().fixture, matchId: 'm-2' }, staff: [] });

    component.matchStates = [ready, pending];
    component.setFilter('ATTENTION');
    expect(component.visibleMatches.map((item) => item.fixture.matchId)).toEqual(['m-2']);
    component.setFilter('READY');
    expect(component.visibleMatches.map((item) => item.fixture.matchId)).toEqual(['m-1']);
  });

  it('keeps broadcast availability separate from the scoring checklist', () => {
    const component = createComponent();
    const fixture = state({
      broadcast: { permissionGranted: true, packageActive: false, allowed: false },
    });

    expect(component.broadcastLabel(fixture)).toBe('Enable broadcast add-on');
    expect(component.broadcastRoute(fixture)).toEqual(['/broadcast', 'm-1', 'access']);
  });
});
