import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

import { API_BASE_URL } from '../../../../core/config/api.config';
import { MatchResultComponent } from './match-result.component';

describe('MatchResultComponent', () => {
  let fixture: ComponentFixture<MatchResultComponent>;
  let component: MatchResultComponent;
  let http: jasmine.SpyObj<HttpClient>;

  const result = {
    matchId: 'match-1',
    matchName: 'Falcons vs Tigers',
    format: 'T20',
    status: 'COMPLETED',
    resultType: 'WIN_BY_RUNS',
    resultText: 'Falcons won by 24 runs',
    winningTeamId: 'team-a',
    firstInnings: {
      teamId: 'team-a',
      teamName: 'Falcons',
      runs: 180,
      wickets: 5,
      legalBalls: 120,
    },
    secondInnings: {
      teamId: 'team-b',
      teamName: 'Tigers',
      runs: 156,
      wickets: 9,
      legalBalls: 120,
    },
  };

  const history = [
    {
      correctionId: 'correction-3',
      previousVersion: 2,
      newVersion: 3,
      previousResult: '{"resultType":"TIE","resultText":"Match tied"}',
      correctedResult: '{"resultType":"WIN","resultText":"Falcons won","resultMargin":24}',
      reason: 'Official scorecard review confirmed the final total.',
      actor: 'admin@example.com',
      createdAt: '2026-12-04T10:00:00Z',
    },
    {
      correctionId: 'correction-2',
      previousVersion: 1,
      newVersion: 2,
      previousResult: '{"resultType":"WIN","resultText":"Tigers won"}',
      correctedResult: '{"resultType":"TIE","resultText":"Match tied"}',
      reason: 'Video review overturned the earlier decision.',
      actor: 'scorer@example.com',
      createdAt: '2026-12-04T09:00:00Z',
    },
  ];

  function createComponent(resultResponse = result, historyResponse: unknown = history): void {
    http.get.and.returnValues(of(resultResponse), of(historyResponse));
    fixture = TestBed.createComponent(MatchResultComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  beforeEach(async () => {
    http = jasmine.createSpyObj<HttpClient>('HttpClient', ['get', 'patch']);

    await TestBed.configureTestingModule({
      imports: [MatchResultComponent],
      providers: [
        provideRouter([]),
        { provide: HttpClient, useValue: http },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: { get: () => 'match-1' } } },
        },
      ],
    }).compileComponents();
  });

  it('loads the completed result and the newest audit revision', () => {
    createComponent();

    expect(http.get).toHaveBeenCalledWith(API_BASE_URL + '/matches/match-1/result');
    expect(http.get).toHaveBeenCalledWith(API_BASE_URL + '/matches/match-1/result/history');
    expect(component.result?.matchId).toBe('match-1');
    expect(component.correctionHistory.length).toBe(2);
    expect(component.resultVersion).toBe(3);
    expect(component.historyLoading).toBeFalse();
  });

  it('does not open correction while audit history is unavailable', () => {
    http.get.and.returnValues(
      of(result),
      throwError(() => new HttpErrorResponse({ status: 403 })),
    );
    fixture = TestBed.createComponent(MatchResultComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    component.openCorrection();

    expect(component.correctionOpen).toBeFalse();
    expect(component.correctionError).toBe('Load result history before correcting.');
    expect(component.historyError).toBeTrue();
  });

  it('does not open correction for a match that is not completed', () => {
    createComponent({ ...result, status: 'IN_PROGRESS' });

    component.openCorrection();

    expect(component.correctionOpen).toBeFalse();
  });

  it('builds a versioned winner correction and reloads result and history after save', () => {
    http.get.and.returnValues(of(result), of(history), of(result), of(history));
    fixture = TestBed.createComponent(MatchResultComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    http.patch.and.returnValue(of({ version: 4 }));

    component.openCorrection();
    component.correctedResultType = 'WIN';
    component.correctedWinnerTeamId = 'team-b';
    component.correctedMargin = 3;
    component.correctedResultText = 'Tigers won by 3 wickets';
    component.correctionReason = 'The official scorecard was corrected after review.';
    component.submitCorrection();

    expect(http.patch).toHaveBeenCalledWith(API_BASE_URL + '/matches/match-1/result', {
      expectedVersion: 3,
      resultType: 'WIN',
      winningTeamId: 'team-b',
      resultMargin: 3,
      resultText: 'Tigers won by 3 wickets',
      reason: 'The official scorecard was corrected after review.',
    });
    expect(component.correctionSaving).toBeFalse();
    expect(component.correctionOpen).toBeFalse();
    expect(component.correctionNotice).toContain('audit history saved');
    expect(http.get).toHaveBeenCalledTimes(4);
  });

  it('sends null winner and zero margin for a tie correction', () => {
    createComponent();
    http.get.and.returnValues(of(result), of(history));
    http.patch.and.returnValue(of({}));

    component.onCorrectionTypeChange('TIE');
    component.correctedResultText = 'Match tied after review';
    component.correctionReason = 'The final score was tied after the official review.';
    component.submitCorrection();

    expect(http.patch).toHaveBeenCalledWith(
      API_BASE_URL + '/matches/match-1/result',
      jasmine.objectContaining({
        expectedVersion: 3,
        resultType: 'TIE',
        winningTeamId: null,
        resultMargin: 0,
      }),
    );
  });

  it('rejects short reasons and invalid winning margins before making a request', () => {
    createComponent();

    component.correctedWinnerTeamId = 'team-a';
    component.correctedResultText = 'Tigers won';
    component.correctionReason = 'too short';
    component.submitCorrection();

    expect(http.patch).not.toHaveBeenCalled();
    expect(component.correctionError).toContain('10 to 500 characters');

    component.correctionReason = 'The official scorecard was reviewed and corrected.';
    component.correctedMargin = 0;
    component.submitCorrection();

    expect(http.patch).not.toHaveBeenCalled();
    expect(component.correctionError).toContain('positive result margin');
  });

  it('reloads the latest result after a stale-version conflict', () => {
    http.get.and.returnValues(of(result), of(history), of(result), of(history));
    fixture = TestBed.createComponent(MatchResultComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    http.patch.and.returnValue(throwError(() => new HttpErrorResponse({ status: 409 })));

    component.openCorrection();
    component.correctedResultText = 'Tigers won by 3 wickets';
    component.correctionReason = 'The official scorecard was corrected after review.';
    component.submitCorrection();

    expect(component.correctionError).toContain('Result changed elsewhere');
    expect(http.get).toHaveBeenCalledTimes(4);
    expect(component.resultVersion).toBe(3);
  });

  it('shows an explicit permission error when a non-manager attempts correction', () => {
    createComponent();
    http.patch.and.returnValue(throwError(() => new HttpErrorResponse({ status: 403 })));

    component.correctedWinnerTeamId = 'team-a';
    component.correctedResultText = 'Tigers won by 3 wickets';
    component.correctionReason = 'The official scorecard was corrected after review.';
    component.submitCorrection();

    expect(component.correctionError).toBe(
      'You do not have permission to correct this match result.',
    );
    expect(component.correctionSaving).toBeFalse();
  });

  it('normalizes detailed win result labels to the correction API result type', () => {
    createComponent();
    expect(component.normalizeResultType('WIN_BY_RUNS')).toBe('WIN');
    expect(component.normalizeResultType('WIN_BY_WICKETS')).toBe('WIN');
    expect(component.normalizeResultType('TIE')).toBe('TIE');
    expect(component.normalizeResultType('NO_RESULT')).toBe('NO_RESULT');
    expect(component.normalizeResultType('ABANDONED')).toBe('ABANDONED');
  });

  it('accepts only result types supported by the correction endpoint', () => {
    createComponent();
    expect(component.isCorrectableResultType('WIN')).toBeTrue();
    expect(component.isCorrectableResultType('DRAW')).toBeTrue();
    expect(component.isCorrectableResultType('SUPER_OVER')).toBeFalse();
    expect(component.isCorrectableResultType('WIN_BY_RUNS')).toBeFalse();
  });

  it('renders readable summaries from persisted audit snapshots', () => {
    createComponent();
    expect(
      component.snapshotSummary('{"resultType":"WIN","resultText":"Falcons won by 24 runs"}'),
    ).toBe('WIN · Falcons won by 24 runs');
    expect(component.snapshotSummary('not-json')).toBe('Result snapshot unavailable');
  });

  it('formats invalid audit dates without throwing', () => {
    createComponent();
    expect(component.historyDate('not-a-date')).toBe('not-a-date');
  });

  it('keeps overs formatting consistent with the scorecard', () => {
    createComponent();
    expect(component.overs(47)).toBe('7.5');
    expect(component.overs(48)).toBe('8.0');
  });
});
