import { CommonModule } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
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
type CorrectionType = 'WIN' | 'TIE' | 'DRAW' | 'NO_RESULT' | 'ABANDONED';
interface CorrectionHistory {
  correctionId: string;
  previousVersion: number;
  newVersion: number;
  previousResult: string;
  correctedResult: string;
  reason: string;
  actor: string;
  createdAt: string;
}
interface CorrectionResponse {
  matchId: string;
  resultType: string;
  winningTeamId?: string;
  resultText: string;
  resultMargin: number;
  version: number;
}

@Component({
  selector: 'app-match-result',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <section class="result-page">
      @if (loading) {
        <section class="card loading" role="status">Loading match result…</section>
      } @else if (result) {
        <a class="back" [routerLink]="['/matches', result.matchId, 'overview']">← Back to match</a>
        <header class="hero card">
          <div><span class="eyebrow">CRICPULSE · MATCH RESULT</span><h1>{{ result.matchName }}</h1><p>{{ result.format }} · Match completed</p></div>
          <div class="trophy">🏆</div>
        </header>
        <section class="result-banner card">
          <span class="eyebrow">FINAL RESULT</span><h2>{{ result.resultText }}</h2>
          <span class="completed">MATCH COMPLETED</span>
        </section>
        <section class="scores">
          <article class="score-card card" [class.winner]="result.winningTeamId === result.firstInnings.teamId">
            <div class="team-head"><span>INNINGS 1</span>@if (result.winningTeamId === result.firstInnings.teamId) { <b>WINNER</b> }</div>
            <h2>{{ result.firstInnings.teamName }}</h2><div class="score">{{ result.firstInnings.runs }}<small>/{{ result.firstInnings.wickets }}</small></div>
            <div class="overs">{{ overs(result.firstInnings.legalBalls) }} OVERS</div>
          </article>
          <div class="vs">VS</div>
          <article class="score-card card" [class.winner]="result.winningTeamId === result.secondInnings.teamId">
            <div class="team-head"><span>INNINGS 2</span>@if (result.winningTeamId === result.secondInnings.teamId) { <b>WINNER</b> }</div>
            <h2>{{ result.secondInnings.teamName }}</h2><div class="score">{{ result.secondInnings.runs }}<small>/{{ result.secondInnings.wickets }}</small></div>
            <div class="overs">{{ overs(result.secondInnings.legalBalls) }} OVERS</div>
          </article>
        </section>
        <section class="card summary">
          <div><span>RESULT TYPE</span><strong>{{ result.resultType }}</strong></div>
          <div><span>STATUS</span><strong>{{ result.status }}</strong></div>
          <div><span>FIRST INNINGS</span><strong>{{ result.firstInnings.runs }}/{{ result.firstInnings.wickets }}</strong></div>
          <div><span>SECOND INNINGS</span><strong>{{ result.secondInnings.runs }}/{{ result.secondInnings.wickets }}</strong></div>
        </section>

        <section class="card correction">
          <div class="section-heading">
            <div><span class="eyebrow">OFFICIAL MATCH RECORD</span><h2>Result correction</h2><p>Corrections are recorded with the previous result, reason and responsible user.</p></div>
            <button type="button" class="secondary" (click)="toggleCorrection()">{{ correctionOpen ? 'Close editor' : 'Correct result' }}</button>
          </div>
          @if (notice) { <p class="notice" role="status">{{ notice }}</p> }
          @if (correctionOpen) {
            <form (ngSubmit)="submitCorrection()" #correctionForm="ngForm">
              <div class="form-grid">
                <label>Correct result type
                  <select name="resultType" [(ngModel)]="draft.resultType" (ngModelChange)="onResultTypeChange()" required>
                    <option value="WIN">Win</option><option value="TIE">Tie</option><option value="DRAW">Draw</option>
                    <option value="NO_RESULT">No result</option><option value="ABANDONED">Abandoned</option>
                  </select>
                </label>
                @if (draft.resultType === 'WIN') {
                  <label>Winning team
                    <select name="winningTeamId" [(ngModel)]="draft.winningTeamId" required>
                      <option [ngValue]="result.firstInnings.teamId">{{ result.firstInnings.teamName }}</option>
                      <option [ngValue]="result.secondInnings.teamId">{{ result.secondInnings.teamName }}</option>
                    </select>
                  </label>
                  <label>Winning margin
                    <input name="resultMargin" type="number" min="1" step="1" [(ngModel)]="draft.resultMargin" required />
                  </label>
                }
                <label class="wide">Corrected result text
                  <input name="resultText" maxlength="255" [(ngModel)]="draft.resultText" required />
                </label>
                <label class="wide">Reason for correction <span>(required, 10–500 characters)</span>
                  <textarea name="reason" rows="3" minlength="10" maxlength="500" [(ngModel)]="draft.reason" required></textarea>
                </label>
              </div>
              <div class="form-actions">
                <span>Result version {{ currentVersion }}</span>
                <button class="primary" type="submit" [disabled]="saving || correctionForm.invalid">{{ saving ? 'Saving…' : 'Save audited correction' }}</button>
              </div>
            </form>
          }
        </section>

        <section class="card history">
          <div class="section-heading"><div><span class="eyebrow">TRANSPARENCY</span><h2>Correction history</h2></div><span class="history-count">{{ history.length }} {{ history.length === 1 ? 'correction' : 'corrections' }}</span></div>
          @if (historyLoading) { <p class="muted">Loading correction history…</p> }
          @else if (history.length) {
            <ol class="timeline">
              @for (entry of history; track entry.correctionId) {
                <li>
                  <div class="history-top"><strong>Version {{ entry.previousVersion }} → {{ entry.newVersion }}</strong><time>{{ formatDate(entry.createdAt) }}</time></div>
                  <div class="history-results"><div><span>PREVIOUS</span><strong>{{ snapshotText(entry.previousResult) }}</strong></div><div><span>CORRECTED</span><strong>{{ snapshotText(entry.correctedResult) }}</strong></div></div>
                  <p class="reason"><b>Reason:</b> {{ entry.reason }}</p><p class="actor">Updated by {{ entry.actor }}</p>
                </li>
              }
            </ol>
          } @else { <p class="muted">No result corrections have been recorded for this match.</p> }
        </section>
        <div class="actions">
          <a [routerLink]="['/matches', result.matchId, 'overview']">Match Centre →</a>
          <a [routerLink]="['/matches', result.matchId, 'scorecard']">Full Scorecard →</a>
          <a [routerLink]="['/matches', result.matchId, 'statistics']">Match Statistics →</a>
        </div>
      } @else {
        <section class="card error"><span class="eyebrow">RESULT UNAVAILABLE</span><h1>Match result is not ready.</h1>
          <p>Both innings must be completed before the final result can be calculated.</p><a routerLink="/matches">Back to matches →</a>
        </section>
      }
    </section>
  `,
  styles: [`
    :host{display:block}.result-page{max-width:1180px;margin:auto;padding:38px 4vw 100px;color:#edf8f2}.card{border:1px solid #ffffff16;border-radius:24px;background:linear-gradient(180deg,#0f271ee8,#091712f7);box-shadow:0 18px 50px #0006}.back{display:inline-block;margin-bottom:18px;color:#91aa9d;text-decoration:none;font-size:12px}.back:hover{color:#b8f45c}.hero{display:flex;justify-content:space-between;align-items:center;padding:30px;margin-bottom:18px}.eyebrow{display:block;color:#789386;font-size:9px;font-weight:900;letter-spacing:2px}.hero h1{margin:9px 0 6px;font-size:clamp(34px,5vw,62px);line-height:.95;letter-spacing:-3px}.hero p,.section-heading p{margin:0;color:#91aa9d;font-size:12px}.trophy{width:70px;height:70px;border-radius:22px;display:grid;place-items:center;background:#b8f45c12;border:1px solid #b8f45c30;font-size:32px}.result-banner{padding:32px;text-align:center;border-color:#b8f45c30;background:linear-gradient(180deg,#b8f45c12,#091712f7)}.result-banner h2{margin:12px 0 16px;font-size:clamp(25px,4vw,44px);letter-spacing:-2px}.completed{display:inline-block;padding:8px 12px;border-radius:999px;background:#b8f45c;color:#10251e;font-size:9px;font-weight:950;letter-spacing:1.5px}.scores{display:grid;grid-template-columns:1fr auto 1fr;gap:16px;align-items:center;margin-top:18px}.score-card{padding:25px}.score-card.winner{border-color:#b8f45c55;box-shadow:0 18px 55px #b8f45c0c}.team-head{display:flex;justify-content:space-between;gap:8px;color:#789386;font-size:9px;font-weight:900;letter-spacing:1.5px}.team-head b{color:#b8f45c}.score-card h2{margin:12px 0 8px;font-size:22px}.score{font-size:76px;font-weight:950;line-height:.9;letter-spacing:-5px}.score small{font-size:.4em;color:#91aa9d;margin-left:5px;letter-spacing:-1px}.overs{margin-top:12px;color:#789386;font-size:10px;font-weight:900;letter-spacing:1.2px}.vs{width:48px;height:48px;border-radius:50%;display:grid;place-items:center;border:1px solid #b8f45c30;background:#b8f45c10;color:#b8f45c;font-size:10px;font-weight:950}.summary{display:grid;grid-template-columns:repeat(4,1fr);gap:1px;margin-top:18px;overflow:hidden}.summary div{padding:20px;background:#ffffff04}.summary span,.history-results span{display:block;color:#789386;font-size:8px;font-weight:900;letter-spacing:1.4px;margin-bottom:7px}.summary strong{font-size:15px}.correction,.history{padding:26px;margin-top:18px}.section-heading{display:flex;justify-content:space-between;align-items:center;gap:18px}.section-heading h2{margin:8px 0;font-size:24px;letter-spacing:-1px}.secondary,.primary{border:0;border-radius:11px;padding:12px 16px;font-size:11px;font-weight:900;cursor:pointer}.secondary{background:#b8f45c14;border:1px solid #b8f45c40;color:#c9ff71}.primary{background:#b8f45c;color:#10251e}.primary:disabled{opacity:.5;cursor:not-allowed}.form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin-top:24px}.form-grid label{display:grid;gap:8px;color:#c8d8d0;font-size:11px;font-weight:800}.form-grid label span{display:inline;color:#789386;font-weight:500}.form-grid input,.form-grid select,.form-grid textarea{width:100%;box-sizing:border-box;border:1px solid #ffffff20;border-radius:10px;padding:12px;background:#07140f;color:#edf8f2;font:inherit;min-height:42px}.form-grid textarea{resize:vertical}.form-grid .wide{grid-column:1/-1}.form-actions{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:18px;color:#91aa9d;font-size:10px}.notice{padding:12px 14px;margin:18px 0 0;border-radius:10px;background:#b8f45c12;border:1px solid #b8f45c35;color:#d5f7ad;font-size:12px}.history-count{color:#b8f45c;font-size:11px}.timeline{list-style:none;padding:0;margin:20px 0 0}.timeline li{padding:18px 0;border-top:1px solid #ffffff14}.history-top,.history-results{display:flex;justify-content:space-between;gap:20px}.history-top strong{font-size:12px}.history-top time,.actor,.muted{color:#789386;font-size:10px}.history-results{margin-top:14px}.history-results>div{flex:1;min-width:0}.history-results strong{font-size:12px;overflow-wrap:anywhere}.reason{font-size:11px;color:#c8d8d0;margin:14px 0 6px}.actor{margin:0}.actions{display:flex;justify-content:flex-end;gap:10px;margin-top:18px;flex-wrap:wrap}.actions a,.error a{padding:12px 16px;border-radius:11px;background:#b8f45c;color:#10251e;text-decoration:none;font-size:11px;font-weight:900}.loading,.error{padding:50px}.error h1{margin:10px 0}.error p{color:#91aa9d;margin-bottom:20px}@media(max-width:800px){.scores{grid-template-columns:1fr}.vs{justify-self:center}.summary{grid-template-columns:1fr 1fr}.hero{align-items:flex-start}.trophy{width:56px;height:56px;font-size:25px}}@media(max-width:600px){.result-page{padding:25px 16px 80px}.summary,.form-grid{grid-template-columns:1fr}.form-grid .wide{grid-column:auto}.section-heading,.form-actions,.history-top,.history-results{align-items:flex-start;flex-direction:column}.actions{flex-direction:column}.actions a{text-align:center}.correction,.history{padding:20px}}`
  ]
})
export class MatchResultComponent {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly api = 'http://localhost:8080/api/matches';
  loading = true;
  result: MatchResult | null = null;
  history: CorrectionHistory[] = [];
  historyLoading = false;
  correctionOpen = false;
  saving = false;
  notice = '';
  currentVersion = 0;
  draft = { resultType: 'WIN' as CorrectionType, winningTeamId: '', resultMargin: 1, resultText: '', reason: '' };

