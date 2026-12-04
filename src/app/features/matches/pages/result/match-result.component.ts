import { API_BASE_URL } from '../../../../core/config/api.config';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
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
      this.correctionError =
        'Correction history must load successfully before a result can be corrected.';
      return;
    }

    this.correctionError = '';
    this.correctionNotice = '';
    this.correctionReason = '';
    this.correctedResultText = this.result.resultText;
    this.correctedResultType = this.normalizeResultType(this.result.resultType);
    this.correctedWinnerTeamId = this.result.winningTeamId ?? '';
    this.correctedMargin =
      this.correctedResultType === 'WIN' ? Math.max(1, this.latestResultMargin() ?? 1) : 0;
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

    const reason = this.correctionReason.trim();
    const resultText = this.correctedResultText.trim();
    if (reason.length < 10 || reason.length > 500) {
      this.correctionError = 'Correction reason must contain 10 to 500 characters.';
      return;
    }
    if (!resultText || resultText.length > 255) {
      this.correctionError = 'Enter a result summary of up to 255 characters.';
      return;
    }
    if (this.correctedResultType === 'WIN') {
      const teams = [this.result.firstInnings.teamId, this.result.secondInnings.teamId];
      if (!teams.includes(this.correctedWinnerTeamId)) {
        this.correctionError = 'Select one of the two match teams as the winner.';
        return;
      }
      if (!Number.isInteger(this.correctedMargin) || this.correctedMargin < 1) {
        this.correctionError = 'A win must have a positive result margin.';
        return;
      }
    }

    const payload: CorrectionPayload = {
      expectedVersion: this.resultVersion,
      resultType: this.correctedResultType,
      winningTeamId: this.correctedResultType === 'WIN' ? this.correctedWinnerTeamId : null,
      resultMargin: this.correctedResultType === 'WIN' ? this.correctedMargin : 0,
      resultText,
      reason,
    };

    this.correctionSaving = true;
    this.correctionError = '';
    this.correctionNotice = '';
    this.http
      .patch<unknown>(`${API_BASE_URL}/matches/${this.matchId}/result`, payload)
      .subscribe({
      next: () => {
        this.correctionSaving = false;
        this.correctionOpen = false;
        this.correctionNotice = 'Match result corrected and audit history saved.';
        this.loadResult();
      },
      error: (error: { status?: number; error?: { detail?: string; message?: string } }) => {
        this.correctionSaving = false;
        if (error.status === 409) {
          this.correctionError =
            'This result was changed by someone else. The latest result and history have been reloaded; ' +
            'review them before trying again.';
          this.loadResult();
          return;
        }
        this.correctionError =
          error.error?.detail ??
          error.error?.message ??
          'The result could not be corrected. Check your access and try again.';
      },
    });
  }

  isCorrectableResultType(value: string): value is CorrectableResultType {
    return ['WIN', 'TIE', 'DRAW', 'NO_RESULT', 'ABANDONED'].includes(value);
  }

  normalizeResultType(value: string): CorrectableResultType {
    const normalized = value.toUpperCase();
    if (normalized.startsWith('WIN')) return 'WIN';
    if (
      normalized === 'TIE' ||
      normalized === 'DRAW' ||
      normalized === 'NO_RESULT' ||
      normalized === 'ABANDONED'
    ) {
      return normalized;
    }
    return 'WIN';
  }

  snapshotSummary(raw: string): string {
    try {
      const snapshot = JSON.parse(raw) as CorrectionSnapshot;
      const type = snapshot.resultType?.replaceAll('_', ' ') ?? 'Result';
      return snapshot.resultText ? `${type} · ${snapshot.resultText}` : type;
    } catch {
      return 'Result snapshot unavailable';
    }
  }

  historyDate(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  }

  private latestResultMargin(): number | null {
    if (!this.correctionHistory.length) return null;
    try {
      const snapshot = JSON.parse(
        this.correctionHistory[0].correctedResult,
      ) as CorrectionSnapshot;
      return typeof snapshot.resultMargin === 'number' ? snapshot.resultMargin : null;
    } catch {
      return null;
    }
  }

  overs(balls: number) {
    return `${Math.floor(balls / 6)}.${balls % 6}`;
  }
}
