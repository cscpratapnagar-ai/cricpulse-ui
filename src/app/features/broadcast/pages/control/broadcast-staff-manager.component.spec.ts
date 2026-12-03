// prettier-ignore
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
// prettier-ignore
import { provideHttpClient } from '@angular/common/http';
// prettier-ignore
import { TestBed } from '@angular/core/testing';
// prettier-ignore
import { ActivatedRoute } from '@angular/router';

// prettier-ignore
import { API_BASE_URL } from '../../../../core/config/api.config';
// prettier-ignore
import { BroadcastStaffManagerComponent } from './broadcast-staff-manager.component';

// prettier-ignore
describe('BroadcastStaffManagerComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [BroadcastStaffManagerComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: { get: () => 'match-1' },
            },
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('loads assigned match staff and displays broadcast operators', () => {
    const fixture = TestBed.createComponent(BroadcastStaffManagerComponent);
    fixture.detectChanges();

    const request = http.expectOne(`${API_BASE_URL}/matches/match-1/staff`);
    expect(request.request.method).toBe('GET');
    request.flush([
      {
        matchId: 'match-1',
        userId: 'user-1',
        fullName: 'Stream Operator',
        email: 'streamer@example.com',
        role: 'STREAMER',
        assignedAt: '2026-12-03T10:00:00Z',
      },
      {
        matchId: 'match-1',
        userId: 'user-2',
        fullName: 'Match Scorer',
        email: 'scorer@example.com',
        role: 'SCORER',
        assignedAt: '2026-12-03T10:00:00Z',
      },
    ]);

    fixture.detectChanges();
    expect(fixture.componentInstance.streamers.length).toBe(1);
    expect(fixture.nativeElement.textContent).toContain('Stream Operator');
    expect(fixture.nativeElement.textContent).not.toContain('Match Scorer');
  });

  it('searches candidates and assigns a user as STREAMER', () => {
    const fixture = TestBed.createComponent(BroadcastStaffManagerComponent);
    fixture.detectChanges();
    http.expectOne(`${API_BASE_URL}/matches/match-1/staff`).flush([]);

    fixture.componentInstance.query = 'new operator';
    fixture.componentInstance.searchCandidates();
    const search = http.expectOne(
      (request) =>
        request.url === `${API_BASE_URL}/matches/match-1/staff/candidates` &&
        request.params.get('q') === 'new operator',
    );
    search.flush([
      {
        userId: 'user-3',
        fullName: 'New Operator',
        email: 'new@example.com',
      },
    ]);

    fixture.componentInstance.assignStreamer(fixture.componentInstance.candidates[0]);
    const assign = http.expectOne(`${API_BASE_URL}/matches/match-1/staff/STREAMER`);
    expect(assign.request.method).toBe('PUT');
    expect(assign.request.body).toEqual({ userId: 'user-3' });
    assign.flush({
      matchId: 'match-1',
      userId: 'user-3',
      fullName: 'New Operator',
      email: 'new@example.com',
      role: 'STREAMER',
      assignedAt: '2026-12-03T10:00:00Z',
    });

    expect(fixture.componentInstance.streamers.length).toBe(1);
    expect(fixture.componentInstance.notice).toContain('New Operator');
  });

  it('revokes only the selected STREAMER assignment', () => {
    const fixture = TestBed.createComponent(BroadcastStaffManagerComponent);
    fixture.detectChanges();
    http.expectOne(`${API_BASE_URL}/matches/match-1/staff`).flush([
      {
        matchId: 'match-1',
        userId: 'user-4',
        fullName: 'Temporary Operator',
        email: 'temp@example.com',
        role: 'STREAMER',
        assignedAt: '2026-12-03T10:00:00Z',
      },
    ]);

    fixture.componentInstance.removeStreamer(fixture.componentInstance.streamers[0]);
    const request = http.expectOne(
      `${API_BASE_URL}/matches/match-1/staff/STREAMER/user-4`,
    );
    expect(request.request.method).toBe('DELETE');
    request.flush(null);

    expect(fixture.componentInstance.streamers.length).toBe(0);
    expect(fixture.componentInstance.notice).toContain('revoked');
  });

  it('shows a clear permission message when a non-manager opens the manager', () => {
    const fixture = TestBed.createComponent(BroadcastStaffManagerComponent);
    fixture.detectChanges();
    http
      .expectOne(`${API_BASE_URL}/matches/match-1/staff`)
      .flush({}, { status: 403, statusText: 'Forbidden' });

    fixture.detectChanges();
    expect(fixture.componentInstance.canManage).toBeFalse();
    expect(fixture.nativeElement.textContent).toContain('Only the tournament organizer');
  });
});
