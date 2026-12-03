import { HttpClient } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { API_BASE_URL } from '../../../../core/config/api.config';

// prettier-ignore
@Component({
  selector: 'app-reset-password',
  standalone: true,
  imports: [FormsModule, RouterLink],
  template: `
    <main class="reset-shell">
      <a class="brand" routerLink="/login"><span>C</span> CricketPulse</a>
      <section class="reset-card">
        <div class="icon">⌑</div>
        <p class="eyebrow">LOCAL TEST ACCOUNT</p>
        <h1>Set a new password</h1>
        @if (completed) {
          <p class="intro success">Your local test account password has been updated. Sign in again using your new password.</p>
          <a class="action-link" routerLink="/login">Continue to sign in</a>
        } @else {
          <p class="intro">This recovery page is available only when the backend runs with the <strong>local</strong> Spring profile. Use a strong password with at least 12 characters.</p>
          <form (ngSubmit)="submit()">
            <label for="password">New password</label>
            <input id="password" name="password" type="password" [(ngModel)]="password"
              autocomplete="new-password" minlength="12" maxlength="72" required />
            <label for="confirm">Confirm new password</label>
            <input id="confirm" name="confirm" type="password" [(ngModel)]="confirmPassword"
              autocomplete="new-password" minlength="12" maxlength="72" required />
            @if (error) { <p class="error" role="alert">{{ error }}</p> }
            <button type="submit" [disabled]="loading || password.length < 12 || !confirmPassword">
              {{ loading ? 'Updating password…' : 'Update password' }} <span>→</span>
            </button>
          </form>
        }
        <a class="back" routerLink="/login">← Back to sign in</a>
      </section>
    </main>
  `,
  styles: [`
    :host{display:block;min-height:100vh;background:#071810;color:#edf8f2;font-family:Inter,system-ui,sans-serif}
    .reset-shell{box-sizing:border-box;min-height:100vh;padding:30px 20px;display:flex;flex-direction:column;align-items:center;background:radial-gradient(circle at 50% 0,#164b38,transparent 45%)}
    .brand{align-self:flex-start;color:#f3fbf6;text-decoration:none;font-size:20px;font-weight:850}.brand span{display:inline-grid;place-items:center;width:30px;height:30px;margin-right:8px;border-radius:9px;background:#b8f45c;color:#10251e}
    .reset-card{box-sizing:border-box;width:min(440px,100%);margin:auto;padding:38px;border:1px solid #ffffff20;border-radius:22px;background:#0c2119e8;box-shadow:0 25px 70px #0007}
    .icon{display:grid;place-items:center;width:48px;height:48px;border-radius:14px;background:#b8f45c18;color:#b8f45c;font-size:24px}
    .eyebrow{margin:25px 0 9px;color:#b8f45c;font-size:10px;font-weight:850;letter-spacing:1.7px}
    h1{margin:0;font-size:30px;letter-spacing:-1.2px}.intro{margin:12px 0 27px;color:#9bb3a7;font-size:13px;line-height:1.7}.success{color:#b8f45c}
    form{display:grid;gap:10px}label{margin-top:5px;color:#c7d8cf;font-size:11px;font-weight:750}
    input{box-sizing:border-box;width:100%;padding:14px;border:1px solid #ffffff24;border-radius:10px;background:#ffffff0b;color:#fff;font:inherit;outline:none}
    input:focus{border-color:#b8f45c;box-shadow:0 0 0 3px #b8f45c18}
    button,.action-link{display:block;width:100%;box-sizing:border-box;margin-top:12px;padding:14px;border:0;border-radius:10px;background:#b8f45c;color:#10251e;text-align:center;text-decoration:none;font-weight:850;cursor:pointer}
    button:disabled{opacity:.55;cursor:not-allowed}button span{float:right;font-size:17px}.error{margin:0;color:#ffaaa4;font-size:12px}
    .back{display:block;margin-top:23px;color:#b8f45c;text-align:center;text-decoration:none;font-size:12px;font-weight:750}
    @media(max-width:480px){.reset-card{padding:25px 21px}.brand{font-size:18px}}
  `],
})
export class ResetPasswordComponent {
  private readonly http = inject(HttpClient);
  password = '';
  confirmPassword = '';
  loading = false;
  completed = false;
  error = '';

  submit(): void {
    this.error = '';
    if (this.password.length < 12 || this.password.length > 72) {
      this.error = 'Password must be between 12 and 72 characters.';
      return;
    }
    if (this.password !== this.confirmPassword) {
      this.error = 'The passwords do not match.';
      return;
    }

    this.loading = true;
    this.http
      .post(`${API_BASE_URL}/auth/local-password`, {
        newPassword: this.password,
      })
      .subscribe({
        next: () => {
          this.loading = false;
          this.completed = true;
        },
        error: (response) => {
          this.loading = false;
          if (response.status === 404) {
            this.error =
              'Local password recovery is unavailable. Start the backend with SPRING_PROFILES_ACTIVE=local.';
          } else if (response.status === 400) {
            this.error =
              response.error?.message || 'Password must contain between 12 and 72 characters.';
          } else {
            this.error =
              'We could not update the local test account password. Check that the local account has been seeded.';
          }
        },
      });
  }
}
