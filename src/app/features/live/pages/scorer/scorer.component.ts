import { API_BASE_URL } from '../../../../core/config/api.config';
import { AsyncPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, OnDestroy, inject } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, interval, of, startWith, Subscription, tap } from 'rxjs';
import { SelectFieldComponent, SelectOption } from '../../../../ui/select-field.component';
import {
  createScoringCommandId,
  LiveScore,
  LiveScoreService,
  scoringDeliveryHeaders,
} from '../../../../core/services/live-score.service';

interface Match {
  id: string;
  name: string;
  format: string;
  status: string;
  teamAId: string;
  teamBId: string;
  teamAName?: string;
  teamBName?: string;
}
interface Player {
  id: string;
  name: string;
  role: string;
  battingStyle: string;
  bowlingStyle: string;
}
interface InningsResponse {
  id: string;
  inningsNumber: number;
}
interface ScorerLeaseState {
  inningsId: string;
  leaseToken: string;
  expiresAt: string;
}
interface PendingDelivery {
  commandId: string;
  payload: {
    inningsId: string;
    overNumber: number;
    ballNumber: number;
    strikerId: string;
    nonStrikerId: string;
    bowlerId: string;
    batRuns: number;
    extraRuns: number;
    extraType: string | null;
    wicketType: string | null;
    dismissedPlayerId: string | null;
  };
  legal: boolean;
  label: string;
  createdAt: string;
}

