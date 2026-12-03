import { HttpClient } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { API_BASE_URL } from '../../../../core/config/api.config';

@Component({
  selector: 'app-forgot-password',
  standalone: true,
  imports: [FormsModule, RouterLink],
  template: `
    <main class="reset-shell">
      <a class="brand" routerLink="/login"><span>C</span> CricketPulse</a>
      <section class="reset-card">
        <div class="icon">✉</div>
        @if (!submitted) {
          <p class="eyebrow">ACCOUNT RECOVERY</p>
          <h1>Forgot your password?</h1>
          <p class="intro">Enter the email address linked to your CricketPulse account. We’ll send you a secure reset link.</p>
          <form (ngSubmit)="submit()">
            <label for="email">Email address</label>
            <input id="email" name="email" type="email" [(ngModel)]="email"
              placeholder="you@example.com" autocomplete="email" required maxlength="255" />
            @if (error) { <p class="error" role="alert">{{ error }}</p> }
            <button type="submit" [disabled]="loading || !email.trim()">
              {{ loading ? 'Sending link…' : 'Send reset link' }} <span>→</span>
            </button>
          </form>
        } @else {
          <p class="eyebrow">CHECK YOUR INBOX</p>
          <h1>Check your email</h1>
          <p class="intro">If an account exists for <strong>{{ email }}</strong>, we’ve sent a password reset link. Check your inbox and spam folder.</p>
          <button type="button" class="secondary" (click)="submitted = false">Try another email</button>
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
    .icon{display:grid;place-items:center;width:48px;height:48px;border-radius:14px;background:#b8f45c18;color:#b8f45c;font-size:22px}
    .eyebrow{margin:25px 0 9px;color:#b8f45c;font-size:10px;font-weight:850;letter-spacing:1.7px}
    h1{margin:0;font-size:30px;letter-spacing:-1.2px}.intro{margin:12px 0 27px;color:#9bb3a7;font-size:13px;line-height:1.7}
    form{display:grid;gap:10px}label{color:#c7d8cf;font-size:11px;font-weight:750}
    input{box-sizing:border-box;width:100%;padding:14px;border:1px solid #ffffff24;border-radius:10px;background:#ffffff0b;color:#fff;font:inherit;outline:none}
    input:focus{border-color:#b8f45c;box-shadow:0 0 0 3px #b8f45c18}
    button{width:100%;margin-top:10px;padding:14px;border:0;border-radius:10px;background:#b8f45c;color:#10251e;font-weight:850;cursor:pointer}
    button:disabled{opacity:.55;cursor:not-allowed}button span{float:right;font-size:17px}
    .secondary{background:#ffffff10;color:#eaf5ee;border:1px solid #ffffff22}
    .error{margin:0;color:#ffaaa4;font-size:12px}.back{display:block;margin-top:23px;color:#b8f45c;text-align:center;text-decoration:none;font-size:12px;font-weight:750}
    @media(max-width:480px){.reset-card{padding:25px 21px}.brand{font-size:18px}}
  `],
})
export class ForgotPasswordComponent {
  private readonly http = inject(HttpClient);
  email = '';
  loading = false;
  submitted = false;
  error = '';

  submit(): void {
    const email = this.email.trim().toLowerCase();
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) {
      this.error = 'Enter a valid email address.';
      return;
    }
    this.error = '';
    this.loading = true;
    this.http.post(`${API_BASE_URL}/auth/forgot-password`, { email }).subscribe({
      next: () => { this.loading = false; this.submitted = true; },
      error: () => {
        this.loading = false;
        // Keep account existence private; network failures are the only visible failure.
        this.error = 'We could not reach the server. Please try again.';
      },
    });
  }
}
