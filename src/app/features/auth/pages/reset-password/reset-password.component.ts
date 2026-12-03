import { HttpClient } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { API_BASE_URL } from '../../../../core/config/api.config';

@Component({
  selector: 'app-reset-password',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './reset-password.component.html',
  styleUrl: './reset-password.component.scss',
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
