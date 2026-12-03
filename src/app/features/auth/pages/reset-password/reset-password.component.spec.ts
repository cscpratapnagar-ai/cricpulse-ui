import { provideHttpClient } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

import { ResetPasswordComponent } from './reset-password.component';

// prettier-ignore
describe('ResetPasswordComponent', () => {
  let component: ResetPasswordComponent;
  let fixture: ComponentFixture<ResetPasswordComponent>;
  let http: any;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ResetPasswordComponent],
      providers: [
        provideHttpClient(),
        provideRouter([{ path: 'login', component: ResetPasswordComponent }]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ResetPasswordComponent);
    component = fixture.componentInstance;
    http = (component as any).http;
    component.account = {
      fullName: 'Local Admin',
      email: 'admin@example.test',
      role: 'ADMIN',
    };
    component.accountLoading = false;
  });

  it('loads the configured local account identity', () => {
    spyOn(http, 'get').and.returnValue(of({
      fullName: 'Local Admin',
      email: 'admin@example.test',
      role: 'ADMIN',
    }));

    component.ngOnInit();

    expect(component.account?.fullName).toBe('Local Admin');
    expect(component.account?.email).toBe('admin@example.test');
    expect(component.account?.role).toBe('ADMIN');
  });

  it('rejects passwords shorter than 12 characters', () => {
    component.password = 'short-pass';
    component.confirmPassword = 'short-pass';

    component.submit();

    expect(component.error).toContain('12 and 72');
    expect(component.loading).toBeFalse();
  });

  it('rejects mismatched password confirmation', () => {
    component.password = 'Local-Password-123';
    component.confirmPassword = 'Different-Password-123';

    component.submit();

    expect(component.error).toBe('The passwords do not match.');
    expect(http.post).toBeDefined();
  });

  it('does not submit until the local account identity is verified', () => {
    component.account = null;
    component.password = 'Local-Password-123';
    component.confirmPassword = 'Local-Password-123';

    component.submit();

    expect(component.error).toContain('could not be verified');
    expect(component.loading).toBeFalse();
  });

  it('updates the local test password and clears sensitive fields', () => {
    spyOn(http, 'post').and.returnValue(of({ message: 'updated' }));
    component.password = 'Local-Password-123';
    component.confirmPassword = 'Local-Password-123';

    component.submit();

    expect(http.post).toHaveBeenCalledWith(
      jasmine.any(String),
      { newPassword: 'Local-Password-123' },
    );
    expect(component.completed).toBeTrue();
    expect(component.password).toBe('');
    expect(component.confirmPassword).toBe('');
    expect(component.loading).toBeFalse();
  });

  it('shows a useful message when the local account has not been seeded', () => {
    spyOn(http, 'post').and.returnValue(throwError(() => ({
      status: 404,
      error: { detail: 'The configured local test account has not been seeded.' },
    })));
    component.password = 'Local-Password-123';
    component.confirmPassword = 'Local-Password-123';

    component.submit();

    expect(component.error).toContain('has not been seeded');
    expect(component.loading).toBeFalse();
  });

  it('rejects passwords exceeding the BCrypt UTF-8 byte limit', () => {
    component.password = 'é'.repeat(37);
    component.confirmPassword = component.password;

    component.submit();

    expect(component.error).toContain('72 UTF-8 bytes');
  });

  it('calculates a strong password rating for long mixed passwords', () => {
    component.password = 'MixedCase123!';
    expect(component.passwordStrength).toBe('strong');
  });
});
