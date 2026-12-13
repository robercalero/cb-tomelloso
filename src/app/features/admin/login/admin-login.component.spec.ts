import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AdminLoginComponent } from './admin-login.component';
import { AuthService } from '../../../core/services/auth.service';
import { KeepAliveService } from '../../../core/services/keep-alive.service';

describe('AdminLoginComponent', () => {
  function setup(returnUrl?: string) {
    const auth = {
      login: vi.fn().mockReturnValue(of({ accessToken: 'a', refreshToken: 'r', user: { id: 1 } })),
    };
    const keepAlive = { start: vi.fn() };
    const router = { navigateByUrl: vi.fn().mockResolvedValue(true) };
    const route = {
      snapshot: {
        queryParamMap: convertToParamMap(returnUrl ? { returnUrl } : {}),
      },
    };

    TestBed.configureTestingModule({
      imports: [AdminLoginComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: KeepAliveService, useValue: keepAlive },
        { provide: Router, useValue: router },
        { provide: ActivatedRoute, useValue: route },
      ],
    });

    const fixture = TestBed.createComponent(AdminLoginComponent);
    fixture.detectChanges();
    return { component: fixture.componentInstance, auth, keepAlive, router };
  }

  it('no envía si email o password están vacíos', () => {
    const { component, auth } = setup();
    component.login();
    expect(auth.login).not.toHaveBeenCalled();
  });

  it('inicia keepAlive y navega a returnUrl seguro tras login válido', () => {
    const { component, auth, keepAlive, router } = setup('/admin/pedidos');
    component.email.set('admin@test.local');
    component.password.set('Secreta123!');

    component.login();

    expect(auth.login).toHaveBeenCalledWith('admin@test.local', 'Secreta123!');
    expect(keepAlive.start).toHaveBeenCalledTimes(1);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/admin/pedidos');
    expect(component.loading()).toBe(false);
  });

  it('ignora returnUrl externo y redirige al dashboard por defecto', () => {
    const { component, router } = setup('https://evil.test');
    component.email.set('admin@test.local');
    component.password.set('Secreta123!');

    component.login();

    expect(router.navigateByUrl).toHaveBeenCalledWith('/admin/dashboard');
  });

  it('muestra mensaje de error del backend cuando las credenciales fallan', () => {
    const { component, auth, keepAlive } = setup();
    auth.login.mockReturnValue(throwError(() => ({ error: { message: 'Credenciales inválidas' } })));
    component.email.set('admin@test.local');
    component.password.set('mal');

    component.login();

    expect(component.error()).toBe('Credenciales inválidas');
    expect(component.loading()).toBe(false);
    expect(keepAlive.start).not.toHaveBeenCalled();
  });
});
