import { API_BASE_URL } from '../../../../core/config/api.config';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

interface TeamScore {
  teamId: string;
  teamName: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  totalOvers?: number;
}

interface MatchResult {
  matchId: string;
  matchName: string;
  format: string;
  status: string;
  resultType: string;
  resultText: string;
  winningTeamId?: string;
  firstInnings: TeamScore;
  secondInnings: TeamScore;
}

type CorrectableResultType = 'WIN' | 'TIE' | 'DRAW' | 'NO_RESULT' | 'ABANDONED';

interface CorrectionHistoryRecord {
  correctionId: string;
  previousVersion: number;
  newVersion: number;
  previousResult: string;
  correctedResult: string;
  reason: string;
  actor: string;
  createdAt: string;
}

interface CorrectionSnapshot {
  resultType?: string;
  winningTeamId?: string | null;
  resultText?: string;
  resultMargin?: number;
}

interface CorrectionPayload {
  expectedVersion: number;
  resultType: CorrectableResultType;
  winningTeamId: string | null;
  resultMargin: number;
  resultText: string;
  reason: string;
}

@Component({
  selector: 'app-match-result',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './match-result.component.html',
  styleUrl: './match-result.component.scss',
})
export class MatchResultComponent {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);

  loading = true;
  result: MatchResult | null = null;
  correctionHistory: CorrectionHistoryRecord[] = [];
  historyLoading = false;
  historyError = false;
  correctionOpen = false;
  correctionSaving = false;
  correctionError = '';
  correctionNotice = '';
  resultVersion = 0;
  correctionReason = '';
  correctedResultText = '';
  correctedResultType: CorrectableResultType = 'WIN';
  correctedWinnerTeamId = '';
  correctedMargin = 1;

  private readonly matchId = this.route.snapshot.paramMap.get('id');

  constructor() {
    if (!this.matchId) {
      this.loading = false;
      return;
    }
    this.loadResult();
  }

  loadResult(): void {
    const id = this.matchId;
    if (!id) return;

    this.loading = true;
    this.http.get<MatchResult>(`${API_BASE_URL}/matches/${id}/result`).subscribe({
      next: (result) => {
        this.result = result;
        this.loading = false;
        this.loadCorrectionHistory();
      },
      error: () => {
        this.result = null;
        this.loading = false;
      },
    });
  }

  loadCorrectionHistory(): void {
    const id = this.matchId;
    if (!id) return;

    this.historyLoading = true;
    this.historyError = false;
    this.http
      .get<CorrectionHistoryRecord[]>(`${API_BASE_URL}/matches/${id}/result/history`)
      .subscribe({
        next: (records) => {
          this.correctionHistory = Array.isArray(records) ? records : [];
          this.resultVersion = this.correctionHistory[0]?.newVersion ?? 0;
          this.historyLoading = false;
        },
        error: () => {
          this.correctionHistory = [];
          this.historyError = true;
          this.historyLoading = false;
        },
      });
  }

  openCorrection(): void {
    if (!this.result || this.result.status !== 'COMPLETED') return;
    if (this.historyLoading || this.historyError) {
      this.correctionError = 'Load result history before correcting.';
      return;
    }

    this.correctionError = '';
    this.correctionNotice = '';
    this.correctionReason = '';
    this.correctedResultText = this.result.resultText;
    this.correctedResultType = this.normalizeResultType(this.result.resultType);
    this.correctedWinnerTeamId = this.result.winningTeamId ?? '';
    if (this.correctedResultType === 'WIN') {
      this.correctedMargin = Math.max(1, this.latestResultMargin() ?? 1);
    } else {
      this.correctedMargin = 0;
    }
    this.correctionOpen = true;
  }

  closeCorrection(): void {
    if (this.correctionSaving) return;
    this.correctionOpen = false;
    this.correctionError = '';
  }

  onCorrectionTypeChange(value: string): void {
    if (!this.isCorrectableResultType(value)) return;
    this.correctedResultType = value;
    if (value === 'WIN') {
      this.correctedMargin = Math.max(1, this.correctedMargin || 1);
      if (!this.correctedWinnerTeamId) {
        this.correctedWinnerTeamId = this.result?.firstInnings.teamId ?? '';
      }
    } else {
      this.correctedWinnerTeamId = '';
      this.correctedMargin = 0;
    }
  }

  submitCorrection(): void {
    if (!this.matchId || !this.result || this.correctionSaving) return;

    const payload = this.buildCorrectionPayload();
    if (!payload) return;

    this.sendCorrection(payload);
  }

  // prettier-ignore
  private sendCorrection(payload: CorrectionPayload): void {
    this.correctionSaving = true;
    this.correctionError = '';
    this.correctionNotice = '';
    this.http
      .patch<unknown>(`${API_BASE_URL}/matches/${this.matchId}/result`, payload)
      .subscribe({
        next: () => this.onCorrectionSaved(),
        error: (error: HttpErrorResponse) => this.handleCorrectionError(error),
      });
  }