@Component({
  selector: 'app-scorer',
  standalone: true,
  imports: [AsyncPipe, RouterLink, SelectFieldComponent],
  templateUrl: './scorer.component.html',
  styleUrl: './scorer.component.scss',
})
export class ScorerComponent implements OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly liveScore = inject(LiveScoreService);
  private readonly subscriptions = new Subscription();
  readonly runs = [0, 1, 2, 3, 4, 6];
  readonly inningsOptions: SelectOption[] = [
    { value: '1', label: 'Innings 1' },
    { value: '2', label: 'Innings 2' },
  ];
  matchId = this.route.snapshot.paramMap.get('id') || '';
  match: Match | null = null;
  inningsId = '';
  inningsNumber = '1';
  battingTeamId = '';
  strikerId = '';
  nonStrikerId = '';
  bowlerId = '';
  battingPlayers: Player[] = [];
  bowlingPlayers: Player[] = [];
  score$ = of<LiveScore | null>(null);
  starting = false;
  message = '';
  currentLegalBalls = 0;
  currentOver = 0;
  currentBall = 1;
  overBalls: string[] = [];
  partnershipRuns = 0;
  partnershipBalls = 0;
  leaseToken = '';
  leaseReady = false;
  leaseMessage = 'Claiming scorer session…';
  private pendingCommandId = '';
  pendingDeliveries: PendingDelivery[] = [];
  syncingOfflineDeliveries = false;
  offlineQueueMessage = '';
  private readonly onlineHandler = () => {
    this.offlineQueueMessage = 'Connection restored. Reconnecting scorer session…';
    this.acquireScorerLease();
  };

  constructor() {
    if (typeof window !== 'undefined') window.addEventListener('online', this.onlineHandler);
    if (this.matchId) this.loadMatch();
    this.subscriptions.add(
      this.route.queryParamMap.subscribe((params) => {
        const inningsId = params.get('inningsId');
        if (!inningsId || inningsId === this.inningsId) return;
        this.inningsId = inningsId;
        this.restorePendingDeliveries();
        this.connectLive();
        this.acquireScorerLease();
      }),
    );
  }

  get teamOptions(): SelectOption[] {
    return this.match
      ? [
          { value: this.match.teamAId, label: this.match.teamAName || 'Team A' },
          { value: this.match.teamBId, label: this.match.teamBName || 'Team B' },
        ]
      : [];
  }
  get battingOptions(): SelectOption[] {
    return this.battingPlayers.map((p) => ({ value: p.id, label: p.name }));
  }
  get bowlingOptions(): SelectOption[] {
    return this.bowlingPlayers.map((p) => ({ value: p.id, label: p.name }));
  }
  get battingTeamName(): string {
    if (!this.match) return 'Batting team';
    return this.battingTeamId === this.match.teamBId
      ? this.match.teamBName || 'Team B'
      : this.match.teamAName || 'Team A';
  }
  get currentOverLabel(): string {
    return `${this.currentOver}.${Math.max(0, this.currentBall - 1)}`;
  }

  private loadMatch(): void {
    this.http.get<Match>(`${API_BASE_URL}/matches/${this.matchId}`).subscribe({
      next: (m) => {
        this.match = m;
        this.battingTeamId = m.teamAId;
        this.loadPlayers(m.teamAId, m.teamBId);
      },
      error: () => (this.message = 'Could not load the match.'),
    });
  }
  private loadPlayers(battingId: string, bowlingId: string): void {
    this.http.get<Player[]>(`${API_BASE_URL}/players/teams/${battingId}`).subscribe({
      next: (p) => {
        this.battingPlayers = p;
        this.strikerId = p[0]?.id || '';
        this.nonStrikerId = p[1]?.id || '';
      },
      error: () => (this.battingPlayers = []),
    });
    this.http.get<Player[]>(`${API_BASE_URL}/players/teams/${bowlingId}`).subscribe({
      next: (p) => {
        this.bowlingPlayers = p;
        this.bowlerId = p[0]?.id || '';
      },
      error: () => (this.bowlingPlayers = []),
    });
  }

  startInnings(): void {
    if (!this.match || !this.battingTeamId) {
      this.message = 'Choose the batting team first.';
      return;
    }
    this.starting = true;
    this.message = 'Starting innings…';
    this.http
      .post<InningsResponse>(`${API_BASE_URL}/scoring/innings`, {
        matchId: this.match.id,
        inningsNumber: Number(this.inningsNumber),
        battingTeamId: this.battingTeamId,
      })
      .subscribe({
        next: (r) => {
          this.starting = false;
          this.inningsId = r.id;
          this.inningsNumber = String(r.inningsNumber);
          this.router
            .navigate(['/matches', this.matchId, 'live-scoring'], {
              queryParams: {
                inningsId: r.id,
                striker: this.strikerId,
                nonStriker: this.nonStrikerId,
                bowler: this.bowlerId,
              },
            })
            .then((ok) => {
              if (!ok) {
                this.message = 'Innings started, but Live Scoring navigation failed.';
                this.connectLive();
                this.acquireScorerLease();
              }
            })
            .catch(() => {
              this.message = 'Innings started, but Live Scoring navigation failed.';
              this.connectLive();
              this.acquireScorerLease();
            });
        },
        error: (err) => {
          this.starting = false;
          if (
            err?.status === 400 &&
            String(err?.error?.message || '')
              .toLowerCase()
              .includes('already exists')
          ) {
            this.message = 'Innings already exists. Opening Live Scoring…';
            this.http
              .get<LiveScore>(`${API_BASE_URL}/matches/${this.matchId}/current-innings`)
              .subscribe({
                next: (existing) => {
                  this.inningsId = existing.inningsId;
                  this.router.navigate(['/matches', this.matchId, 'live-scoring'], {
                    queryParams: { inningsId: existing.inningsId },
                  });
                },
                error: () => {
                  this.message = 'Innings already exists, but could not load it.';
                },
              });
            return;
          }
          this.message = err?.error?.message || 'Could not start innings.';
        },
      });
  }

  private acquireScorerLease(): void {
    if (!this.inningsId) return;
    this.leaseReady = false;
    this.leaseMessage = 'Claiming scorer session…';
    const storageKey = `cricpulse:scorer-lease:${this.inningsId}`;
    try {
      this.leaseToken = sessionStorage.getItem(storageKey) || crypto.randomUUID();
      sessionStorage.setItem(storageKey, this.leaseToken);
    } catch {
      this.leaseToken = crypto.randomUUID();
    }
    this.http
      .post<ScorerLeaseState>(`${API_BASE_URL}/scoring/innings/${this.inningsId}/lease`, {
        leaseToken: this.leaseToken,
      })
      .subscribe({
        next: () => {
          this.leaseReady = true;
          this.leaseMessage = 'Scorer session secured';
          this.subscriptions.add(interval(10_000).subscribe(() => this.renewScorerLease()));
          this.flushPendingDeliveries();
        },
        error: (error) => {
          this.leaseReady = false;
          this.leaseMessage =
            error?.status === 409
              ? 'Another scorer currently controls this innings.'
              : 'Could not secure scorer session. Refresh and try again.';
        },
      });
  }

  private renewScorerLease(): void {
    if (!this.inningsId || !this.leaseToken || !this.leaseReady) return;
    this.http
      .put<ScorerLeaseState>(`${API_BASE_URL}/scoring/innings/${this.inningsId}/lease`, {
        leaseToken: this.leaseToken,
      })
      .subscribe({
        error: () => {
          this.leaseReady = false;
          this.leaseMessage = 'Scorer session expired. Reconnect before scoring.';
        },
      });
  }

  private connectLive(): void {
    if (this.inningsId)
      this.score$ = this.liveScore.watch(this.inningsId).pipe(
        startWith(null),
        tap((score) => {
          if (!score || score.inningsId !== this.inningsId) return;
          this.currentLegalBalls = score.legalBalls ?? 0;
          this.currentOver = score.currentOver ?? Math.floor(this.currentLegalBalls / 6);
          this.currentBall = score.currentBall ?? (this.currentLegalBalls % 6) + 1;
          this.overBalls = score.overBalls ?? [];
          this.partnershipRuns = score.partnership?.runs ?? 0;
          this.partnershipBalls = score.partnership?.balls ?? 0;
        }),
        catchError(() => of(null)),
      );
  }

  record(runs: number): void {
    this.submit(runs, 0, null, null, true);
  }
  extra(type: string): void {
    this.submit(0, 1, type, null, type !== 'WIDE' && type !== 'NO_BALL');
  }
  wicket(): void {
    this.submit(0, 0, null, 'BOWLED', true);
  }
  private submit(
    batRuns: number,
    extraRuns: number,
    extraType: string | null,
    wicketType: string | null,
    legal = true,
  ): void {
    if (!this.inningsId) {
      this.message = 'Start an innings first.';
      return;
    }
    if (
      (!this.leaseReady || !this.leaseToken) &&
      typeof navigator !== 'undefined' &&
      navigator.onLine
    ) {
      this.message = 'Scorer session is not secured. Reconnect before scoring.';
      return;
    }
    if ((this.pendingDeliveries.length || this.syncingOfflineDeliveries) && navigator.onLine) {
      this.message = 'Wait until saved deliveries finish syncing before entering another ball.';
      return;
    }
    if (!this.strikerId || !this.nonStrikerId || !this.bowlerId) {
      this.message = 'Select striker, non-striker and bowler.';
      return;
    }
    const payload = {
      inningsId: this.inningsId,
      overNumber: this.currentOver,
      ballNumber: this.currentBall,
      strikerId: this.strikerId,
      nonStrikerId: this.nonStrikerId,
      bowlerId: this.bowlerId,
      batRuns,
      extraRuns,
      extraType,
      wicketType,
      dismissedPlayerId: wicketType ? this.strikerId : null,
    };
    this.pendingCommandId ||= createScoringCommandId();
    const commandId = this.pendingCommandId;
    const label = wicketType ? 'Wicket' : `${batRuns || extraType || 0} run(s)`;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.enqueuePendingDelivery({
        commandId,
        payload,
        legal,
        label,
        createdAt: new Date().toISOString(),
      });
      this.applyDeliveryToLocalDisplay(payload, legal);
      this.pendingCommandId = '';
      this.message = 'Offline delivery saved on this device. It will sync after reconnection.';
      return;
    }
    this.http
      .post<LiveScore>(`${API_BASE_URL}/scoring/innings/${this.inningsId}/deliveries`, payload, {
        headers: scoringDeliveryHeaders(commandId, this.leaseToken),
      })
      .subscribe({
        next: () => {
          this.pendingCommandId = '';
          this.applyDeliveryToLocalDisplay(payload, legal);
          this.message = `${label} recorded`;
        },
        error: (error) => {
          if (error?.status === 0 || error?.status >= 500) {
            this.enqueuePendingDelivery({
              commandId,
              payload,
              legal,
              label,
              createdAt: new Date().toISOString(),
            });
            this.applyDeliveryToLocalDisplay(payload, legal);
            this.pendingCommandId = '';
            this.message =
              'Delivery response was interrupted. Saved for safe retry with the same command ID.';
            return;
          }
          this.message =
            error?.status === 409
              ? 'Scorer lease expired. Reconnect the lease before retrying this delivery.'
              : error?.error?.message || 'Delivery was rejected. No automatic retry was made.';
        },
      });
  }

  private get offlineQueueStorageKey(): string {
    return `cricpulse:offline-deliveries:${this.inningsId}`;
  }

  private restorePendingDeliveries(): void {
    this.pendingDeliveries = [];
    if (!this.inningsId || typeof localStorage === 'undefined') return;
    try {
      const raw = localStorage.getItem(this.offlineQueueStorageKey);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        this.pendingDeliveries = parsed.filter(
          (item): item is PendingDelivery =>
            !!item &&
            typeof item.commandId === 'string' &&
            typeof item.payload?.inningsId === 'string' &&
            item.payload.inningsId === this.inningsId,
        );
      }
    } catch {
      this.offlineQueueMessage =
        'Saved delivery queue could not be read. Do not clear browser data until it is recovered.';
    }
  }

  private persistPendingDeliveries(): void {
    if (typeof localStorage === 'undefined' || !this.inningsId) return;
    try {
      if (this.pendingDeliveries.length) {
        localStorage.setItem(this.offlineQueueStorageKey, JSON.stringify(this.pendingDeliveries));
      } else {
        localStorage.removeItem(this.offlineQueueStorageKey);
      }
    } catch {
      this.offlineQueueMessage =
        'Browser storage is full. Stop scoring and export/recover pending deliveries before leaving this page.';
    }
  }

  private enqueuePendingDelivery(delivery: PendingDelivery): void {
    if (!this.pendingDeliveries.some((item) => item.commandId === delivery.commandId)) {
      this.pendingDeliveries = [...this.pendingDeliveries, delivery];
      this.persistPendingDeliveries();
    }
  }

  private applyDeliveryToLocalDisplay(payload: PendingDelivery['payload'], legal: boolean): void {
    const { batRuns, extraRuns, extraType, wicketType } = payload;
    this.overBalls = [
      ...this.overBalls,
      wicketType
        ? 'W'
        : extraType === 'WIDE'
          ? 'Wd'
          : extraType === 'NO_BALL'
            ? 'Nb'
            : String(batRuns + extraRuns),
    ];
    this.partnershipRuns += batRuns + extraRuns;
    this.partnershipBalls += legal ? 1 : 0;
    if (legal) {
      this.currentLegalBalls++;
      if (this.currentLegalBalls % 6 === 0) {
        this.currentOver++;
        this.currentBall = 1;
        this.overBalls = [];
      } else {
        this.currentBall++;
      }
    }
  }

  retryOfflineDeliveries(): void {
    if (!this.inningsId || !this.pendingDeliveries.length) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.offlineQueueMessage = 'Still offline. Saved deliveries are safe on this device.';
      return;
    }
    if (!this.leaseReady) {
      this.offlineQueueMessage = 'Claiming a valid scorer lease before syncing saved deliveries…';
      this.acquireScorerLease();
      return;
    }
    this.flushPendingDeliveries();
  }

  private flushPendingDeliveries(): void {
    if (
      this.syncingOfflineDeliveries ||
      !this.pendingDeliveries.length ||
      !this.leaseReady ||
      !this.leaseToken ||
      (typeof navigator !== 'undefined' && !navigator.onLine)
    )
      return;

    const delivery = this.pendingDeliveries[0];
    this.syncingOfflineDeliveries = true;
    this.offlineQueueMessage = `Syncing saved delivery ${this.pendingDeliveries.length}…`;
    this.http
      .post<LiveScore>(
        `${API_BASE_URL}/scoring/innings/${this.inningsId}/deliveries`,
        delivery.payload,
        { headers: scoringDeliveryHeaders(delivery.commandId, this.leaseToken) },
      )
      .subscribe({
        next: () => {
          this.pendingDeliveries = this.pendingDeliveries.filter(
            (item) => item.commandId !== delivery.commandId,
          );
          this.persistPendingDeliveries();
          this.syncingOfflineDeliveries = false;
          this.offlineQueueMessage = this.pendingDeliveries.length
            ? `${this.pendingDeliveries.length} saved delivery/deliveries remaining.`
            : 'All saved deliveries synced. Refreshing authoritative score…';
          this.flushPendingDeliveries();
        },
        error: (error) => {
          this.syncingOfflineDeliveries = false;
          if (error?.status === 409 || error?.status === 401 || error?.status === 403) {
            this.leaseReady = false;
            this.leaseMessage = 'Scorer lease expired or access changed.';
            this.offlineQueueMessage =
              'Sync paused. Saved deliveries were kept; reclaim the scorer lease before retrying.';
          } else if (error?.status === 0 || error?.status >= 500) {
            this.offlineQueueMessage =
              'Sync paused because the server is unavailable. Saved deliveries remain on this device.';
          } else {
            this.offlineQueueMessage =
              'A saved delivery was rejected. Queue is paused and retained for manual review.';
          }
        },
      });
  }

  undo(): void {
    if (!this.inningsId) {
      this.message = 'Start an innings first.';
      return;
    }
    if (!this.leaseReady || !this.leaseToken) {
      this.message = 'Scorer session is not secured. Reconnect before undo.';
      return;
    }
    this.http
      .post(
        `${API_BASE_URL}/scoring/innings/${this.inningsId}/undo`,
        {},
        { headers: { 'X-Scorer-Lease': this.leaseToken } },
      )
      .subscribe({
        next: () => {
          this.message = 'Last delivery undone';
          this.currentLegalBalls = Math.max(0, this.currentLegalBalls - 1);
          this.currentBall = Math.max(1, this.currentBall - 1);
        },
        error: () => (this.message = 'Nothing to undo or scorer session expired'),
      });
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
    if (typeof window !== 'undefined') window.removeEventListener('online', this.onlineHandler);
    if (this.inningsId && this.leaseToken) {
      this.http
        .delete(`${API_BASE_URL}/scoring/innings/${this.inningsId}/lease`, {
          headers: { 'X-Scorer-Lease': this.leaseToken },
        })
        .subscribe({ error: () => undefined });
    }
  }

  overs(balls: number): string {
    return `${Math.floor(balls / 6)}.${balls % 6}`;
  }
}
