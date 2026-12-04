import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import {
  MatchdayFixtureReadiness,
  TournamentMatchdayReadinessResponse,
} from '../../models/tournament-matchday-readiness.model';
import { TournamentMatchdayReadinessService } from '../../services/tournament-matchday-readiness.service';

interface ChecklistItem {
  label: string;
  complete: boolean;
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
  private readonly route = inject(ActivatedRoute);
  private readonly readinessService = inject(TournamentMatchdayReadinessService);
  readonly id = this.route.snapshot.paramMap.get('id') || '';

  data: TournamentMatchdayReadinessResponse | null = null;
  loading = false;
  refreshing = false;
  error = '';
  filter: ReadinessFilter = 'ALL';

  constructor() {
    if (this.id) this.load();
    else {
      this.error = 'A tournament ID is required to load match-day readiness.';
    }
  }

  get tournament() {
    return this.data?.tournament ?? null;
  }

  get fixtures(): MatchdayFixtureReadiness[] {
    return this.data?.fixtures ?? [];
  }

  load(): void {
    if (!this.id) return;
    const hasExistingData = this.data !== null;
    this.loading = !hasExistingData;
    this.refreshing = hasExistingData;
    this.error = '';

    this.readinessService
      .getReadiness(this.id)
      .pipe(
        finalize(() => {
          this.loading = false;
          this.refreshing = false;
        }),
      )
      .subscribe({
        next: (response) => {
          this.data = {
            ...response,
            fixtures: Array.isArray(response.fixtures) ? response.fixtures : [],
            totalFixtures: Number.isFinite(response.totalFixtures)
              ? response.totalFixtures
              : (response.fixtures?.length ?? 0),
          };
        },
        error: (httpError) => {
          this.error =
            httpError?.error?.message || 'Could not load readiness. Check access and try again.';
        },
      });
  }

  refresh(): void {
    this.load();
  }

  get readyCount(): number {
    return this.fixtures.filter(
      (fixture) => fixture.status !== 'LIVE' && fixture.status !== 'COMPLETED' && this.isReady(fixture),
    ).length;
  }

  get liveCount(): number {
    return this.fixtures.filter((fixture) => fixture.status === 'LIVE').length;
  }

  get completedCount(): number {
    return this.fixtures.filter((fixture) => fixture.status === 'COMPLETED').length;
  }

  get attentionCount(): number {
    return this.fixtures.filter(
      (fixture) =>
        fixture.status !== 'LIVE' &&
        fixture.status !== 'COMPLETED' &&
        !this.isReady(fixture),
    ).length;
  }

  get visibleMatches(): MatchdayFixtureReadiness[] {
    switch (this.filter) {
      case 'ATTENTION':
        return this.fixtures.filter(
          (fixture) =>
            fixture.status !== 'LIVE' &&
            fixture.status !== 'COMPLETED' &&
            !this.isReady(fixture),
        );
      case 'READY':
        return this.fixtures.filter(
          (fixture) =>
            fixture.status !== 'LIVE' &&
            fixture.status !== 'COMPLETED' &&
            this.isReady(fixture),
        );
      case 'LIVE':
        return this.fixtures.filter((fixture) => fixture.status === 'LIVE');
      case 'COMPLETED':
        return this.fixtures.filter((fixture) => fixture.status === 'COMPLETED');
      default:
        return this.fixtures;
    }
  }

  isReady(fixture: MatchdayFixtureReadiness): boolean {
    return (
      !!fixture.scheduledAt &&
      fixture.teamAXiCount >= 11 &&
      fixture.teamBXiCount >= 11 &&
      fixture.tossRecorded &&
      fixture.scorerCount > 0
    );
  }

  checklist(fixture: MatchdayFixtureReadiness): ChecklistItem[] {
    return [
      {
        label: 'Fixture scheduled',
        complete: !!fixture.scheduledAt,
        detail: this.scheduledLabel(fixture.scheduledAt),
      },
      {
        label: 'Playing XI',
        complete: fixture.teamAXiCount >= 11 && fixture.teamBXiCount >= 11,
        detail: [
          fixture.teamAName,
          `${fixture.teamAXiCount}/11 ·`,
          fixture.teamBName,
          `${fixture.teamBXiCount}/11`,
        ].join(' '),
      },
      {
        label: 'Toss recorded',
        complete: fixture.tossRecorded,
        detail: fixture.tossRecorded ? 'Toss details saved' : 'Toss pending',
      },
      {
        label: 'Scorer assigned',
        complete: fixture.scorerCount > 0,
        detail:
          fixture.scorerCount > 0
            ? `${fixture.scorerCount} scorer(s) assigned`
            : 'No scorer assigned',
      },
    ];
  }

  broadcastLabel(fixture: MatchdayFixtureReadiness): string {
    return fixture.broadcastPackageActive ? 'Open broadcast desk' : 'View broadcast access';
  }

  broadcastRoute(fixture: MatchdayFixtureReadiness): string[] {
    return fixture.broadcastPackageActive
      ? ['/broadcast', fixture.matchId, 'control']
      : ['/broadcast', fixture.matchId, 'access'];
  }

  primaryRoute(fixture: MatchdayFixtureReadiness): string[] {
    if (fixture.status === 'LIVE') {
      return ['/matches', fixture.matchId, 'live-scoring'];
    }
    if (fixture.status === 'COMPLETED') {
      return ['/matches', fixture.matchId, 'result'];
    }
    if (!fixture.scheduledAt) return ['/tournaments', this.id, 'schedule'];
    if (fixture.teamAXiCount < 11 || fixture.teamBXiCount < 11) {
      return ['/matches', fixture.matchId, 'playing-xi'];
    }
    if (!fixture.tossRecorded) return ['/matches', fixture.matchId, 'toss'];
    if (fixture.scorerCount === 0) return ['/matches', fixture.matchId];
    return ['/matches', fixture.matchId];
  }

  primaryLabel(fixture: MatchdayFixtureReadiness): string {
    if (fixture.status === 'LIVE') return 'Open live scoring';
    if (fixture.status === 'COMPLETED') return 'View result';
    if (!fixture.scheduledAt) return 'Schedule fixture';
    if (fixture.teamAXiCount < 11 || fixture.teamBXiCount < 11) {
      return 'Complete Playing XI';
    }
    if (!fixture.tossRecorded) return 'Record toss';
    if (fixture.scorerCount === 0) return 'Assign match scorer';
    return 'Open match overview';
  }

  scheduledLabel(value: string | null): string {
    if (!value) return 'Not scheduled';
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? 'Schedule needs review'
      : date.toLocaleString('en-IN', {
          dateStyle: 'medium',
          timeStyle: 'short',
        });
  }

  setFilter(filter: ReadinessFilter): void {
    this.filter = filter;
  }
}
