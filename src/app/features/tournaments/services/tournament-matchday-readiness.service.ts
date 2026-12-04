import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../../../core/config/api.config';
import { TournamentMatchdayReadinessResponse } from '../models/tournament-matchday-readiness.model';

@Injectable({ providedIn: 'root' })
export class TournamentMatchdayReadinessService {
  private readonly http = inject(HttpClient);
  private readonly api = API_BASE_URL;

  getReadiness(tournamentId: string): Observable<TournamentMatchdayReadinessResponse> {
    return this.http.get<TournamentMatchdayReadinessResponse>(
      `${this.api}/tournaments/${encodeURIComponent(tournamentId)}/matchday-readiness`,
    );
  }
}
