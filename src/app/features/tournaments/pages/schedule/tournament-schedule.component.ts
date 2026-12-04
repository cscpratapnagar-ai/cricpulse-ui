import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DateTimeFieldComponent } from '../../../../ui/date-time-field.component';
import { API_BASE_URL } from '../../../../core/config/api.config';

interface Tournament {
  id: string;
  name: string;
  format: string;
  overs: number;
}
interface GenerateFixturesResponse {
  generated: number;
  skipped: number;
  totalPairs: number;
  fixtures: Fixture[];
}
interface Fixture {
  matchId: string;
  fixtureNumber: number | null;
  stage: string;
  matchName: string;
  teamAId?: string;
  teamBId?: string;
  teamAName: string;
  teamBName: string;
  status: string;
  scheduledAt: string | null;
}

@Component({
  selector: 'app-tournament-schedule',
  standalone: true,
  imports: [CommonModule, RouterLink, DateTimeFieldComponent],
  templateUrl: './tournament-schedule.component.html',
  styleUrl: './tournament-schedule.component.scss',
})
export class TournamentScheduleComponent {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  readonly api = API_BASE_URL;
  id = this.route.snapshot.paramMap.get('id') || '';
  loading = true;
  busy = '';
  message = '';
  error = '';
  conflictMessage = '';
  generateMode: 'SINGLE_ROUND_ROBIN' | 'DOUBLE_ROUND_ROBIN' = 'SINGLE_ROUND_ROBIN';
  generateBusy = false;
  t: Tournament | null = null;
  fixtures: Fixture[] = [];
  draft: Record<string, string> = {};
  constructor() {
    if (this.id) this.load();
    else this.loading = false;
  }
  load() {
    this.http.get<Tournament>(this.api + '/tournaments/' + this.id).subscribe({
      next: (t) => {
        this.t = t;
        this.http.get<Fixture[]>(this.api + '/tournaments/' + this.id + '/fixtures').subscribe({
          next: (fs) => {
            this.fixtures = fs || [];
            for (const f of this.fixtures)
              if (f.scheduledAt && !this.draft[f.matchId])
                this.draft[f.matchId] = this.toInput(f.scheduledAt);
            this.loading = false;
          },
          error: (e) => {
            this.error = e?.error?.message || 'Unable to load fixtures.';
            this.loading = false;
          },
        });
      },
      error: (e) => {
        this.error = e?.error?.message || 'Tournament could not be loaded.';
        this.loading = false;
      },
    });
  }
  generateFixtures() {
    if (this.generateBusy || !this.t) return;
    this.generateBusy = true;
    this.message = '';
    this.error = '';
    this.conflictMessage = '';
    this.http
      .post<GenerateFixturesResponse>(
        this.api + '/tournaments/' + this.id + '/fixtures/generate?mode=' + this.generateMode,
        null,
      )
      .subscribe({
        next: (response) => {
          this.fixtures = response.fixtures || [];
          for (const fixture of this.fixtures) {
            if (fixture.scheduledAt && !this.draft[fixture.matchId]) {
              this.draft[fixture.matchId] = this.toInput(fixture.scheduledAt);
            }
          }
          this.generateBusy = false;
          this.message =
            response.generated +
            ' fixture(s) generated; ' +
            response.skipped +
            ' existing fixture(s) skipped. Total expected: ' +
            response.totalPairs +
            '.';
        },
        error: (e) => {
          this.generateBusy = false;
          this.error = e?.error?.message || 'Unable to generate tournament fixtures.';
        },
      });
  }
  fixtureConflict(fixture: Fixture): string {
    const selectedTime = this.timestamp(this.draft[fixture.matchId] || fixture.scheduledAt || '');
    if (selectedTime === null) return '';
    const teamKeys = new Set(this.teamKeys(fixture));
    if (!teamKeys.size) return '';
    const conflicting = this.fixtures.find((other) => {
      if (other.matchId === fixture.matchId) return false;
      const otherTime = this.timestamp(this.draft[other.matchId] || other.scheduledAt || '');
      if (otherTime !== selectedTime) return false;
      return this.teamKeys(other).some((key) => teamKeys.has(key));
    });
    return conflicting
      ? 'A team in this fixture is also assigned to ' +
          conflicting.teamAName +
          ' vs ' +
          conflicting.teamBName +
          ' at the same kickoff time.'
      : '';
  }

  private teamKeys(fixture: Fixture): string[] {
    return [fixture.teamAId || fixture.teamAName, fixture.teamBId || fixture.teamBName]
      .map((value) => value.trim().toLocaleLowerCase())
      .filter(Boolean);
  }

  private timestamp(value: string): number | null {
    if (!value) return null;
    const parsed = new Date(value).getTime();
    return Number.isFinite(parsed) ? parsed : null;
  }

  save(f: Fixture) {
    this.message = '';
    this.error = '';
    this.conflictMessage = '';
    const scheduledAt = this.toOffset(this.draft[f.matchId] || '');
    if (!scheduledAt) {
      this.error = 'Choose a valid match date and time before saving.';
      return;
    }
    const localConflict = this.fixtureConflict(f);
    if (localConflict) {
      this.conflictMessage = localConflict;
      return;
    }
    this.busy = f.matchId;
    this.http
      .post<Fixture>(
        this.api + '/tournaments/' + this.id + '/fixtures/' + f.matchId + '/schedule',
        { scheduledAt },
      )
      .subscribe({
        next: (r) => {
          f.scheduledAt = r.scheduledAt;
          this.busy = '';
          this.message = 'Fixture #' + (f.fixtureNumber || '—') + ' scheduled successfully.';
        },
        error: (e) => {
          this.busy = '';
          const reason = e?.error?.message || 'Unable to schedule fixture.';
          if (e?.status === 409) {
            this.conflictMessage = reason;
            this.error = '';
          } else {
            this.error = reason;
            this.conflictMessage = '';
          }
        },
      });
  }
  private toInput(v: string) {
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return '';
    const p = (n: number) => String(n).padStart(2, '0');
    return (
      d.getFullYear() +
      '-' +
      p(d.getMonth() + 1) +
      '-' +
      p(d.getDate()) +
      'T' +
      p(d.getHours()) +
      ':' +
      p(d.getMinutes())
    );
  }
  private toOffset(v: string): string | null {
    const timestamp = this.timestamp(v);
    return timestamp === null ? null : new Date(timestamp).toISOString();
  }
  format(v: string) {
    return new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  }
}
