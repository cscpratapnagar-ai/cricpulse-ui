import { MatchdayFixtureReadiness } from '../../models/tournament-matchday-readiness.model';
import { TournamentMatchdayReadinessComponent } from './tournament-matchday-readiness.component';

describe('TournamentMatchdayReadinessComponent', () => {
  function createComponent(): TournamentMatchdayReadinessComponent {
    const component = Object.create(
      TournamentMatchdayReadinessComponent.prototype,
    ) as TournamentMatchdayReadinessComponent;
    (component as any).id = 't-1';
    component.data = {
      tournament: {
        id: 't-1',
        name: 'Cup',
        format: 'T20',
        overs: 20,
        status: 'ACTIVE',
      },
      fixtures: [],
      totalFixtures: 0,
    };
    component.filter = 'ALL';
    component.loading = false;
    component.refreshing = false;
    component.error = '';
    return component;
  }

  function fixture(overrides: Partial<MatchdayFixtureReadiness> = {}): MatchdayFixtureReadiness {
    return {
      matchId: 'm-1',
      fixtureNumber: 1,
      stage: 'LEAGUE',
      matchName: 'A vs B',
      teamAId: 'a',
      teamAName: 'Team A',
      teamBId: 'b',
      teamBName: 'Team B',
      status: 'SCHEDULED',
      scheduledAt: '2026-12-05T10:00:00Z',
      teamAXiCount: 11,
      teamBXiCount: 11,
      tossRecorded: true,
      scorerCount: 1,
      umpireCount: 2,
      streamerCount: 1,
      broadcastPackageActive: true,
      ...overrides,
    };
  }

  it('requires schedule, XIs, toss and scorer for readiness', () => {
    const component = createComponent();
    expect(component.isReady(fixture())).toBeTrue();
    expect(component.isReady(fixture({ tossRecorded: false }))).toBeFalse();
    expect(component.isReady(fixture({ scorerCount: 0 }))).toBeFalse();
    expect(component.isReady(fixture({ teamAXiCount: 10 }))).toBeFalse();
    expect(component.isReady(fixture({ scheduledAt: null }))).toBeFalse();
  });

  it('does not require broadcast for scoring readiness', () => {
    const component = createComponent();
    expect(component.isReady(fixture({ broadcastPackageActive: false }))).toBeTrue();
  });

  it('routes each incomplete setup action', () => {
    const component = createComponent();
    expect(component.primaryRoute(fixture({ scheduledAt: null }))).toEqual([
      '/tournaments',
      't-1',
      'schedule',
    ]);
    expect(component.primaryRoute(fixture({ teamAXiCount: 8 }))).toEqual([
      '/matches',
      'm-1',
      'playing-xi',
    ]);
    expect(component.primaryRoute(fixture({ tossRecorded: false }))).toEqual([
      '/matches',
      'm-1',
      'toss',
    ]);
    expect(component.primaryRoute(fixture({ scorerCount: 0 }))).toEqual(['/matches', 'm-1']);
  });

  it('routes live and completed matches to scoring and result screens', () => {
    const component = createComponent();
    expect(component.primaryRoute(fixture({ status: 'LIVE' }))).toEqual([
      '/matches',
      'm-1',
      'live-scoring',
    ]);
    expect(component.primaryRoute(fixture({ status: 'COMPLETED' }))).toEqual([
      '/matches',
      'm-1',
      'result',
    ]);
  });

  it('filters fixtures locally from the aggregate snapshot', () => {
    const component = createComponent();
    component.data!.fixtures = [fixture(), fixture({ matchId: 'm-2', scorerCount: 0 })];
    component.setFilter('ATTENTION');
    expect(component.visibleMatches.map((item) => item.matchId)).toEqual(['m-2']);
    component.setFilter('READY');
    expect(component.visibleMatches.map((item) => item.matchId)).toEqual(['m-1']);
  });

  it('keeps live and completed fixtures out of ready and attention totals', () => {
    const component = createComponent();
    component.data!.fixtures = [
      fixture(),
      fixture({ matchId: 'm-live', status: 'LIVE' }),
      fixture({ matchId: 'm-completed', status: 'COMPLETED' }),
      fixture({ matchId: 'm-attention', scorerCount: 0 }),
    ];

    expect(component.readyCount).toBe(1);
    expect(component.attentionCount).toBe(1);

    component.setFilter('READY');
    expect(component.visibleMatches.map((item) => item.matchId)).toEqual(['m-1']);
    component.setFilter('ATTENTION');
    expect(component.visibleMatches.map((item) => item.matchId)).toEqual(['m-attention']);
  });

  it('shows staff counts and selects the broadcast route', () => {
    const component = createComponent();
    const active = fixture();
    const inactive = fixture({ broadcastPackageActive: false });
    expect(active.scorerCount).toBe(1);
    expect(active.umpireCount).toBe(2);
    expect(active.streamerCount).toBe(1);
    expect(component.broadcastRoute(active)).toEqual(['/broadcast', 'm-1', 'control']);
    expect(component.broadcastRoute(inactive)).toEqual(['/broadcast', 'm-1', 'access']);
  });

  it('preserves the existing snapshot after refresh errors', () => {
    const component = createComponent();
    component.data!.fixtures = [fixture()];
    component.error = 'Temporary network failure';
    expect(component.fixtures.length).toBe(1);
    expect(component.tournament?.name).toBe('Cup');
  });
});
