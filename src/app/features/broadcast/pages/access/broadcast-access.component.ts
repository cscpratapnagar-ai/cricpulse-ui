import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { API_BASE_URL } from '../../../../core/config/api.config';

interface BroadcastAccessStatus {
  matchId: string;
  permissionGranted: boolean;
  packageActive: boolean;
  allowed: boolean;
}

@Component({
  selector: 'app-broadcast-access',
  standalone: true,
  imports: [RouterLink],
  template: `
    <main class="access-page">
      <section class="access-card" aria-labelledby="access-title">
        <a class="brand" routerLink="/dashboard">◉ CricPulse</a>

        @if (loading) {
          <div class="loading-state" role="status">
            <span class="spinner" aria-hidden="true"></span>
            <h1>Checking broadcast access</h1>
            <p>Verifying your match permissions and tournament package.</p>
          </div>
        } @else if (status) {
          <div class="hero-icon" [class.ready]="status.allowed" aria-hidden="true">
            {{ status.allowed ? '✓' : '!' }}
          </div>
          <p class="eyebrow">BROADCAST ACCESS</p>
          <h1 id="access-title">
            {{ status.allowed ? 'You are ready to broadcast' : 'Broadcast access required' }}
          </h1>
          <p class="intro">
            @if (status.allowed) {
              All requirements are met. You can return to Broadcast Control and continue setup.
            } @else {
              You cannot start this broadcast yet. Review the requirements below and follow the
              suggested next step.
            }
          </p>

          <div class="requirements" aria-label="Broadcast access requirements">
            <div class="requirement">
              <span class="state-icon" [class.passed]="status.permissionGranted">
                {{ status.permissionGranted ? '✓' : '×' }}
              </span>
              <div class="requirement-copy">
                <strong>Broadcast permission</strong>
                <p>
                  {{ status.permissionGranted
                    ? 'Your account has permission for this match.'
                    : 'You are not a team owner, team manager or assigned STREAMER for this match.' }}
                </p>
              </div>
              <span class="state-label" [class.passed]="status.permissionGranted">
                {{ status.permissionGranted ? 'Granted' : 'Required' }}
              </span>
            </div>

            <div class="requirement">
              <span class="state-icon" [class.passed]="status.packageActive">
                {{ status.packageActive ? '✓' : '×' }}
              </span>
              <div class="requirement-copy">
                <strong>Broadcast Add-on</strong>
                <p>
                  {{ status.packageActive
                    ? 'BROADCAST_ADDON is active for this tournament.'
                    : 'The tournament does not have an active BROADCAST_ADDON.' }}
                </p>
              </div>
              <span class="state-label" [class.passed]="status.packageActive">
                {{ status.packageActive ? 'Active' : 'Inactive' }}
              </span>
            </div>
          </div>

          @if (!status.allowed) {
            <div class="next-step">
              <strong>What should you do?</strong>
              @if (!status.permissionGranted && !status.packageActive) {
                <p>Contact the tournament organizer. Ask them to assign you as a STREAMER and activate the Broadcast Add-on.</p>
              } @else if (!status.permissionGranted) {
                <p>Ask the tournament organizer or a team owner to assign you as the match STREAMER.</p>
              } @else {
                <p>Ask the tournament organizer to activate the Broadcast Add-on for this tournament.</p>
              }
              <p class="hint">After the organizer updates access, refresh this page to check again.</p>
            </div>
          } @else {
            <div class="next-step success">
              <strong>Everything is ready.</strong>
              <p>Your account permission and tournament package are both active.</p>
            </div>
          }

          <div class="actions">
            @if (status.allowed) {
              <a class="primary" [routerLink]="['/broadcast', matchId, 'control']">Open Broadcast Control</a>
            } @else {
              <button class="primary" type="button" (click)="checkAccess()">Check again</button>
            }
            <a class="secondary" routerLink="/matches">Back to matches</a>
          </div>
        } @else {
          <div class="hero-icon warning" aria-hidden="true">!</div>
          <p class="eyebrow">ACCESS DETAILS UNAVAILABLE</p>
          <h1 id="access-title">We could not verify this match</h1>
          <p class="intro">{{ errorMessage }}</p>
          <div class="next-step">
            <strong>What should you do?</strong>
            <p>Confirm that you are signed in with the correct account. If the problem continues, ask the tournament organizer to verify your match access.</p>
          </div>
          <div class="actions">
            <button class="primary" type="button" (click)="checkAccess()">Try again</button>
            <a class="secondary" routerLink="/matches">Back to matches</a>
          </div>
        }

        <p class="reference">Match reference: {{ matchId }}</p>
      </section>
    </main>
  `,
  styles: [`
    :host { display: block; min-height: 100%; }
    .access-page { min-height: calc(100vh - 72px); display: grid; place-items: center; padding: 36px 18px; background: radial-gradient(circle at 50% 0, color-mix(in srgb, var(--cp-accent) 10%, transparent), transparent 48%); }
    .access-card { width: min(100%, 680px); box-sizing: border-box; padding: clamp(22px, 5vw, 42px); border: 1px solid var(--cp-border); border-radius: 22px; background: var(--cp-surface); box-shadow: 0 24px 70px #00000012; }
    .brand { color: var(--cp-text); font-size: 17px; font-weight: 950; text-decoration: none; }
    .hero-icon { width: 52px; height: 52px; display: grid; place-items: center; margin-top: 38px; border-radius: 16px; background: #f59e0b20; color: #d97706; font-size: 27px; font-weight: 950; }
    .hero-icon.ready { background: #16a34a20; color: #16a34a; }
    .hero-icon.warning { margin-top: 38px; }
    .eyebrow { margin: 22px 0 8px; color: var(--cp-accent); font-size: 10px; font-weight: 950; letter-spacing: 1.7px; }
    h1 { margin: 0; color: var(--cp-text); font-size: clamp(25px, 4vw, 34px); line-height: 1.15; letter-spacing: -0.8px; }
    .intro { max-width: 560px; margin: 12px 0 24px; color: var(--cp-text-muted); font-size: 14px; line-height: 1.65; }
    .requirements { display: grid; gap: 10px; }
    .requirement { display: grid; grid-template-columns: 30px minmax(0, 1fr) auto; align-items: start; gap: 12px; padding: 16px; border: 1px solid var(--cp-border); border-radius: 13px; }
    .state-icon { width: 27px; height: 27px; display: grid; place-items: center; border-radius: 50%; background: #dc26261a; color: #dc2626; font-weight: 950; }
    .state-icon.passed { background: #16a34a1a; color: #16a34a; }
    .requirement-copy strong { color: var(--cp-text); font-size: 13px; }
    .requirement-copy p { margin: 5px 0 0; color: var(--cp-text-muted); font-size: 12px; line-height: 1.5; }
    .state-label { padding: 5px 8px; border-radius: 99px; background: #dc26261a; color: #dc2626; font-size: 10px; font-weight: 850; white-space: nowrap; }
    .state-label.passed { background: #16a34a1a; color: #16a34a; }
    .next-step { margin-top: 18px; padding: 16px; border: 1px solid color-mix(in srgb, #d97706 30%, var(--cp-border)); border-radius: 13px; background: color-mix(in srgb, #d97706 5%, var(--cp-surface)); }
    .next-step.success { border-color: color-mix(in srgb, #16a34a 30%, var(--cp-border)); background: color-mix(in srgb, #16a34a 5%, var(--cp-surface)); }
    .next-step strong { color: var(--cp-text); font-size: 13px; }
    .next-step p { margin: 6px 0 0; color: var(--cp-text-muted); font-size: 12px; line-height: 1.55; }
    .next-step .hint { font-size: 11px; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 22px; }
    .primary, .secondary { min-height: 42px; display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; padding: 0 16px; border: 0; border-radius: 10px; font: inherit; font-size: 12px; font-weight: 850; text-decoration: none; cursor: pointer; }
    .primary { background: var(--cp-accent); color: var(--cp-on-accent, #07130f); }
    .secondary { border: 1px solid var(--cp-border); background: transparent; color: var(--cp-text); }
    .loading-state { padding: 65px 0 45px; text-align: center; }
    .loading-state h1 { margin-top: 20px; font-size: 23px; }
    .loading-state p { color: var(--cp-text-muted); font-size: 13px; }
    .spinner { width: 28px; height: 28px; display: inline-block; border: 3px solid var(--cp-border); border-top-color: var(--cp-accent); border-radius: 50%; animation: spin .8s linear infinite; }
    .reference { margin: 24px 0 0; color: var(--cp-text-muted); font-size: 10px; overflow-wrap: anywhere; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @media (max-width: 520px) { .requirement { grid-template-columns: 28px minmax(0, 1fr); } .state-label { grid-column: 2; justify-self: start; } .actions { flex-direction: column; } .actions > * { width: 100%; } }
    @media (prefers-reduced-motion: reduce) { .spinner { animation: none; } }
  `],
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
          this.errorMessage =
            error instanceof HttpErrorResponse && error.status === 403
              ? 'Your account cannot view this match. Contact the tournament organizer and ask them to verify your match access.'
              : 'We could not load the access details because the service is temporarily unavailable. Please try again.';
        },
      });
  }
}
