import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Client, IMessage, StompSubscription } from '@stomp/stompjs';
import { BehaviorSubject, Observable, Subscription, firstValueFrom } from 'rxjs';
import { API_BASE_URL, API_ORIGIN, WS_ORIGIN } from '../config/api.config';
import { SKIP_GLOBAL_LOADING } from '../interceptors/loading.interceptor';

export interface LiveBatter {
  playerId: string;
  playerName?: string | null;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  strikeRate?: number | null;
  out: boolean;
  dismissalType?: string | null;
}
export interface LiveBowler {
  playerId: string;
  playerName?: string | null;
  legalBalls: number;
  runsConceded: number;
  wickets: number;
  wides: number;
  noBalls: number;
  economy?: number | null;
}
export interface LiveRecentBall {
  deliveryId: string;
  overNumber: number;
  ballNumber: number;
  strikerId: string;
  strikerName?: string | null;
  nonStrikerId: string;
  nonStrikerName?: string | null;
  bowlerId: string;
  bowlerName?: string | null;
  batRuns: number;
  extraRuns: number;
  extraType?: string | null;
  wicketType?: string | null;
  legalDelivery: boolean;
  totalRuns: number;
}
export interface LivePartnership {
  batterOneId: string;
  batterTwoId: string;
  runs: number;
  balls: number;
}
export interface LiveFallOfWicket {
  wicketNumber: number;
  playerId: string;
  runs: number;
  overNumber: number;
  ballNumber: number;
}
export interface LiveOver {
  overNumber: number;
  bowlerId: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
  completed: boolean;
}

export interface LiveScore {
  inningsId: string;
  matchId: string;
  inningsNumber: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  totalOvers?: number | null;
  status?: string;
  targetRuns?: number | null;
  currentOver?: number;
  currentBall?: number;
  strikerId?: string | null;
  strikerName?: string | null;
  nonStrikerId?: string | null;
  nonStrikerName?: string | null;
  currentBowlerId?: string | null;
  currentBowlerName?: string | null;
  overBalls?: string[];
  eventVersion?: number;
  eventType?: string;
  eventId?: string;
  sequenceNo?: number;
  batters?: LiveBatter[];
  bowlers?: LiveBowler[];
  overs?: LiveOver[];
  recentBalls?: LiveRecentBall[];
  partnership?: LivePartnership | null;
  fallOfWickets?: LiveFallOfWicket[];
}

/** Stable id for one scoring intent. Reuse this id if the same request is retried. */
export function createScoringCommandId(): string {
  return crypto.randomUUID();
}

export function withCommandId(commandId: string): { 'X-Command-Id': string } {
  return { 'X-Command-Id': commandId };
}

/** Headers required for every delivery write, including offline replay. */
export function scoringDeliveryHeaders(
  commandId: string,
  scorerLeaseToken: string,
): Record<string, string> {
  return {
    'X-Command-Id': commandId,
    'X-Scorer-Lease': scorerLeaseToken,
  };
}

/** Prevent a late REST snapshot from overwriting a newer websocket event. */
export function shouldAcceptLiveScoreSnapshot(
  version: number | undefined,
  lastEventVersion: number,
): boolean {
  if (typeof version !== 'number' || !Number.isFinite(version)) return lastEventVersion === 0;
  return version >= lastEventVersion;
}

export type LiveScoreFrameDecision = 'accept' | 'ignore' | 'reconcile';

/** Decide how a websocket frame should be handled against the last authoritative version. */
export function decideLiveScoreFrame(
  version: number | undefined,
  lastEventVersion: number,
): LiveScoreFrameDecision {
  if (typeof version !== 'number' || !Number.isFinite(version)) return 'accept';
  if (version <= lastEventVersion) return 'ignore';
  if (version > lastEventVersion + 1) return 'reconcile';
  return 'accept';
}

export type LiveScoreConnectionState =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'RECONNECTING'
  | 'ERROR';

@Injectable({ providedIn: 'root' })
export class LiveScoreService {
  private readonly http = inject(HttpClient);
  private connectionId = 0;
  private readonly connectionStateSubject = new BehaviorSubject<LiveScoreConnectionState>(
    'DISCONNECTED',
  );

  readonly connectionState$ = this.connectionStateSubject.asObservable();

