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

  it('updates the local test password and shows success state', () => {
    spyOn(http, 'post').and.returnValue(of({ message: 'updated' }));
    component.password = 'Local-Password-123';
    component.confirmPassword = 'Local-Password-123';

    component.submit();

    expect(http.post).toHaveBeenCalledWith(
      jasmine.any(String),
      { newPassword: 'Local-Password-123' },
    );
    expect(component.completed).toBeTrue();
    expect(component.loading).toBeFalse();
  });

  it('shows a local-profile hint when the recovery endpoint is unavailable', () => {
    spyOn(http, 'post').and.returnValue(throwError(() => ({ status: 404 })));
    component.password = 'Local-Password-123';
    component.confirmPassword = 'Local-Password-123';

    component.submit();

    expect(component.error).toContain('SPRING_PROFILES_ACTIVE=local');
    expect(component.loading).toBeFalse();
  });
});
