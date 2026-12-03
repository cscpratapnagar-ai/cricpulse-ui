import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { ActivatedRouteSnapshot, CanActivateFn, Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';

import { API_BASE_URL } from '../config/api.config';

interface BroadcastAccessCheck {
  matchId: string;
  allowed: boolean;
}

// prettier-ignore
export const canAccessBroadcastControl: CanActivateFn = (route: ActivatedRouteSnapshot) => {
  const http = inject(HttpClient);
  const router = inject(Router);
  const matchId = route.paramMap.get('id');

  if (!matchId) {
    return router.createUrlTree(['/matches']);
  }

  return http
    .get<BroadcastAccessCheck>(
      `${API_BASE_URL}/matches/${matchId}/broadcast-access`,
    )
    .pipe(
      map((access) =>
        access.allowed ? true : router.createUrlTree(['/broadcast', matchId, 'access']),
      ),
      catchError((error: unknown) => {
        if (error instanceof HttpErrorResponse && error.status === 403) {
          return of(router.createUrlTree(['/broadcast', matchId, 'access']));
        }
        return of(router.createUrlTree(['/matches', matchId]));
      }),
    );
};
