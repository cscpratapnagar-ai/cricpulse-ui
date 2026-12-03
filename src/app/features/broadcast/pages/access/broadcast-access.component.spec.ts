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
import { ActivatedRoute, provideRouter } from '@angular/router';

// prettier-ignore
import { API_BASE_URL } from '../../../../core/config/api.config';
// prettier-ignore
import { BroadcastAccessComponent } from './broadcast-access.component';

// prettier-ignore
describe('BroadcastAccessComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [BroadcastAccessComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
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

  it('shows permission and package status returned by the API', () => {
    const fixture = TestBed.createComponent(BroadcastAccessComponent);
    fixture.detectChanges();

    const request = http.expectOne(
      `${API_BASE_URL}/matches/match-1/broadcast-access-status`,
    );
    expect(request.request.method).toBe('GET');
    request.flush({
      matchId: 'match-1',
      permissionGranted: false,
      packageActive: true,
      allowed: false,
      canManageStaff: true,
    });

    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Broadcast permission');
    expect(fixture.nativeElement.textContent).toContain('Broadcast Add-on');
    expect(fixture.nativeElement.textContent).toContain('assign you as the match STREAMER');
  });

  it('shows a safe explanation when match access itself is forbidden', () => {
    const fixture = TestBed.createComponent(BroadcastAccessComponent);
    fixture.detectChanges();

    const request = http.expectOne(
      `${API_BASE_URL}/matches/match-1/broadcast-access-status`,
    );
    request.flush(
        { matchId: 'match-1', permissionGranted: false, packageActive: false, allowed: false, canManageStaff: false },
        { status: 403, statusText: 'Forbidden' },
      );

    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('We could not verify this match');
    expect(fixture.nativeElement.textContent).toContain('tournament organizer');
  });
});
