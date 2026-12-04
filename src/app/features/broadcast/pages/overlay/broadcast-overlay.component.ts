import { AsyncPipe, DOCUMENT } from '@angular/common';
import { Component, OnDestroy, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { HttpClient, HttpContext } from '@angular/common/http';
import {
  BehaviorSubject,
  catchError,
  filter,
  finalize,
  map,
  merge,
  of,
  switchMap,
  tap,
  Subscription,
} from 'rxjs';
import { API_ORIGIN } from '../../../../core/config/api.config';
import { CricPulseScorebugComponent } from '../../components/scorebug/cricpulse-scorebug.component';
import { SKIP_GLOBAL_LOADING } from '../../../../core/interceptors/loading.interceptor';
import {
  LiveBatter,
  LiveRecentBall,
  LiveScore,
  LiveScoreService,
} from '../../../../core/services/live-score.service';

interface Match {
  id: string;
  name: string;
  format?: string;
  status?: string;
  totalOvers?: number | null;
  teamAId?: string;
  teamBId?: string;
  teamAName?: string;
  teamBName?: string;
  currentInningsId?: string | null;
  winningTeamId?: string | null;
  resultType?: string | null;
  resultText?: string | null;
}
interface BroadcastInnings {
  score: LiveScore;
  battingTeamId?: string;
  bowlingTeamId?: string;
  targetRuns?: number | null;
  declared?: boolean;
  superOver?: boolean;
}
interface PublicSponsor {
  id: string;
  name: string;
  tagline: string | null;
  logoUrl: string | null;
  sponsorType: string;
  displayDurationSeconds: number;
  eventType: string;
}

interface BroadcastState {
  match: Match;
  innings: BroadcastInnings[];
}
type OverlayMode =
  | 'strip'
  | 'batter'
  | 'bowler'
  | 'partnership'
  | 'fall-of-wickets'
  | 'innings-break'
  | 'match-result'
  | 'sponsor'
  | 'event'
  | 'auto';
type EventKind =
  | 'FOUR'
  | 'SIX'
  | 'WICKET'
  | 'NEW_BATTER'
  | 'MILESTONE'
  | 'OVER_COMPLETE'
  | 'INNINGS_BREAK'
  | 'RESULT'
  | 'PLAYER_OF_THE_MATCH'
  | 'MATCH_START';
const OVERLAY_MODES: readonly OverlayMode[] = [
  'strip',
  'batter',
  'bowler',
  'partnership',
  'fall-of-wickets',
  'innings-break',
  'match-result',
  'sponsor',
  'event',
  'auto',
];
const OVERLAY_THEMES = ['lime', 'blue', 'purple', 'orange'] as const;
const EVENT_KINDS: readonly EventKind[] = [
  'FOUR',
  'SIX',
  'WICKET',
  'NEW_BATTER',
  'MILESTONE',
  'OVER_COMPLETE',
  'INNINGS_BREAK',
  'RESULT',
  'PLAYER_OF_THE_MATCH',
  'MATCH_START',
];

function readOverlayMode(value: string | null): OverlayMode {
  return OVERLAY_MODES.includes(value as OverlayMode) ? (value as OverlayMode) : 'strip';
}

function readOverlayTheme(value: string | null): 'lime' | 'blue' | 'purple' | 'orange' {
  return OVERLAY_THEMES.includes(value as (typeof OVERLAY_THEMES)[number])
    ? (value as (typeof OVERLAY_THEMES)[number])
    : 'lime';
}

function readEventKind(value: string | null): EventKind {
  return EVENT_KINDS.includes(value as EventKind) ? (value as EventKind) : 'FOUR';
}

interface AutoEvent {
  kind: EventKind;
  title: string;
  detail: string;
  mark: string;
  version: number;
  milestoneLevel?: 50 | 100;
  eventKey?: string;
}

@Component({
  selector: 'app-broadcast-overlay',
  standalone: true,
  imports: [AsyncPipe, CricPulseScorebugComponent],
  templateUrl: './broadcast-overlay.component.html',
  styleUrl: './broadcast-overlay.component.scss',
})
export class BroadcastOverlayComponent implements OnDestroy {
  private readonly document = inject(DOCUMENT);
  private readonly route = inject(ActivatedRoute);
  private readonly http = inject(HttpClient);
  private readonly liveScore = inject(LiveScoreService);
  readonly matchId = this.route.snapshot.paramMap.get('id') || '';
  readonly theme = readOverlayTheme(this.route.snapshot.queryParamMap.get('theme'));
  readonly mode = readOverlayMode(this.route.snapshot.queryParamMap.get('mode'));
  readonly eventKind = readEventKind(this.route.snapshot.queryParamMap.get('event'));
  match: Match | null = null;
  innings: BroadcastInnings[] = [];
  score$ = of<LiveScore | null>(null);
  private readonly localScore$ = new BehaviorSubject<LiveScore | null>(null);
  private localScoreChannel?: BroadcastChannel;
  private localRelaySocket?: WebSocket;
  private localRelayReconnectTimer?: ReturnType<typeof setTimeout>;
  private localRelayReconnectDelay = 1000;
  private destroyed = false;
  autoEvent: AutoEvent | null = null;
  private currentInningsId: string | null = null;
  private localScoreStreamInningsId: string | null = null;
  private localScoreStreamInningsNumber = 0;
  private localRelayPreviousScore: LiveScore | null = null;
  private lastArbitratedScore: LiveScore | null = null;
  private lastArbitratedSource: 'SERVER' | 'LOCAL' | null = null;
  private readonly handleNetworkOffline = () => this.onNetworkOffline();
  private readonly handleNetworkOnline = () => this.onNetworkOnline();
  private previousScore: LiveScore | null = null;
  private previousInningsId: string | null = null;
  private autoTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly pendingAutoEvents: AutoEvent[] = [];
  /** Remember displayed and queued event identities across feed reconnects. */
  private readonly seenAutoEventKeys = new Set<string>();
  private autoEventActive = false;
  private refreshTimer: ReturnType<typeof setInterval> | undefined;
  private refreshInFlight = false;
  private refreshSubscription?: Subscription;
  private refreshRetryTimer?: ReturnType<typeof setTimeout>;
  private refreshRetryAttempt = 0;
  private matchStartSponsorRequested = false;
  private matchResultSponsorRequested = false;
  private sponsorRequestSequence = 0;
  broadcastError: string | null = null;
  broadcastHealth: 'CONNECTING' | 'LIVE' | 'LOCAL' | 'STALE' | 'ERROR' | 'OFFLINE' = 'CONNECTING';
  activeSponsor: PublicSponsor | null = null;
  get sponsorType() {
    return (
      this.activeSponsor?.sponsorType ||
      this.route.snapshot.queryParamMap.get('sponsorType') ||
      'CUSTOM'
    );
  }
  get sponsorName() {
    return (
      this.activeSponsor?.name ||
      this.route.snapshot.queryParamMap.get('sponsorName') ||
      'YOUR BRAND'
    );
  }
  get sponsorTagline() {
    return (
      this.activeSponsor?.tagline ||
      this.route.snapshot.queryParamMap.get('sponsorTagline') ||
      'PROUD PARTNER OF THE GAME'
    );
  }
  get sponsorLogo() {
    return this.activeSponsor?.logoUrl?.startsWith('/api/')
      ? API_ORIGIN + this.activeSponsor.logoUrl
      : this.activeSponsor?.logoUrl || this.route.snapshot.queryParamMap.get('sponsorLogo') || '';
  }
  get sponsorLabel() {
    return (
      this.route.snapshot.queryParamMap.get('sponsorLabel') ||
      (this.activeSponsor?.sponsorType === 'OVER_SPONSOR' ? 'OVER SPONSOR' : 'POWERED BY')
    );
  }
  get sponsorDuration() {
    return Math.min(
      30,
      Math.max(
        5,
        this.activeSponsor?.displayDurationSeconds ||
          Number(this.route.snapshot.queryParamMap.get('duration')) ||
          10,
      ),
    );
  }
  readonly showOverSponsor = this.route.snapshot.queryParamMap.get('overSponsor') === 'true';

  constructor() {
    // OBS Browser Sources need the page canvas itself to remain transparent;
    // the normal application theme paints html/body with an opaque background.
    this.document.documentElement.classList.add('cricpulse-overlay-mode');
    window.addEventListener('offline', this.handleNetworkOffline);
    window.addEventListener('online', this.handleNetworkOnline);
    if (typeof BroadcastChannel !== 'undefined') {
      this.localScoreChannel = new BroadcastChannel('cricpulse-live-score');
      this.localScoreChannel.onmessage = (event: MessageEvent) => {
        this.acceptLocalScoreMessage(event.data);
      };
    }
    if (!this.matchId) return;
    this.connectLocalObsRelay();
    if (this.mode !== 'sponsor') {
      this.refreshBroadcastState();
      this.refreshTimer = setInterval(() => this.refreshBroadcastState(), 2000);
      if (this.mode === 'event') this.loadSponsorForEvent(this.eventKind);
    }
  }

  ngOnDestroy() {
    this.destroyed = true;
    window.removeEventListener('offline', this.handleNetworkOffline);
    window.removeEventListener('online', this.handleNetworkOnline);
    this.document.documentElement.classList.remove('cricpulse-overlay-mode');
    this.localScoreChannel?.close();
    if (this.localRelayReconnectTimer) clearTimeout(this.localRelayReconnectTimer);
    this.localRelaySocket?.close();
    this.localRelaySocket = undefined;
    this.refreshSubscription?.unsubscribe();
    this.refreshSubscription = undefined;
    this.localScore$.complete();
    if (this.autoTimer) clearTimeout(this.autoTimer);
    this.pendingAutoEvents.length = 0;
    this.autoEventActive = false;
    if (this.refreshTimer) clearInterval(this.refreshTimer);
    if (this.refreshRetryTimer) clearTimeout(this.refreshRetryTimer);
  }

  private acceptLocalScoreMessage(message: any): void {
    if (
      message?.source !== 'cricpulse-scorer' ||
      message?.matchId !== this.matchId ||
      !message?.score?.inningsId ||
      message.score.matchId !== this.matchId ||
      (message.match?.id && message.match.id !== this.matchId)
    ) {
      return;
    }

    const score = message.score as LiveScore;
    const inningsId = score.inningsId;
    const isNewInnings = inningsId !== this.localScoreStreamInningsId;
    const incomingInningsNumber = Number(score.inningsNumber);

    // A reconnect can replay a buffered frame from an earlier innings. Never
    // move the overlay back to a lower innings, or switch IDs without an
    // innings number that proves the new stream is later.
    if (isNewInnings && this.localScoreStreamInningsId) {
      if (
        !Number.isFinite(incomingInningsNumber) ||
        incomingInningsNumber <= this.localScoreStreamInningsNumber
      ) {
        return;
      }
    }

    // The local relay can replay buffered BroadcastChannel/WebSocket messages
    // after OBS reconnects. Apply the same monotonic snapshot contract as the
    // authoritative feed before changing health, match metadata, or the score.
    if (
      !isNewInnings &&
      (!this.isFreshLocalRelayScore(score) || !this.canAcceptFeedSnapshot(score, 'LOCAL'))
    ) {
      return;
    }

    if (isNewInnings) {
      this.previousScore = null;
      this.localRelayPreviousScore = null;
      this.previousInningsId = this.currentInningsId;
      this.currentInningsId = inningsId;
      this.localScoreStreamInningsId = inningsId;
      this.localScoreStreamInningsNumber = Number.isFinite(incomingInningsNumber)
        ? incomingInningsNumber
        : this.localScoreStreamInningsNumber;
      this.resetFeedArbitration();
      this.score$ = this.createArbitratedScoreStream(inningsId);
    }

    if (message.match) this.match = message.match as Match;
    this.innings = [
      {
        score,
        battingTeamId: message.battingTeamId,
        bowlingTeamId: message.bowlingTeamId,
      },
    ];
    this.broadcastError = null;
    this.broadcastHealth = 'LOCAL';
    this.localRelayPreviousScore = score;
    this.localScore$.next(score);
  }

  private onNetworkOffline(): void {
    if (this.destroyed) return;
    this.refreshSubscription?.unsubscribe();
    this.refreshSubscription = undefined;
    if (this.refreshRetryTimer) clearTimeout(this.refreshRetryTimer);
    this.refreshRetryTimer = undefined;
    this.broadcastHealth = this.localScore$.value ? 'LOCAL' : 'OFFLINE';
    this.broadcastError = 'Internet connection unavailable. Waiting to reconnect…';
  }

  private onNetworkOnline(): void {
    if (this.destroyed) return;
    this.broadcastError = null;
    this.broadcastHealth = this.localScore$.value ? 'LOCAL' : 'CONNECTING';
    this.refreshRetryAttempt = 0;
    if (this.mode !== 'sponsor') this.refreshBroadcastState();
  }

  private isFreshLocalRelayScore(score: LiveScore): boolean {
    const previous = this.localRelayPreviousScore;
    if (!previous || previous.inningsId !== score.inningsId) return true;

    const previousVersion = previous.eventVersion;
    const nextVersion = score.eventVersion;
    if (typeof previousVersion === 'number' && Number.isFinite(previousVersion)) {
      return (
        typeof nextVersion === 'number' &&
        Number.isFinite(nextVersion) &&
        nextVersion > previousVersion
      );
    }
    if (typeof nextVersion === 'number' && Number.isFinite(nextVersion)) return true;

    const previousSequence = previous.sequenceNo;
    const nextSequence = score.sequenceNo;
    if (typeof previousSequence === 'number' && Number.isFinite(previousSequence)) {
      return (
        typeof nextSequence === 'number' &&
        Number.isFinite(nextSequence) &&
        nextSequence > previousSequence
      );
    }
    if (typeof nextSequence === 'number' && Number.isFinite(nextSequence)) return true;
    // Without a revision or sequence, a second snapshot cannot be proven newer.
    return false;
  }

  private connectLocalObsRelay(): void {
    if (this.destroyed || typeof WebSocket === 'undefined') return;
    try {
      const socket = new WebSocket('ws://127.0.0.1:8765/ws');
      this.localRelaySocket = socket;
      socket.onopen = () => {
        if (this.localRelaySocket === socket) this.localRelayReconnectDelay = 1000;
      };
      socket.onmessage = (event: MessageEvent) => {
        try {
          this.acceptLocalScoreMessage(JSON.parse(String(event.data)));
        } catch {
          // Ignore malformed local relay messages.
        }
      };
      socket.onclose = () => {
        if (this.localRelaySocket !== socket) return;
        this.localRelaySocket = undefined;
        this.scheduleLocalObsRelayReconnect();
      };
      socket.onerror = () => socket.close();
    } catch {
      this.scheduleLocalObsRelayReconnect();
    }
  }

  private scheduleLocalObsRelayReconnect(): void {
    if (this.destroyed || this.localRelayReconnectTimer) return;
    const delay = this.localRelayReconnectDelay;
    this.localRelayReconnectDelay = Math.min(this.localRelayReconnectDelay * 2, 15000);
    this.localRelayReconnectTimer = setTimeout(() => {
      this.localRelayReconnectTimer = undefined;
      this.connectLocalObsRelay();
    }, delay);
  }

  private scheduleBroadcastStateRetry(): void {
    if (this.destroyed || this.refreshRetryTimer) return;
    const delay = Math.min(1000 * 2 ** this.refreshRetryAttempt, 10000);
    this.refreshRetryAttempt = Math.min(this.refreshRetryAttempt + 1, 4);
    this.refreshRetryTimer = setTimeout(() => {
      this.refreshRetryTimer = undefined;
      this.refreshBroadcastState();
    }, delay);
  }

  private refreshBroadcastState() {
    if (this.destroyed) return;
    if (!navigator.onLine) {
      this.broadcastHealth = this.localScore$.value ? 'LOCAL' : 'OFFLINE';
      this.broadcastError = 'Internet connection unavailable. Waiting to reconnect…';
      return;
    }
    // Polling is background work: never flash the app-wide loading screen in OBS.
    // Also prevent slow requests from stacking up behind the 2-second poll timer.
    if (this.refreshInFlight) return;
    this.refreshInFlight = true;
    const backgroundOptions = { context: new HttpContext().set(SKIP_GLOBAL_LOADING, true) };

    const requestSubscription = this.http
      .get<BroadcastState>(
        API_ORIGIN + '/api/public/matches/' + this.matchId + '/broadcast-state',
        backgroundOptions,
      )
      .pipe(
        catchError(() =>
          this.http
            .get<{
              id: string;
              name: string;
              teamAId: string;
              teamBId: string;
              teamAName: string;
              teamBName: string;
              format: string;
              status: string;
            }>(API_ORIGIN + '/api/public/matches/' + this.matchId, backgroundOptions)
            .pipe(
              tap((match) => {
                this.match = {
                  id: match.id,
                  name: match.name,
                  teamAId: match.teamAId,
                  teamBId: match.teamBId,
                  teamAName: match.teamAName,
                  teamBName: match.teamBName,
                  format: match.format,
                  status: match.status,
                };
              }),
              switchMap(() =>
                this.http.get<{
                  inningsId: string;
                  inningsNumber: number;
                  status: string;
                }>(
                  API_ORIGIN + '/api/public/matches/' + this.matchId + '/current-innings',
                  backgroundOptions,
                ),
              ),
              switchMap((current) =>
                this.http
                  .get<LiveScore>(
                    API_ORIGIN + '/api/public/innings/' + encodeURIComponent(current.inningsId),
                    backgroundOptions,
                  )
                  .pipe(
                    map((score) => ({
                      match: this.match!,
                      innings: [{ score }],
                    })),
                  ),
              ),
            ),
        ),
      )
      .pipe(
        finalize(() => {
          this.refreshInFlight = false;
          this.refreshSubscription = undefined;
        }),
      )
      .subscribe({
        next: (state) => {
          if (this.destroyed) return;
          if (!navigator.onLine) {
            this.broadcastHealth = this.localScore$.value ? 'LOCAL' : 'OFFLINE';
            this.broadcastError = 'Internet connection unavailable. Waiting to reconnect…';
            return;
          }
          const stateInnings = state.innings || [];
          const stateCurrentInningsId =
            state.match.currentInningsId ||
            stateInnings.find((item) => item.score.status === 'LIVE')?.score.inningsId ||
            stateInnings.at(-1)?.score.inningsId ||
            null;
          const stateCurrentInnings = stateInnings.find(
            (item) => item.score.inningsId === stateCurrentInningsId,
          );
          const localScore = this.localScore$.value;

          // A locally received later innings is ahead of a lagging REST poll.
          // Keep the current local projection until the API catches up.
          if (
            localScore &&
            this.localScoreStreamInningsId === localScore.inningsId &&
            stateCurrentInnings &&
            Number(localScore.inningsNumber) > Number(stateCurrentInnings.score.inningsNumber)
          ) {
            this.broadcastHealth = 'LOCAL';
            return;
          }

          this.refreshRetryAttempt = 0;
          if (this.refreshRetryTimer) clearTimeout(this.refreshRetryTimer);
          this.refreshRetryTimer = undefined;
          this.broadcastError = null;
          this.broadcastHealth = 'LIVE';
          this.match = state.match;
          this.innings = stateInnings;
          const matchCompleted = (state.match.status || '').toUpperCase() === 'COMPLETED';
          if (this.mode === 'auto' && matchCompleted && !this.matchResultSponsorRequested) {
            this.matchResultSponsorRequested = true;
            this.autoEvent = {
              kind: 'RESULT',
              title: 'MATCH RESULT',
              detail: state.match.resultText || state.match.name || 'MATCH COMPLETED',
              mark: '✓',
              version: Date.now(),
            };
            if (this.autoTimer) clearTimeout(this.autoTimer);
            this.loadSponsorForEvent('RESULT');
            this.autoTimer = setTimeout(() => {
              this.autoEvent = null;
              this.activeSponsor = null;
            }, this.eventDuration('RESULT'));
          }
          if (this.mode === 'auto' && !matchCompleted && !this.matchStartSponsorRequested) {
            this.matchStartSponsorRequested = true;
            this.autoEvent = {
              kind: 'MATCH_START',
              title: 'MATCH START',
              detail: state.match.name || 'LIVE MATCH',
              mark: 'LIVE',
              version: Date.now(),
            };
            if (this.autoTimer) clearTimeout(this.autoTimer);
            this.autoTimer = setTimeout(
              () => (this.autoEvent = null),
              this.eventDuration('MATCH_START'),
            );
            this.loadSponsorForEvent('MATCH_START');
          }
          const current =
            state.match.currentInningsId ||
            state.innings.find((item) => item.score.status === 'LIVE')?.score.inningsId ||
            state.innings.at(-1)?.score.inningsId ||
            null;
          if (!current) {
            this.broadcastError = 'No innings is available for this match yet.';
            return;
          }
          if (current !== this.currentInningsId) {
            this.previousScore = null;
            this.previousInningsId = this.currentInningsId;
            this.currentInningsId = current;
            this.localScoreStreamInningsId = current;
            const currentInningsNumber = Number(
              stateInnings.find((item) => item.score.inningsId === current)?.score.inningsNumber,
            );
            if (Number.isFinite(currentInningsNumber)) {
              this.localScoreStreamInningsNumber = currentInningsNumber;
            }
            this.resetFeedArbitration();
            this.score$ = this.createArbitratedScoreStream(current);
          }
        },
        error: (error) => {
          if (this.destroyed) return;
          if (!navigator.onLine) {
            this.broadcastHealth = this.localScore$.value ? 'LOCAL' : 'OFFLINE';
            this.broadcastError = 'Internet connection unavailable. Waiting to reconnect…';
            return;
          }
          this.broadcastHealth = this.match ? 'STALE' : 'ERROR';
          this.broadcastError =
            error?.status === 404
              ? 'Broadcast state is not available on the running backend. Restart the backend on the latest main branch.'
              : 'Unable to load this match broadcast state.';
          if (error?.status !== 404) this.scheduleBroadcastStateRetry();
        },
      });
    this.refreshSubscription = requestSubscription;
  }

  private resetFeedArbitration(): void {
    this.lastArbitratedScore = null;
    this.lastArbitratedSource = null;
  }

  private canAcceptFeedSnapshot(score: LiveScore, source: 'SERVER' | 'LOCAL'): boolean {
    const previous = this.lastArbitratedScore;
    if (!previous || previous.inningsId !== score.inningsId) return true;

    const previousVersion =
      typeof previous.eventVersion === 'number' && Number.isFinite(previous.eventVersion)
        ? previous.eventVersion
        : undefined;
    const nextVersion =
      typeof score.eventVersion === 'number' && Number.isFinite(score.eventVersion)
        ? score.eventVersion
        : undefined;

    if (previousVersion !== undefined && nextVersion !== undefined) {
      if (nextVersion < previousVersion) return false;
      if (nextVersion > previousVersion) return true;
      return source === 'SERVER' && this.lastArbitratedSource === 'LOCAL';
    }
    if (previousVersion !== undefined && nextVersion === undefined) return false;
    if (nextVersion !== undefined) return true;

    const previousSequence =
      typeof previous.sequenceNo === 'number' && Number.isFinite(previous.sequenceNo)
        ? previous.sequenceNo
        : undefined;
    const nextSequence =
      typeof score.sequenceNo === 'number' && Number.isFinite(score.sequenceNo)
        ? score.sequenceNo
        : undefined;
    if (previousSequence !== undefined && nextSequence !== undefined) {
      if (nextSequence < previousSequence) return false;
      if (nextSequence > previousSequence) return true;
      return source === 'SERVER' && this.lastArbitratedSource === 'LOCAL';
    }
    if (previousSequence !== undefined && nextSequence === undefined) return false;
    if (nextSequence !== undefined) return true;

    if (source === 'SERVER' && this.lastArbitratedSource === 'LOCAL') return true;
    if (source === 'LOCAL' && this.lastArbitratedSource === 'SERVER') return false;
    return JSON.stringify(previous) !== JSON.stringify(score);
  }

  private acceptFeedSnapshot(score: LiveScore, source: 'SERVER' | 'LOCAL'): boolean {
    if (!this.canAcceptFeedSnapshot(score, source)) return false;
    this.lastArbitratedScore = score;
    this.lastArbitratedSource = source;
    return true;
  }

  private createArbitratedScoreStream(inningsId: string) {
    return merge(
      this.liveScore.watch(inningsId).pipe(map((score) => ({ score, source: 'SERVER' as const }))),
      this.localScore$.pipe(
        filter((score): score is LiveScore => !!score && score.inningsId === inningsId),
        map((score) => ({ score, source: 'LOCAL' as const })),
      ),
    ).pipe(
      filter(({ score, source }) => this.acceptFeedSnapshot(score, source)),
      tap(({ score }) => this.onScore(score)),
      map(({ score }) => score),
      catchError(() => {
        this.broadcastError = 'Unable to connect to the live score feed. Reconnecting…';
        this.currentInningsId = null;
        return of(null);
      }),
    );
  }

  get broadcastHealthLabel(): string {
    if (this.broadcastHealth === 'LOCAL') return 'LOCAL FEED';
    if (this.broadcastHealth === 'STALE') return 'STALE DATA';
    if (this.broadcastHealth === 'ERROR') return 'FEED ERROR';
    if (this.broadcastHealth === 'CONNECTING') return 'CONNECTING';
    if (this.broadcastHealth === 'OFFLINE') return 'OFFLINE';
    return 'LIVE DATA';
  }

  /**
   * Keep the rendered score and automatic-event baseline on the same
   * monotonically advancing snapshot. REST, WebSocket and local relay can race.
   */
  private isFreshScore(score: LiveScore): boolean {
    const previous = this.previousScore;
    if (!previous || previous.inningsId !== score.inningsId) return true;

    const previousVersion =
      typeof previous.eventVersion === 'number' && Number.isFinite(previous.eventVersion)
        ? previous.eventVersion
        : undefined;
    const nextVersion =
      typeof score.eventVersion === 'number' && Number.isFinite(score.eventVersion)
        ? score.eventVersion
        : undefined;

    if (previousVersion !== undefined) {
      return nextVersion !== undefined && nextVersion > previousVersion;
    }
    if (nextVersion !== undefined) return true;

    const previousSequence =
      typeof previous.sequenceNo === 'number' && Number.isFinite(previous.sequenceNo)
        ? previous.sequenceNo
        : undefined;
    const nextSequence =
      typeof score.sequenceNo === 'number' && Number.isFinite(score.sequenceNo)
        ? score.sequenceNo
        : undefined;
    if (previousSequence !== undefined) {
      return nextSequence !== undefined && nextSequence > previousSequence;
    }
    if (nextSequence !== undefined) return true;

    return true;
  }

  onScore(score: LiveScore) {
    const previous = this.previousScore;
    if (
      previous?.inningsId === score.inningsId &&
      typeof previous.eventVersion === 'number' &&
      typeof score.eventVersion === 'number'
    ) {
      if (score.eventVersion < previous.eventVersion) return;
      if (score.eventVersion === previous.eventVersion) {
        this.previousScore = score;
        return;
      }
    }
    if (this.mode !== 'auto') {
      this.previousScore = score;
      return;
    }
    const events = this.detectEvents(score, this.previousScore);
    this.previousScore = score;
    if (!events.length) return;
    this.enqueueAutoEvents(events);
  }

  private enqueueAutoEvents(events: AutoEvent[]): void {
    for (const event of events) {
      const key = event.eventKey || this.currentInningsId + ':' + event.kind + ':' + event.version;
      if (this.seenAutoEventKeys.has(key)) continue;
      this.seenAutoEventKeys.add(key);
      this.pendingAutoEvents.push({ ...event, eventKey: key });
    }
    // Bound memory for long-running broadcasts without weakening reconnect protection.
    while (this.seenAutoEventKeys.size > 1000) {
      const oldest = this.seenAutoEventKeys.values().next().value;
      if (oldest === undefined) break;
      this.seenAutoEventKeys.delete(oldest);
    }
    if (this.pendingAutoEvents.length > 12) {
      this.pendingAutoEvents.splice(0, this.pendingAutoEvents.length - 12);
    }
    this.showNextAutoEvent();
  }

  private showNextAutoEvent(): void {
    if (this.destroyed || this.autoEventActive || !this.pendingAutoEvents.length) return;
    const event = this.pendingAutoEvents.shift()!;
    this.autoEventActive = true;
    queueMicrotask(() => {
      if (this.destroyed) return;
      this.autoEvent = event;
      this.activeSponsor = null;
      this.loadSponsorForEvent(event.kind);
      if (this.autoTimer) clearTimeout(this.autoTimer);
      this.autoTimer = setTimeout(() => this.finishAutoEvent(), this.eventDuration(event.kind));
    });
  }

  private finishAutoEvent(): void {
    if (this.autoTimer) clearTimeout(this.autoTimer);
    this.autoTimer = undefined;
    this.autoEvent = null;
    this.activeSponsor = null;
    this.autoEventActive = false;
    this.showNextAutoEvent();
  }

  private detectEvents(score: LiveScore, previous: LiveScore | null): AutoEvent[] {
    if (!previous || previous.inningsId !== score.inningsId) {
      const firstEvent = this.detectEvent(score, previous);
      return firstEvent ? [firstEvent] : [];
    }
    const previousDeliveryId = previous.recentBalls?.at(-1)?.deliveryId;
    const currentBalls = score.recentBalls || [];
    const previousIndex = previousDeliveryId
      ? currentBalls.findIndex((ball) => ball.deliveryId === previousDeliveryId)
      : -1;
    const unseenBalls = previousIndex >= 0 ? currentBalls.slice(previousIndex + 1) : [];
    if (unseenBalls.length > 1) {
      return unseenBalls.flatMap((ball) => this.eventsForDelivery(ball, score));
    }
    const event = this.detectEvent(score, previous);
    return event ? [event] : [];
  }

  private eventsForDelivery(ball: LiveRecentBall, score: LiveScore): AutoEvent[] {
    const version = score.eventVersion ?? score.sequenceNo ?? Date.now();
    const deliveryKey =
      ball.deliveryId || score.inningsId + ':' + ball.overNumber + ':' + ball.ballNumber;
    const events: AutoEvent[] = [];
    if (ball.wicketType) {
      events.push({
        kind: 'WICKET',
        title: 'WICKET',
        detail: ball.wicketType.replaceAll('_', ' '),
        mark: 'W',
        version,
        eventKey: score.inningsId + ':' + deliveryKey + ':WICKET',
      });
    } else if (ball.totalRuns === 6 && ball.legalDelivery) {
      events.push({
        kind: 'SIX',
        title: 'SIX',
        detail: 'MAXIMUM',
        mark: '6',
        version,
        eventKey: score.inningsId + ':' + deliveryKey + ':SIX',
      });
    } else if (ball.totalRuns === 4 && ball.legalDelivery) {
      events.push({
        kind: 'FOUR',
        title: 'FOUR',
        detail: 'BOUNDARY',
        mark: '4',
        version,
        eventKey: score.inningsId + ':' + deliveryKey + ':FOUR',
      });
    }
    if (ball.legalDelivery && ball.ballNumber === 6) {
      events.push({
        kind: 'OVER_COMPLETE',
        title: 'OVER COMPLETE',
        detail: ball.overNumber + '.0 OVERS',
        mark: 'OV',
        version,
        eventKey: score.inningsId + ':' + deliveryKey + ':OVER_COMPLETE',
      });
    }
    return events;
  }

  private loadSponsorForEvent(kind: EventKind) {
    const eventType = kind === 'RESULT' ? 'MATCH_RESULT' : kind;
    const supportedEvents = new Set([
      'MATCH_START',
      'OVER_COMPLETE',
      'FOUR',
      'SIX',
      'WICKET',
      'MATCH_RESULT',
      'PLAYER_OF_THE_MATCH',
    ]);
    if (!supportedEvents.has(eventType)) return;

    const requestSequence = ++this.sponsorRequestSequence;
    const options = { context: new HttpContext().set(SKIP_GLOBAL_LOADING, true) };
    this.http
      .get<PublicSponsor[]>(API_ORIGIN + '/api/public/matches/' + this.matchId + '/sponsors', {
        ...options,
        params: { eventType },
      })
      .pipe(catchError(() => of([])))
      .subscribe((items) => {
        const eventStillActive =
          this.autoEvent?.kind === kind || (this.mode === 'event' && this.eventKind === kind);
        if (
          this.destroyed ||
          requestSequence !== this.sponsorRequestSequence ||
          !eventStillActive
        ) {
          return;
        }
        if (!items.length) {
          this.activeSponsor = null;
          return;
        }

        const sponsor = items[0];
        this.activeSponsor = sponsor;
        const sessionKey =
          globalThis.crypto?.randomUUID?.() ||
          'sponsor-' + Date.now() + '-' + Math.random().toString(36).slice(2);
        this.http
          .post(
            API_ORIGIN +
              '/api/public/matches/' +
              this.matchId +
              '/sponsors/' +
              sponsor.id +
              '/impressions',
            { eventType, sessionKey },
            { context: new HttpContext().set(SKIP_GLOBAL_LOADING, true) },
          )
          .pipe(catchError(() => of(null)))
          .subscribe();
        if (this.autoTimer) clearTimeout(this.autoTimer);
        this.autoTimer = setTimeout(() => {
          if (requestSequence !== this.sponsorRequestSequence) return;
          this.finishAutoEvent();
        }, this.sponsorDuration * 1000);
      });
  }

  private eventDuration(kind: EventKind) {
    if (kind === 'NEW_BATTER' || kind === 'INNINGS_BREAK' || kind === 'RESULT') return 5200;
    if (kind === 'OVER_COMPLETE' && this.showOverSponsor) return this.sponsorDuration * 1000;
    if (kind === 'WICKET' || kind === 'SIX') return 3600;
    return 3000;
  }

  private detectEvent(score: LiveScore, previous: LiveScore | null): AutoEvent | null {
    const ball = score.recentBalls?.at(-1);
    const stateChanged = this.isNewState(score, previous);
    const inningsChanged = this.previousInningsId && this.previousInningsId !== score.inningsId;
    if (inningsChanged)
      return this.makeEvent(
        'INNINGS_BREAK',
        'INNINGS BREAK',
        this.inningsLabel(score) + ' · ' + score.runs + '/' + score.wickets,
        'II',
        score,
      );
    if (!previous || !stateChanged) return null;
    if (score.status === 'COMPLETED' && previous.status !== 'COMPLETED')
      return this.makeEvent(
        'INNINGS_BREAK',
        'INNINGS COMPLETE',
        score.runs + '/' + score.wickets + ' · ' + this.overs(score.legalBalls) + ' OVERS',
        'II',
        score,
      );
    // A dismissal must still be celebrated if a score snapshot contains the
    // updated wicket count before its recent-ball list is reconciled.
    if (ball?.wicketType || score.wickets > previous.wickets) {
      const newlyDismissed = score.batters?.find(
        (batter) =>
          batter.out && !previous.batters?.find((prior) => prior.playerId === batter.playerId)?.out,
      );
      const wicketType = ball?.wicketType || newlyDismissed?.dismissalType || 'WICKET';
      return this.makeEvent(
        'WICKET',
        'WICKET',
        wicketType.replaceAll('_', ' '),
        'W',
        score,
        ball?.deliveryId
          ? score.inningsId + ':' + ball.deliveryId + ':WICKET'
          : undefined,
      );
    }
    const newBatter = this.newBatterName(score, previous);
    if (newBatter) return this.makeEvent('NEW_BATTER', 'NEW BATTER', newBatter, 'IN', score);
    const batterMilestone = this.batterMilestone(score, previous);
    if (batterMilestone) {
      const event = this.makeEvent(
        'MILESTONE',
        batterMilestone.level === 100 ? 'CENTURY' : 'HALF-CENTURY',
        batterMilestone.name +
          ' · ' +
          batterMilestone.level +
          ' OFF ' +
          batterMilestone.balls +
          ' BALLS',
        String(batterMilestone.level),
        score,
      );
      event.milestoneLevel = batterMilestone.level;
      return event;
    }
    if (ball?.totalRuns === 6 && ball.legalDelivery)
      return this.makeEvent(
        'SIX',
        'SIX',
        'MAXIMUM',
        '6',
        score,
        ball.deliveryId
          ? score.inningsId + ':' + ball.deliveryId + ':SIX'
          : undefined,
      );
    if (ball?.totalRuns === 4 && ball.legalDelivery)
      return this.makeEvent(
        'FOUR',
        'FOUR',
        'BOUNDARY',
        '4',
        score,
        ball.deliveryId
          ? score.inningsId + ':' + ball.deliveryId + ':FOUR'
          : undefined,
      );
    if (this.isMilestone(score, previous))
      return this.makeEvent('MILESTONE', 'MILESTONE', score.runs + ' RUNS', '★', score);
    if (ball?.legalDelivery && score.legalBalls > 0 && score.legalBalls % 6 === 0)
      return this.makeEvent(
        'OVER_COMPLETE',
        'OVER COMPLETE',
        this.overs(score.legalBalls) + ' OVERS · ' + this.currentOverRuns(score) + ' RUNS',
        'OV',
        score,
        ball.deliveryId
          ? score.inningsId + ':' + ball.deliveryId + ':OVER_COMPLETE'
          : undefined,
      );
    return null;
  }

  private newBatterName(score: LiveScore, previous: LiveScore) {
    const ids = new Set([previous.strikerId, previous.nonStrikerId].filter(Boolean));
    const candidateIds = [score.strikerId, score.nonStrikerId].filter(Boolean) as string[];
    const newId = candidateIds.find((id) => !ids.has(id));
    if (!newId) return null;
    return (
      score.strikerName ||
      score.nonStrikerName ||
      score.batters?.find((b) => b.playerId === newId)?.playerName ||
      'NEW BATTER'
    );
  }

  private isNewState(score: LiveScore, previous: LiveScore | null) {
    if (!previous) return false;
    if (typeof score.eventVersion === 'number' && typeof previous.eventVersion === 'number')
      return score.eventVersion > previous.eventVersion;
    return (
      score.runs !== previous.runs ||
      score.wickets !== previous.wickets ||
      score.legalBalls !== previous.legalBalls ||
      score.inningsId !== previous.inningsId
    );
  }

  private batterMilestone(score: LiveScore, previous: LiveScore) {
    const activeIds = [score.strikerId, score.nonStrikerId].filter(Boolean) as string[];
    for (const playerId of activeIds) {
      const current = score.batters?.find((item) => item.playerId === playerId);
      const prior = previous.batters?.find((item) => item.playerId === playerId);
      if (!current || !prior) continue;
      let level: 50 | 100 | null = null;
      if (current.runs >= 100 && prior.runs < 100) level = 100;
      else if (current.runs >= 50 && prior.runs < 50) level = 50;
      if (level) return { level, name: current.playerName, balls: current.ballsFaced };
    }
    return null;
  }

  private isMilestone(score: LiveScore, previous: LiveScore) {
    return [25, 50, 75, 100, 125, 150, 175, 200, 250, 300, 400, 500].some(
      (value) => previous.runs < value && score.runs >= value,
    );
  }

  private makeEvent(
    kind: EventKind,
    title: string,
    detail: string,
    mark: string,
    score: LiveScore,
    eventKey?: string,
  ): AutoEvent {
    const version = score.eventVersion ?? score.sequenceNo ?? Date.now();
    return {
      kind,
      title,
      detail,
      mark,
      version,
      eventKey: eventKey || score.inningsId + ':' + kind + ':' + version,
    };
  }

  private batter(score: LiveScore, playerId: string | null | undefined): LiveBatter | undefined {
    return score.batters?.find((batter) => batter.playerId === playerId);
  }
  batterName(score: LiveScore) {
    return score.strikerName || this.batter(score, score.strikerId)?.playerName || 'CURRENT BATTER';
  }
  batterRuns(score: LiveScore) {
    return this.batter(score, score.strikerId)?.runs ?? 0;
  }
  batterBalls(score: LiveScore) {
    return this.batter(score, score.strikerId)?.ballsFaced ?? 0;
  }
  batterFours(score: LiveScore) {
    return this.batter(score, score.strikerId)?.fours ?? 0;
  }
  batterSixes(score: LiveScore) {
    return this.batter(score, score.strikerId)?.sixes ?? 0;
  }
  batterStrikeRate(score: LiveScore, playerId: string | null | undefined) {
    const batter = this.batter(score, playerId);
    if (typeof batter?.strikeRate === 'number') return batter.strikeRate.toFixed(1);
    if (!batter?.ballsFaced) return '0.0';
    return ((batter.runs / batter.ballsFaced) * 100).toFixed(1);
  }
  nonStrikerName(score: LiveScore) {
    return (
      score.nonStrikerName || this.batter(score, score.nonStrikerId)?.playerName || 'NON-STRIKER'
    );
  }
  nonStrikerRuns(score: LiveScore) {
    return this.batter(score, score.nonStrikerId)?.runs ?? 0;
  }
  nonStrikerBalls(score: LiveScore) {
    return this.batter(score, score.nonStrikerId)?.ballsFaced ?? 0;
  }
  bowler(score: LiveScore) {
    return score.bowlers?.find((item) => item.playerId === score.currentBowlerId);
  }
  bowlerName(score: LiveScore) {
    return score.currentBowlerName || this.bowler(score)?.playerName || 'CURRENT BOWLER';
  }
  bowlerWickets(score: LiveScore) {
    return this.bowler(score)?.wickets ?? 0;
  }
  bowlerRuns(score: LiveScore) {
    return this.bowler(score)?.runsConceded ?? 0;
  }
  bowlerWides(score: LiveScore) {
    return this.bowler(score)?.wides ?? 0;
  }
  bowlerNoBalls(score: LiveScore) {
    return this.bowler(score)?.noBalls ?? 0;
  }
  bowlerEconomy(score: LiveScore) {
    const bowler = this.bowler(score);
    if (typeof bowler?.economy === 'number') return bowler.economy.toFixed(2);
    const balls = bowler?.legalBalls ?? 0;
    return balls ? ((bowler?.runsConceded ?? 0) / (balls / 6)).toFixed(2) : '0.00';
  }
  bowlerOvers(score: LiveScore) {
    return this.overs(this.bowler(score)?.legalBalls ?? 0);
  }
  partnershipName(score: LiveScore, playerId: string | undefined | null, fallback: string) {
    if (!playerId) return fallback;
    if (playerId === score.strikerId && score.strikerName) return score.strikerName;
    if (playerId === score.nonStrikerId && score.nonStrikerName) return score.nonStrikerName;
    return score.batters?.find((batter) => batter.playerId === playerId)?.playerName || fallback;
  }

  inningsState(score: LiveScore) {
    return this.innings.find((item) => item.score.inningsId === score.inningsId);
  }
  battingTeamId(score: LiveScore) {
    return this.inningsState(score)?.battingTeamId;
  }
  bowlingTeamId(score: LiveScore) {
    return this.inningsState(score)?.bowlingTeamId;
  }

  battingTeam(score: LiveScore) {
    const id = this.battingTeamId(score);
    const match = this.match;
    if (!match) return 'TEAM';
    if (id === match.teamAId) return match.teamAName || 'TEAM A';
    if (id === match.teamBId) return match.teamBName || 'TEAM B';
    return score.inningsNumber % 2 === 0
      ? match.teamBName || 'TEAM B'
      : match.teamAName || 'TEAM A';
  }

  bowlingTeam(score: LiveScore) {
    const id = this.bowlingTeamId(score);
    const match = this.match;
    if (!match) return 'TEAM';
    if (id === match.teamAId) return match.teamAName || 'TEAM A';
    if (id === match.teamBId) return match.teamBName || 'TEAM B';
    return score.inningsNumber % 2 === 0
      ? match.teamAName || 'TEAM A'
      : match.teamBName || 'TEAM B';
  }

  inningsLabel(score: LiveScore) {
    return this.ordinal(score.inningsNumber) + ' INNINGS';
  }
  ordinal(value: number) {
    if (value % 100 >= 11 && value % 100 <= 13) return value + 'TH';
    return value % 10 === 1
      ? value + 'ST'
      : value % 10 === 2
        ? value + 'ND'
        : value % 10 === 3
          ? value + 'RD'
          : value + 'TH';
  }
  isMultiInnings() {
    return (this.match?.format || '').toUpperCase() === 'TEST' || this.innings.length > 2;
  }
  formatLabel() {
    const format = (this.match?.format || 'CRICKET').toUpperCase();
    return format === 'CUSTOM' ? 'CUSTOM · ' + (this.match?.totalOvers ?? 'OPEN') + ' OV' : format;
  }
  overs(balls: number) {
    return Math.floor(balls / 6) + '.' + (balls % 6);
  }
  currentOver(score: LiveScore) {
    if (typeof score.currentOver === 'number' && score.currentOver > 0) return score.currentOver;
    const legalBalls = score.legalBalls ?? 0;
    return legalBalls === 0 ? 1 : Math.floor((legalBalls - 1) / 6) + 1;
  }
  currentOverBalls(score: LiveScore) {
    return (score.recentBalls || [])
      .filter((ball) => ball.overNumber === this.currentOver(score))
      .slice(-6);
  }
  currentOverRuns(score: LiveScore) {
    return this.currentOverBalls(score).reduce((sum, ball) => sum + ball.totalRuns, 0);
  }
  runRate(score: LiveScore) {
    return score.legalBalls ? ((score.runs / score.legalBalls) * 6).toFixed(2) : '0.00';
  }
  requiredRunRate(score: LiveScore) {
    const target = score.targetRuns,
      totalOvers = score.totalOvers;
    if (!target || !totalOvers || target <= score.runs || score.legalBalls >= totalOvers * 6)
      return '—';
    return ((target - score.runs) / ((totalOvers * 6 - score.legalBalls) / 6)).toFixed(2);
  }
  remainingRuns(score: LiveScore) {
    return !score.targetRuns || score.targetRuns <= score.runs
      ? '0'
      : String(score.targetRuns - score.runs);
  }
  remainingBalls(score: LiveScore) {
    return !score.totalOvers ? '—' : String(Math.max(0, score.totalOvers * 6 - score.legalBalls));
  }
  targetLabel(score: LiveScore) {
    return score.targetRuns ? String(score.targetRuns) : '—';
  }

  cumulativeTeamRuns(teamId: string | undefined) {
    if (!teamId) return 0;
    return this.innings
      .filter((item) => item.battingTeamId === teamId)
      .reduce((sum, item) => sum + item.score.runs, 0);
  }
  leadTrail(score: LiveScore) {
    if (!this.isMultiInnings()) return null;
    const battingId = this.battingTeamId(score),
      bowlingId = this.bowlingTeamId(score);
    if (!battingId || !bowlingId) return null;
    const diff = this.cumulativeTeamRuns(battingId) - this.cumulativeTeamRuns(bowlingId);
    if (diff === 0) return { label: 'LEVEL', value: 0 };
    return diff > 0
      ? { label: 'LEAD BY', value: diff }
      : { label: 'TRAIL BY', value: Math.abs(diff) };
  }
  chaseActive(score: LiveScore) {
    return Boolean(score.targetRuns && score.targetRuns > score.runs);
  }
  contextPrimary(score: LiveScore) {
    const lead = this.leadTrail(score);
    if (lead) return lead.value === 0 ? 'LEVEL' : lead.label + ' ' + lead.value;
    if (this.chaseActive(score)) return 'NEED ' + this.remainingRuns(score);
    if (score.targetRuns && score.targetRuns <= score.runs) return 'TARGET REACHED';
    return 'CRR ' + this.runRate(score);
  }
  contextSecondary(score: LiveScore) {
    const lead = this.leadTrail(score);
    if (lead) return this.inningsLabel(score) + ' · ' + this.formatLabel();
    if (this.chaseActive(score)) return 'OFF ' + this.remainingBalls(score) + ' BALLS';
    if (score.targetRuns && score.targetRuns <= score.runs) return 'CHASE COMPLETE';
    return 'LIVE INNINGS';
  }
  contextRate(score: LiveScore) {
    if (this.chaseActive(score)) return this.requiredRunRate(score);
    const lead = this.leadTrail(score);
    return lead ? String(lead.value) : String(score.partnership?.runs ?? 0);
  }
  contextRateLabel(score: LiveScore) {
    if (this.chaseActive(score)) return 'RRR';
    const lead = this.leadTrail(score);
    return lead ? lead.label : 'PARTNERSHIP';
  }

  get isEvent() {
    return this.mode === 'event';
  }
  get isAuto() {
    return this.mode === 'auto';
  }
  get isStrip() {
    return this.mode === 'strip';
  }
  get isBatter() {
    return this.mode === 'batter';
  }
  get isBowler() {
    return this.mode === 'bowler';
  }
  get isPartnership() {
    return this.mode === 'partnership';
  }
  get isFallOfWickets() {
    return this.mode === 'fall-of-wickets';
  }
  get isInningsBreak() {
    return this.mode === 'innings-break';
  }
  get isMatchResult() {
    return this.mode === 'match-result';
  }
  get isSponsor() {
    return this.mode === 'sponsor';
  }
  get isOverSponsorEvent() {
    return (
      this.mode === 'auto' &&
      ((this.showOverSponsor && this.autoEvent?.kind === 'OVER_COMPLETE') || !!this.activeSponsor)
    );
  }
  resultOutcome() {
    const type = (this.match?.resultType || '').toUpperCase();
    if (type === 'TIE') return 'MATCH TIED';
    if (type === 'DRAW') return 'MATCH DRAWN';
    if (type === 'NO_RESULT' || type === 'NO-RESULT') return 'NO RESULT';
    if (this.match?.winningTeamId) return 'CHAMPIONS';
    return 'MATCH RESULT';
  }
  resultWinner() {
    if (!this.match?.winningTeamId) return '';
    if (this.match.winningTeamId === this.match.teamAId) return this.match.teamAName || 'TEAM A';
    if (this.match.winningTeamId === this.match.teamBId) return this.match.teamBName || 'TEAM B';
    return '';
  }
  resultOvers(score: LiveScore) {
    return (
      this.overs(score.legalBalls) + (score.totalOvers ? ' / ' + score.totalOvers : '') + ' OV'
    );
  }
  resultInnings() {
    return [...this.innings].sort((a, b) => a.score.inningsNumber - b.score.inningsNumber);
  }
  resultDescription() {
    return (
      this.match?.resultText ||
      (this.match?.status === 'COMPLETED' ? this.resultOutcome() : 'Awaiting official result')
    );
  }
  inningsBreakTarget(score: LiveScore) {
    return score.runs + 1;
  }
  inningsBreakOvers(score: LiveScore) {
    const totalOvers = score.totalOvers ?? this.match?.totalOvers;
    return totalOvers
      ? this.overs(score.legalBalls) + ' / ' + totalOvers
      : this.overs(score.legalBalls);
  }
  fallOfWicketName(score: LiveScore, playerId: string) {
    return score.batters?.find((batter) => batter.playerId === playerId)?.playerName || 'BATTER';
  }
  fallOfWicketOver(overNumber: number, ballNumber: number) {
    return overNumber + '.' + ballNumber;
  }

  eventLabel(score: LiveScore) {
    if (this.eventKind === 'RESULT')
      return score.status === 'COMPLETED' ? 'MATCH COMPLETE' : 'MATCH RESULT';
    if (this.eventKind === 'MILESTONE') return 'MILESTONE';
    if (this.eventKind === 'OVER_COMPLETE') return 'OVER COMPLETE';
    if (this.eventKind === 'INNINGS_BREAK') return 'INNINGS BREAK';
    if (this.eventKind === 'NEW_BATTER') return 'NEW BATTER';
    return this.eventKind;
  }
  eventDetail(score: LiveScore) {
    if (this.eventKind === 'FOUR') return 'BOUNDARY';
    if (this.eventKind === 'SIX') return 'MAXIMUM';
    if (this.eventKind === 'WICKET') return 'WICKET FALLEN';
    if (this.eventKind === 'OVER_COMPLETE') return this.overs(score.legalBalls) + ' OVERS';
    if (this.eventKind === 'INNINGS_BREAK')
      return score.runs + '/' + score.wickets + ' · ' + this.inningsLabel(score);
    if (this.eventKind === 'RESULT')
      return this.match?.resultText || score.runs + '/' + score.wickets;
    return score.runs + '/' + score.wickets + ' · LIVE';
  }
  token(ball: LiveRecentBall) {
    if (ball.wicketType) return 'W';
    if (ball.extraType === 'WIDE') return 'Wd';
    if (ball.extraType === 'NO_BALL') return 'Nb';
    if (ball.extraType === 'BYE') return 'B' + ball.totalRuns;
    if (ball.extraType === 'LEG_BYE') return 'Lb' + ball.totalRuns;
    return ball.totalRuns;
  }
}
