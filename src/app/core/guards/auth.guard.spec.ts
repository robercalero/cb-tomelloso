import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot } from '@angular/router';
import { firstValueFrom, isObservable, of } from 'rxjs';
import { authGuard } from './auth.guard';
import { AuthService } from '../services/auth.service';

interface AuthMock {
  isLoggedIn: ReturnType<typeof vi.fn>;
  isTokenExpired: ReturnType<typeof vi.fn>;
  currentUser: ReturnType<typeof vi.fn>;
  ensureUserLoaded: ReturnType<typeof vi.fn>;
  refreshToken: ReturnType<typeof vi.fn>;
}

function setup(roles?: string[]) {
  const auth: AuthMock = {
    isLoggedIn: vi.fn(),
    isTokenExpired: vi.fn(),
    currentUser: vi.fn().mockReturnValue(null),
    ensureUserLoaded: vi.fn().mockReturnValue(of(null)),
    refreshToken: vi.fn().mockReturnValue(of(null)),
  };
  const router = { navigate: vi.fn().mockResolvedValue(true) };

  TestBed.configureTestingModule({
    providers: [
      { provide: AuthService, useValue: auth },
      { provide: Router, useValue: router },
    ],
  });

  const route = { data: roles ? { roles } : {} } as unknown as ActivatedRouteSnapshot;
  const state = { url: '/admin/pedidos' } as RouterStateSnapshot;

  const run = async (): Promise<boolean> => {
    const result = TestBed.runInInjectionContext(() => authGuard(route, state)) as boolean | import('rxjs').Observable<boolean>;
    return isObservable(result) ? firstValueFrom(result) : result;
  };

  return { auth, router, run };
}

describe('authGuard', () => {
  it('redirige al login cuando no hay sesión', async () => {
    const { auth, router, run } = setup(['admin']);
    auth.isLoggedIn.mockReturnValue(false);

    await expect(run()).resolves.toBe(false);
    expect(router.navigate).toHaveBeenCalledWith(['/admin/login'], {
      queryParams: { returnUrl: 'admin/pedidos' },
    });
  });

  it('permite el acceso con token válido y rol autorizado', async () => {
    const { auth, router, run } = setup(['admin', 'editor']);
    auth.isLoggedIn.mockReturnValue(true);
    auth.isTokenExpired.mockReturnValue(false);
    auth.currentUser.mockReturnValue({ role: 'editor' });

    await expect(run()).resolves.toBe(true);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('expulsa a la home si el rol no está autorizado', async () => {
    const { auth, router, run } = setup(['admin', 'editor']);
    auth.isLoggedIn.mockReturnValue(true);
    auth.isTokenExpired.mockReturnValue(false);
    auth.currentUser.mockReturnValue({ role: 'visitante' });

    await expect(run()).resolves.toBe(false);
    expect(router.navigate).toHaveBeenCalledWith(['/']);
  });

  it('carga el usuario una vez si hay token pero aún no hay currentUser', async () => {
    const { auth, run } = setup(['admin']);
    auth.isLoggedIn.mockReturnValue(true);
    auth.isTokenExpired.mockReturnValue(false);
    auth.ensureUserLoaded.mockReturnValue(of({ role: 'admin' }));

    await expect(run()).resolves.toBe(true);
    expect(auth.ensureUserLoaded).toHaveBeenCalledTimes(1);
  });

  it('renueva un token caducado antes de expulsar', async () => {
    const { auth, run } = setup(['admin']);
    auth.isLoggedIn.mockReturnValue(true);
    auth.isTokenExpired.mockReturnValue(true);
    auth.refreshToken.mockReturnValue(of({ accessToken: 'nuevo' }));
    auth.ensureUserLoaded.mockReturnValue(of({ role: 'admin' }));

    await expect(run()).resolves.toBe(true);
    expect(auth.refreshToken).toHaveBeenCalledTimes(1);
  });

  it('va al login si el refresh falla', async () => {
    const { auth, router, run } = setup(['admin']);
    auth.isLoggedIn.mockReturnValue(true);
    auth.isTokenExpired.mockReturnValue(true);
    auth.refreshToken.mockReturnValue(of(null));

    await expect(run()).resolves.toBe(false);
    expect(router.navigate).toHaveBeenCalledWith(['/admin/login'], {
      queryParams: { returnUrl: 'admin/pedidos' },
    });
  });

  it('redirige al login si ensureUserLoaded devuelve null', async () => {
    const { auth, router, run } = setup(['admin']);
    auth.isLoggedIn.mockReturnValue(true);
    auth.isTokenExpired.mockReturnValue(false);
    auth.ensureUserLoaded.mockReturnValue(of(null));

    await expect(run()).resolves.toBe(false);
    expect(router.navigate).toHaveBeenCalledWith(['/admin/login'], {
      queryParams: { returnUrl: 'admin/pedidos' },
    });
  });

  it('permite cualquier usuario autenticado si la ruta no restringe roles', async () => {
    const { auth, run } = setup(undefined);
    auth.isLoggedIn.mockReturnValue(true);
    auth.isTokenExpired.mockReturnValue(false);
    auth.ensureUserLoaded.mockReturnValue(of({ role: 'visitante' }));

    await expect(run()).resolves.toBe(true);
  });
});
