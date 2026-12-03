// prettier-ignore
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
// prettier-ignore
import { Component, OnInit, inject } from '@angular/core';
// prettier-ignore
import { ActivatedRoute } from '@angular/router';

// prettier-ignore
import { API_BASE_URL } from '../../../../core/config/api.config';

interface MatchStaff {
  matchId: string;
  userId: string;
  fullName: string;
  email: string;
  role: string;
  assignedAt: string;
}

interface StaffCandidate {
  userId: string;
  fullName: string;
  email: string;
}

// prettier-ignore
@Component({
  selector: 'app-broadcast-staff-manager',
  standalone: true,
  templateUrl: './broadcast-staff-manager.component.html',
  styleUrl: './broadcast-staff-manager.component.scss',
})
export class BroadcastStaffManagerComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  readonly matchId = this.route.snapshot.paramMap.get('id') || '';

  staff: MatchStaff[] = [];
  candidates: StaffCandidate[] = [];
  query = '';
  searchedQuery = '';
  loading = true;
  searching = false;
  savingUserId: string | null = null;
  removingUserId: string | null = null;
  canManage = true;
  error = '';
  notice = '';

  ngOnInit(): void {
    this.loadStaff();
  }

  get streamers(): MatchStaff[] {
    return this.staff.filter((member) => member.role === 'STREAMER');
  }

  loadStaff(): void {
    if (!this.matchId) {
      this.loading = false;
      this.error = 'A valid match reference is required.';
      return;
    }

    this.loading = true;
    this.error = '';
    this.http.get<MatchStaff[]>(this.staffUrl()).subscribe({
      next: (items) => {
        this.staff = items || [];
        this.loading = false;
      },
      error: (error: unknown) => {
        this.loading = false;
        if (error instanceof HttpErrorResponse && error.status === 403) {
          this.canManage = false;
          this.error =
            'Only the tournament organizer, participating team owner, manager or captain can manage broadcast operators.';
          return;
        }
        this.error = 'Could not load broadcast operators. Please try again.';
      },
    });
  }

  searchCandidates(): void {
    const term = this.query.trim();
    if (term.length < 2) {
      this.candidates = [];
      this.searchedQuery = '';
      this.error = 'Enter at least 2 characters to search for a CricPulse user.';
      return;
    }

    this.searching = true;
    this.error = '';
    this.searchedQuery = term;
    this.http
      .get<StaffCandidate[]>(`${this.staffUrl()}/candidates`, {
        params: { q: term },
      })
      .subscribe({
        next: (items) => {
          const assignedIds = new Set(this.streamers.map((member) => member.userId));
          this.candidates = (items || []).filter(
            (candidate) => !assignedIds.has(candidate.userId),
          );
          this.searching = false;
        },
        error: (error: unknown) => {
          this.searching = false;
          this.error =
            error instanceof HttpErrorResponse && error.status === 403
              ? 'You do not have permission to search or assign match staff.'
              : 'User search failed. Please try again.';
        },
      });
  }

  assignStreamer(candidate: StaffCandidate): void {
    if (
      !this.canManage ||
      this.savingUserId ||
      this.streamers.some((item) => item.userId === candidate.userId)
    ) {
      return;
    }

    this.savingUserId = candidate.userId;
    this.error = '';
    this.notice = '';
    this.http
      .put<MatchStaff>(`${this.staffUrl()}/STREAMER`, { userId: candidate.userId })
      .subscribe({
        next: (assigned) => {
          this.staff = [
            ...this.staff.filter(
              (member) => !(member.userId === assigned.userId && member.role === assigned.role),
            ),
            assigned,
          ];
          this.candidates = this.candidates.filter((item) => item.userId !== assigned.userId);
          this.savingUserId = null;
          this.notice = `${assigned.fullName} is now assigned as a broadcast operator.`;
        },
        error: (error: unknown) => {
          this.savingUserId = null;
          this.error =
            error instanceof HttpErrorResponse && error.status === 403
              ? 'Your match-management permission changed. Ask the tournament organizer to assign this operator.'
              : 'Could not assign this broadcast operator. Please try again.';
        },
      });
  }

  removeStreamer(member: MatchStaff): void {
    if (!this.canManage || this.removingUserId) return;
    this.removingUserId = member.userId;
    this.error = '';
    this.notice = '';
    this.http.delete(`${this.staffUrl()}/STREAMER/${member.userId}`).subscribe({
      next: () => {
        this.staff = this.staff.filter(
          (item) => !(item.userId === member.userId && item.role === 'STREAMER'),
        );
        this.removingUserId = null;
        this.notice = `${member.fullName}'s broadcast access was revoked.`;
      },
      error: () => {
        this.removingUserId = null;
        this.error = 'Could not revoke this broadcast assignment. Please refresh and try again.';
      },
    });
  }

  private staffUrl(): string {
    return `${API_BASE_URL}/matches/${this.matchId}/staff`;
  }
}
