import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { API_BASE_URL } from '../../../../core/config/api.config';

interface LocalAccount {
  fullName: string;
  email: string;
  role: string;
}

// prettier-ignore
@Component({
  selector: 'app-reset-password',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './reset-password.component.html',
  styleUrl: './reset-password.component.scss',
})
export class ResetPasswordComponent implements OnInit {
  private readonly http = inject(HttpClient);

  account: LocalAccount | null = null;
  accountLoading = true;
  accountError = '';
  password = '';
  confirmPassword = '';
  loading = false;
  completed = false;
  error = '';
  showPassword = false;
  showConfirmPassword = false;

  ngOnInit(): void {
    this.loadAccount();
  }

  retryAccountCheck(): void {
    this.loadAccount();
  }

  private loadAccount(): void {
    this.accountLoading = true;
    this.accountError = '';
    this.http.get<LocalAccount>(`${API_BASE_URL}/auth/local-account`).subscribe({
      next: (account) => {
        this.account = account;
        this.accountLoading = false;
      },
      error: (response: HttpErrorResponse) => {
        this.accountLoading = false;
        if (response.status === 404) {
          this.accountError =
            response.error?.detail ||
            [
              'Local recovery is unavailable or the configured local test account',
              'has not been seeded.',
            ].join(' ');
        } else if (response.status === 0) {
          this.accountError =
            'Cannot connect to the backend. Check that the local backend is running.';
        } else {
          this.accountError =
            response.error?.detail || 'Unable to load the local test account.';
        }
      },
    });
  }

  get passwordStrength(): 'empty' | 'weak' | 'fair' | 'strong' {
    if (!this.password) return 'empty';
    let score = 0;
    if (this.password.length >= 12) score++;
    if (/[a-z]/.test(this.password) && /[A-Z]/.test(this.password)) score++;
    if (/\d/.test(this.password)) score++;
    if (/[^A-Za-z0-9]/.test(this.password)) score++;
    if (score >= 4) return 'strong';
    if (score >= 2) return 'fair';
    return 'weak';
  }

  submit(): void {
    this.error = '';

    if (!this.account) {
      this.error = [
        'The local test account could not be verified. Reload this page',
        'after starting the local backend.',
      ].join(' ');
      return;
    }

    if (this.password.length < 12 || this.password.length > 72) {
      this.error = 'Password must be between 12 and 72 characters.';
      return;
    }

    if (new TextEncoder().encode(this.password).length > 72) {
      this.error = 'Password must not exceed 72 UTF-8 bytes.';
      return;
    }

    if (this.password !== this.confirmPassword) {
      this.error = 'The passwords do not match.';
      return;
    }

    this.loading = true;
    this.http
      .post<{ message: string }>(`${API_BASE_URL}/auth/local-password`, {
        newPassword: this.password,
      })
      .subscribe({
        next: () => {
          this.loading = false;
          this.completed = true;
          this.password = '';
          this.confirmPassword = '';
        },
        error: (response: HttpErrorResponse) => {
          this.loading = false;
          const detail = response.error?.detail || response.error?.message;
          if (detail) {
            this.error = detail;
          } else if (response.status === 0) {
            this.error =
              'Cannot connect to the backend. Check that the local backend is running.';
          } else if (response.status === 404) {
            this.error = [
              'The configured local test account has not been seeded, or the backend',
              'is not using the local profile.',
            ].join(' ');
          } else if (response.status === 400) {
            this.error = 'Password does not meet the local password requirements.';
          } else if (response.status === 409) {
            this.error = 'The password was not changed. Reload the page and try again.';
          } else {
            this.error =
              'We could not update the local test account password. Check the backend logs.';
          }
        },
      });
  }
}