  constructor() { this.load(); }

  load(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) { this.loading = false; return; }
    this.loading = true;
    this.http.get<MatchResult>(`${this.api}/${id}/result`).subscribe({
      next: result => {
        this.result = result;
        this.loading = false;
        this.resetDraft();
        this.loadHistory(id);
      },
      error: () => { this.result = null; this.loading = false; }
    });
  }

  private loadHistory(id: string): void {
    this.historyLoading = true;
    this.http.get<CorrectionHistory[]>(`${this.api}/${id}/result/history`).subscribe({
      next: entries => {
        this.history = entries ?? [];
        this.currentVersion = this.history.reduce((version, item) => Math.max(version, item.newVersion), 0);
        this.historyLoading = false;
      },
      error: () => { this.history = []; this.currentVersion = 0; this.historyLoading = false; }
    });
  }

  toggleCorrection(): void {
    this.correctionOpen = !this.correctionOpen;
    this.notice = '';
    if (this.correctionOpen) this.resetDraft();
  }

  onResultTypeChange(): void {
    if (!this.result) return;
    if (this.draft.resultType === 'WIN') {
      this.draft.winningTeamId = this.result.winningTeamId ?? this.result.firstInnings.teamId;
      this.draft.resultMargin = Math.max(1, this.draft.resultMargin || 1);
      this.draft.resultText = '';
    } else {
      this.draft.winningTeamId = '';
      this.draft.resultMargin = 0;
      this.draft.resultText = this.draft.resultType === 'TIE' ? 'Match tied' :
        this.draft.resultType === 'DRAW' ? 'Match drawn' :
        this.draft.resultType === 'NO_RESULT' ? 'Match ended with no result' : 'Match abandoned';
    }
  }

  submitCorrection(): void {
    const id = this.result?.matchId;
    if (!id || this.saving || this.draft.reason.trim().length < 10 || !this.draft.resultText.trim()) return;
    this.saving = true;
    this.notice = '';
    const payload = {
      expectedVersion: this.currentVersion,
      resultType: this.draft.resultType,
      winningTeamId: this.draft.resultType === 'WIN' ? this.draft.winningTeamId : null,
      resultMargin: this.draft.resultType === 'WIN' ? Number(this.draft.resultMargin) : 0,
      resultText: this.draft.resultText.trim(),
      reason: this.draft.reason.trim()
    };
    this.http.patch<CorrectionResponse>(`${this.api}/${id}/result`, payload).subscribe({
      next: response => {
        this.saving = false;
        this.currentVersion = response.version;
        this.correctionOpen = false;
        this.notice = `Result corrected successfully. Audit version ${response.version} saved.`;
        this.load();
      },
      error: (error: HttpErrorResponse) => {
        this.saving = false;
        if (error.status === 409) {
          this.notice = 'This result was changed by someone else. Latest result and audit history have been reloaded; review them before trying again.';
          this.load();
        } else if (error.status === 403) {
          this.notice = 'You do not have permission to correct this match result.';
        } else {
          this.notice = error.error?.detail || error.error?.message || 'Could not save the correction. Check the result details and try again.';
        }
      }
    });
  }

  snapshotText(snapshot: string): string {
    try {
      const parsed = JSON.parse(snapshot) as { resultText?: string; resultType?: string };
      return parsed.resultText || parsed.resultType || 'Result unavailable';
    } catch { return snapshot || 'Result unavailable'; }
  }

  formatDate(value: string): string {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit'
    }).format(date);
  }

  resetDraft(): void {
    if (!this.result) return;
    this.draft = {
      resultType: 'WIN',
      winningTeamId: this.result.winningTeamId ?? this.result.firstInnings.teamId,
      resultMargin: 1,
      resultText: this.result.resultText,
      reason: ''
    };
  }

  overs(balls: number): string { return `${Math.floor(balls / 6)}.${balls % 6}`; }
}
