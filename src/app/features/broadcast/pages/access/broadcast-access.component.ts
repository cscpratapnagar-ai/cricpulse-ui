import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { API_BASE_URL } from '../../../../core/config/api.config';

interface BroadcastAccessStatus {
  matchId: string;
  permissionGranted: boolean;
  packageActive: boolean;
  allowed: boolean;
  canManageStaff: boolean;
}

// prettier-ignore
@Component({
  selector: 'app-broadcast-access',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './broadcast-access.component.html',
  styleUrl: './broadcast-access.component.scss',
})
export class BroadcastAccessComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly http = inject(HttpClient);
  readonly matchId = this.route.snapshot.paramMap.get('id') || '';
  loading = true;
  status: BroadcastAccessStatus | null = null;
  errorMessage = 'Access information is temporarily unavailable. Please try again.';

  ngOnInit(): void {
    this.checkAccess();
  }

  checkAccess(): void {
    if (!this.matchId) {
      this.loading = false;
      this.errorMessage = 'A valid match reference was not provided.';
      return;
    }

    this.loading = true;
    this.status = null;
    this.http
      .get<BroadcastAccessStatus>(
        `${API_BASE_URL}/matches/${this.matchId}/broadcast-access-status`,
      )
      .subscribe({
        next: (status) => {
          this.status = status;
          this.loading = false;
        },
        error: (error: unknown) => {
          this.loading = false;
          const isForbidden = error instanceof HttpErrorResponse && error.status === 403;
          this.errorMessage = isForbidden
            ? 'Your account cannot view this match. Contact the tournament organizer and ask them to verify your match access.'
            : 'We could not load the access details because the service is temporarily unavailable. Please try again.';
        },
      });
  }
}
