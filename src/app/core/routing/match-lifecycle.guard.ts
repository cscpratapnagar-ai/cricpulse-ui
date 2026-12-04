import { inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { ActivatedRouteSnapshot, CanActivateFn, Router, UrlTree } from '@angular/router';
import { catchError, map, of, switchMap } from 'rxjs';

import { API_BASE_URL } from '../config/api.config';

type LifecycleStep = 'toss' | 'opening' | 'live';

export interface PlayingPlayer {
  teamId: string;
  playerId: string;
}

interface TossState {
  recorded: boolean;
}

interface CurrentInnings {
  inningsNumber: number;
  status: string;
}

export function isPlayingXiReady(players: unknown): boolean {
  if (!Array.isArray(players)) return false;

  const playersByTeam = new Map<string, Set<string>>();
  for (const player of players as Partial<PlayingPlayer>[]) {
    const teamId = typeof player?.teamId === 'string' ? player.teamId.trim() : '';
    const playerId = typeof player?.playerId === 'string' ? player.playerId.trim() : '';
    if (!teamId || !playerId) continue;

    const teamPlayers = playersByTeam.get(teamId) ?? new Set<string>();
    teamPlayers.add(playerId);
    playersByTeam.set(teamId, teamPlayers);
  }

  return playersByTeam.size === 2 && [...playersByTeam.values()].every((team) => team.size >= 11);
}

function redirect(router: Router, matchId: string, path: string): UrlTree {
  return router.createUrlTree(['/matches', matchId, path]);
}

function guardStep(step: LifecycleStep): CanActivateFn {
  return (route: ActivatedRouteSnapshot) => {
    const http = inject(HttpClient);
    const router = inject(Router);
    const matchId = route.paramMap.get('id');

    if (!matchId) return router.createUrlTree(['/matches']);

    return http.get<PlayingPlayer[]>(`${API_BASE_URL}/matches/${matchId}/playing-xi`).pipe(
      switchMap((xi) => {
        const playingXiReady = isPlayingXiReady(xi);

        if (!playingXiReady && step !== 'toss') {
          return of(redirect(router, matchId, 'playing-xi'));
        }

        if (step === 'toss') {
          return of(playingXiReady || redirect(router, matchId, 'playing-xi'));
        }

        return http.get<TossState>(`${API_BASE_URL}/matches/${matchId}/toss`).pipe(
          switchMap((toss) => {
            if (!toss.recorded) return of(redirect(router, matchId, 'toss'));
            if (step === 'opening') return of(true);

            return http
              .get<CurrentInnings>(`${API_BASE_URL}/matches/${matchId}/current-innings`)
              .pipe(
                map((innings) =>
                  innings.status === 'LIVE'
                    ? true
                    : router.createUrlTree(['/matches', matchId, 'opening-players'], {
                        queryParams: { innings: innings.inningsNumber },
                      }),
                ),
                catchError(() =>
                  of(
                    router.createUrlTree(['/matches', matchId, 'opening-players'], {
                      queryParams: { innings: 1 },
                    }),
                  ),
                ),
              );
          }),
        );
      }),
      catchError(() => of(router.createUrlTree(['/matches', matchId]))),
    );
  };
}

export const canAccessMatchToss = guardStep('toss');
export const canAccessMatchOpening = guardStep('opening');
export const canAccessLiveScoring = guardStep('live');
