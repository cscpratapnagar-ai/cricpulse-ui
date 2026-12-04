import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, forkJoin, map, of } from 'rxjs';
import { API_BASE_URL } from '../../../../core/config/api.config';

interface Tournament {
  id: string;
  name: string;
  format: string;
  overs: number;
}

interface Fixture {
  matchId: string;
  fixtureNumber: number | null;
  stage: string;
  matchName: string;
  teamAId: string;
  teamBId: string;
  teamAName: string;
  teamBName: string;
  status: string;
  scheduledAt: string | null;
}

interface PlayingPlayer {
  teamId: string;
  playerId: string;
  name: string;
  captain: boolean;
  viceCaptain: boolean;
  wicketKeeper: boolean;
}

interface TossState {
  recorded: boolean;
  tossWinnerTeamId: string | null;
  decision: string | null;
}

interface MatchStaff {
  userId: string;
  fullName: string;
  role: string;
}

interface BroadcastAccess {
  permissionGranted: boolean;
  packageActive: boolean;
  allowed: boolean;
  canManageStaff: boolean;
}

interface FixtureReadiness {
  fixture: Fixture;
  playingXi: PlayingPlayer[] | null;
  toss: TossState | null;
  staff: MatchStaff[] | null;
  broadcast: BroadcastAccess | null;
}

interface ChecklistItem {
  label: string;
  complete: boolean;
  available: boolean;
  detail: string;
}

type ReadinessFilter = 'ALL' | 'ATTENTION' | 'READY' | 'LIVE' | 'COMPLETED';

@Component({
  selector: 'app-tournament-matchday-readiness',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './tournament-matchday-readiness.component.html',
  styleUrl: './tournament-matchday-readiness.component.scss',
})
export class TournamentMatchdayReadinessComponent {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  readonly api = API_BASE_URL;
  readonly id = this.route.snapshot.paramMap.get('id') || '';
  tournament: Tournament | null = null;
  fixtures: Fixture[] = [];
  matchStates: FixtureReadiness[] = [];
  loading = true;
  refreshing = false;
  error = '';
  filter: ReadinessFilter = 'ALL';

  constructor() {
    if (this.id) this.load();
    else this.loading = false;
  }

  load(): void {
    this.loading = true;
    this.error = '';
    forkJoin({
      tournament: this.http.get<Tournament>(`${this.api}/tournaments/${this.id}`),
      fixtures: this.http.get<Fixture[]>(`${this.api}/tournaments/${this.id}/fixtures`),
    }).subscribe({
      next: ({ tournament, fixtures }) => {
        this.tournament = tournament;
        this.fixtures = fixtures || [];
        this.loadFixtureReadiness();
      },
      error: (error) => {
        this.error = error?.error?.message || 'Tournament operations could not be loaded.';
        this.loading = false;
        this.refreshing = false;
      },
    });
  }

  refresh(): void {
    this.refreshing = true;
    this.load();
  }

  private loadFixtureReadiness(): void {
    if (!this.fixtures.length) {
      this.matchStates = [];
      this.loading = false;
      this.refreshing = false;
      return;
    }

    const requests = this.fixtures.map((fixture) =>
      forkJoin({
        playingXi: this.http
          .get<PlayingPlayer[]>(`${this.api}/matches/${fixture.matchId}/playing-xi`)
          .pipe(catchError(() => of(null))),
        toss: this.http
          .get<TossState>(`${this.api}/matches/${fixture.matchId}/toss`)
          .pipe(catchError(() => of(null))),
        staff: this.http
          .get<MatchStaff[]>(`${this.api}/matches/${fixture.matchId}/staff`)
          .pipe(catchError(() => of(null))),
        broadcast: this.http
          .get<BroadcastAccess>(`${this.api}/matches/${fixture.matchId}/broadcast-access-status`)
          .pipe(catchError(() => of(null))),
      }).pipe(map((details) => ({ fixture, ...details }) as FixtureReadiness)),
    );

    forkJoin(requests).subscribe({
      next: (states) => {
        this.matchStates = states;
        this.loading = false;
        this.refreshing = false;
      },
      error: () => {
        this.error = 'Match readiness could not be refreshed. Please try again.';
        this.loading = false;
        this.refreshing = false;
      },
    });
  }

  get readyCount(): number {
    return this.matchStates.filter((state) => this.isReady(state)).length;
  }

  get liveCount(): number {
    return this.fixtures.filter((fixture) => fixture.status === 'LIVE').length;
  }

  get completedCount(): number {
    return this.fixtures.filter((fixture) => fixture.status === 'COMPLETED').length;
  }

  get attentionCount(): number {
    return this.matchStates.filter(
      (state) => state.fixture.status !== 'COMPLETED' && !this.isReady(state),
    ).length;
  }

  get visibleMatches(): FixtureReadiness[] {
    switch (this.filter) {
      case 'ATTENTION':
        return this.matchStates.filter(
          (state) => state.fixture.status !== 'COMPLETED' && !this.isReady(state),
        );
      case 'READY':
        return this.matchStates.filter((state) => this.isReady(state));
      case 'LIVE':
        return this.matchStates.filter((state) => state.fixture.status === 'LIVE');
      case 'COMPLETED':
        return this.matchStates.filter((state) => state.fixture.status === 'COMPLETED');
      default:
        return this.matchStates;
    }
  }