  watch(inningsId: string): Observable<LiveScore> {
    return new Observable<LiveScore>((subscriber) => {
      if (!inningsId) {
        subscriber.error(new Error('Innings ID is required'));
        return;
      }

      const connectionId = ++this.connectionId;
      const setConnectionState = (state: LiveScoreConnectionState) => {
        if (connectionId === this.connectionId) this.connectionStateSubject.next(state);
      };
      setConnectionState('CONNECTING');

      let subscription: StompSubscription | undefined;
      let connectionGeneration = 0;
      const httpSubscriptions = new Subscription();
      let stopped = false;
      let lastEventVersion = 0;
      let reconciling = false;
      let reconcileQueued = false;

      const emitAuthoritative = (score: LiveScore) => {
        if (stopped || score?.inningsId !== inningsId) return;
        const version = score.eventVersion;
        if (typeof version === 'number' && Number.isFinite(version)) {
          if (version < lastEventVersion) return;
          lastEventVersion = Math.max(lastEventVersion, version);
        } else if (lastEventVersion > 0) {
          // A late legacy snapshot without a revision cannot safely replace
          // a versioned WebSocket state already accepted by this watcher.
          return;
        }
        subscriber.next(score);
      };

      const reconcile = () => {
        if (stopped) return;
        if (reconciling) {
          reconcileQueued = true;
          return;
        }
        reconciling = true;
        httpSubscriptions.add(
          this.http
            .get<LiveScore>(`${API_ORIGIN}/api/public/innings/${encodeURIComponent(inningsId)}`, {
              context: new HttpContext().set(SKIP_GLOBAL_LOADING, true),
            })
            .subscribe({
              next: (score) => {
                if (!stopped && score?.inningsId === inningsId) {
                  const version = score.eventVersion;
                  if (!shouldAcceptLiveScoreSnapshot(version, lastEventVersion)) return;
                  if (typeof version === 'number' && Number.isFinite(version)) {
                    lastEventVersion = Math.max(lastEventVersion, version);
                  }
                  subscriber.next(score);
                }
              },
              error: () => {
                reconciling = false;
                if (reconcileQueued) {
                  reconcileQueued = false;
                  reconcile();
                }
              },
              complete: () => {
                reconciling = false;
                if (reconcileQueued) {
                  reconcileQueued = false;
                  reconcile();
                }
              },
            }),
        );
      };

      httpSubscriptions.add(
        this.http
          .get<LiveScore>(`${API_ORIGIN}/api/public/innings/${encodeURIComponent(inningsId)}`)
          .subscribe({
            next: emitAuthoritative,
            error: (error) => {
              if (!stopped) {
                setConnectionState('ERROR');
                subscriber.error(
                  new Error(`Unable to load public score (${error?.status ?? 'unknown'})`),
                );
              }
            },
          }),
      );

      const client = new Client({
        brokerURL: WS_ORIGIN + '/ws',
        // Browser WebSocket APIs cannot attach cookies or arbitrary handshake headers.
        // Fetch a short-lived ticket through the same-origin, cookie-authenticated API
        // before every initial connection/reconnect; anonymous public viewers still work.
        beforeConnect: async () => {
          try {
            const ticket = await firstValueFrom(
              this.http.get<{ token: string }>(`${API_BASE_URL}/auth/ws-ticket`, {
                withCredentials: true,
                context: new HttpContext().set(SKIP_GLOBAL_LOADING, true),
              }),
            );
            client.connectHeaders = { Authorization: `Bearer ${ticket.token}` };
          } catch {
            client.connectHeaders = {};
          }
        },
        reconnectDelay: 3000,
        connectionTimeout: 10000,
        onConnect: () => {
          if (stopped) return;
          const generation = ++connectionGeneration;
          setConnectionState('CONNECTED');
          subscription?.unsubscribe();
          // Subscribe before recovery so no event can fall into the
          // snapshot-to-subscription gap. The REST snapshot is authoritative.
          subscription = client.subscribe(
            `/topic/public/innings/${inningsId}`,
            (message: IMessage) => {
              try {
                const score = JSON.parse(message.body) as LiveScore;
                if (
                  stopped ||
                  generation !== connectionGeneration ||
                  score?.inningsId !== inningsId
                ) {
                  return;
                }

                const decision = decideLiveScoreFrame(score.eventVersion, lastEventVersion);
                if (decision === 'ignore') return;
                // A version jump proves a missed authoritative event. Recover the
                // complete state instead of applying a potentially partial frame.
                if (decision === 'reconcile') {
                  reconcile();
                  return;
                }
                emitAuthoritative(score);
              } catch {
                // Never terminate a public viewer because of one malformed frame.
                reconcile();
              }
            },
          );
          reconcile();
        },
        onStompError: () => {
          if (!stopped) {
            setConnectionState('ERROR');
            reconcile();
          }
        },
        onWebSocketError: () => {
          if (!stopped) {
            connectionGeneration++;
            subscription?.unsubscribe();
            subscription = undefined;
            setConnectionState('RECONNECTING');
            reconcile();
          }
        },
        onWebSocketClose: () => {
          if (!stopped) {
            connectionGeneration++;
            subscription?.unsubscribe();
            subscription = undefined;
            setConnectionState('RECONNECTING');
          }
        },
      });

      client.activate();
      return () => {
        stopped = true;
        if (this.connectionStateSubject.value !== 'ERROR') {
          setConnectionState('DISCONNECTED');
        }
        subscription?.unsubscribe();
        httpSubscriptions.unsubscribe();
        void client.deactivate();
      };
    });
  }
}