  lineupCounts(state: FixtureReadiness): { teamA: number; teamB: number } {
    if (!state.playingXi) return { teamA: 0, teamB: 0 };

    return {
      teamA: state.playingXi.filter((player) => player.teamId === state.fixture.teamAId).length,
      teamB: state.playingXi.filter((player) => player.teamId === state.fixture.teamBId).length,
    };
  }

  isReady(state: FixtureReadiness): boolean {
    const counts = this.lineupCounts(state);

    return (
      !!state.fixture.scheduledAt &&
      counts.teamA >= 11 &&
      counts.teamB >= 11 &&
      state.toss?.recorded === true &&
      !!state.staff?.some((person) => person.role === 'SCORER')
    );
  }

  checklist(state: FixtureReadiness): ChecklistItem[] {
    const counts = this.lineupCounts(state);

    return [
      {
        label: 'Fixture scheduled',
        complete: !!state.fixture.scheduledAt,
        available: true,
        detail: state.fixture.scheduledAt
          ? this.scheduledLabel(state.fixture.scheduledAt)
          : 'Date and time pending',
      },
      {
        label: 'Playing XI',
        complete: counts.teamA >= 11 && counts.teamB >= 11,
        available: state.playingXi !== null,
        detail:
          state.playingXi === null
            ? 'Lineup access unavailable'
            : `${state.fixture.teamAName} ${counts.teamA}/11 · ${state.fixture.teamBName} ${counts.teamB}/11`,
      },
      {
        label: 'Toss recorded',
        complete: state.toss?.recorded === true,
        available: state.toss !== null,
        detail:
          state.toss === null
            ? 'Toss status unavailable'
            : state.toss.recorded
              ? 'Toss details saved'
              : 'Toss pending',
      },
      {
        label: 'Scorer assigned',
        complete: !!state.staff?.some((person) => person.role === 'SCORER'),
        available: state.staff !== null,
        detail:
          state.staff === null
            ? 'Staff access unavailable'
            : state.staff.some((person) => person.role === 'SCORER')
              ? state.staff
                  .filter((person) => person.role === 'SCORER')
                  .map((person) => person.fullName)
                  .join(', ')
              : 'No scorer assigned',
      },
    ];
  }

  hasBroadcastOperator(state: FixtureReadiness): boolean {
    return !!state.staff?.some((person) => person.role === 'STREAMER');
  }

  broadcastLabel(state: FixtureReadiness): string {
    if (!state.broadcast) return 'Check broadcast access';
    if (state.broadcast.allowed) return 'Open broadcast desk';
    if (!state.broadcast.packageActive) return 'Enable broadcast add-on';
    if (!state.broadcast.permissionGranted) return 'Assign broadcast operator';
    return 'Review broadcast access';
  }

  broadcastRoute(state: FixtureReadiness): string[] {
    return state.broadcast?.allowed
      ? ['/broadcast', state.fixture.matchId, 'control']
      : ['/broadcast', state.fixture.matchId, 'access'];
  }

  primaryRoute(state: FixtureReadiness): string[] {
    const fixture = state.fixture;

    if (fixture.status === 'LIVE') return ['/matches', fixture.matchId, 'live-scoring'];
    if (fixture.status === 'COMPLETED') return ['/matches', fixture.matchId, 'result'];

    const checks = this.checklist(state);
    if (!checks[0].complete) return ['/tournaments', this.id, 'schedule'];
    if (!checks[1].available) return ['/tournaments', this.id];
    if (!checks[1].complete) return ['/matches', fixture.matchId, 'playing-xi'];
    if (!checks[2].available) return ['/tournaments', this.id];
    if (!checks[2].complete) return ['/matches', fixture.matchId, 'toss'];
    if (!checks[3].available || !checks[3].complete) return ['/tournaments', this.id];

    return ['/matches', fixture.matchId];
  }

  primaryLabel(state: FixtureReadiness): string {
    const fixture = state.fixture;

    if (fixture.status === 'LIVE') return 'Open live scoring';
    if (fixture.status === 'COMPLETED') return 'View result';

    const checks = this.checklist(state);
    if (!checks[0].complete) return 'Schedule fixture';
    if (!checks[1].available) return 'Ask team manager to confirm XI';
    if (!checks[1].complete) return 'Complete Playing XI';
    if (!checks[2].available) return 'Review toss access';
    if (!checks[2].complete) return 'Record toss';
    if (!checks[3].available) return 'Review staff access';
    if (!checks[3].complete) return 'Assign match scorer';

    return 'Open match overview';
  }

  scheduledLabel(value: string | null): string {
    if (!value) return 'Not scheduled';

    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? 'Schedule needs review'
      : date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  }

  setFilter(filter: ReadinessFilter): void {
    this.filter = filter;
  }
}
