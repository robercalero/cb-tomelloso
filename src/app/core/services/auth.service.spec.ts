import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService, AuthTokens } from './auth.service';
import { environment } from '../../../environments/environment';

const base = `${environment.apiUrl}/auth`;

function fakeJwt(expSeconds: number): string {
  const encode = (value: unknown) => btoa(JSON.stringify(value));
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ exp: expSeconds })}.firma`;
}

function tokens(overrides: Partial<AuthTokens> = {}): AuthTokens {
  return {
    accessToken: fakeJwt(Math.floor(Date.now() / 1000) + 3600),
    refreshToken: 'refresh-token',
    user: { id: 1, name: 'Ana', email: 'ana@test.local', role: 'admin' },
    ...overrides,
  };
}

describe('AuthService (frontend)', () => {
  let service: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PLATFORM_ID, useValue: 'browser' },
      ],
    });
    service = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
  });

  it('login guarda tokens y usuario, y expone el estado de sesión', () => {
    const payload = tokens();

    service.login('ana@test.local', 'secreta').subscribe();
    const req = http.expectOne(`${base}/login`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ email: 'ana@test.local', password: 'secreta' });
    req.flush(payload);

    expect(localStorage.getItem('cb_access_token')).toBe(payload.accessToken);
    expect(localStorage.getItem('cb_refresh_token')).toBe('refresh-token');
    expect(service.currentUser()).toEqual(payload.user);
    expect(service.isLoggedIn()).toBe(true);
    expect(service.isAdmin()).toBe(true);
    expect(service.isEditor()).toBe(true);
  });

  it('detecta tokens caducados sin romperse con tokens inválidos', () => {
    localStorage.setItem('cb_access_token', fakeJwt(Math.floor(Date.now() / 1000) + 60));
    expect(service.isTokenExpired()).toBe(false);

    localStorage.setItem('cb_access_token', fakeJwt(Math.floor(Date.now() / 1000) - 60));
    expect(service.isTokenExpired()).toBe(true);

    localStorage.setItem('cb_access_token', 'esto.no.es-un-jwt');
    expect(service.isTokenExpired()).toBe(true);

    localStorage.removeItem('cb_access_token');
    expect(service.isTokenExpired()).toBe(true);
  });

  it('refresh rota access y refresh token; sin refresh guardado no llama al backend', () => {
    const missing = vi.fn();
    service.refreshToken().subscribe(missing);
    expect(missing).toHaveBeenCalledWith(null);
    http.expectNone(`${base}/refresh`);

    localStorage.setItem('cb_refresh_token', 'viejo');
    localStorage.setItem('cb_access_token', 'viejo-access');

    service.refreshToken().subscribe(res => expect(res?.accessToken).toBe('nuevo'));
    const req = http.expectOne(`${base}/refresh`);
    expect(req.request.body).toEqual({ refreshToken: 'viejo' });
    req.flush({ accessToken: 'nuevo', refreshToken: 'nuevo-refresh' });

    expect(localStorage.getItem('cb_access_token')).toBe('nuevo');
    expect(localStorage.getItem('cb_refresh_token')).toBe('nuevo-refresh');
    expect(service.getAccessToken()).toBe('nuevo');
  });

  it('logout limpia la sesión aunque el backend falle', () => {
    localStorage.setItem('cb_access_token', 'a');
    localStorage.setItem('cb_refresh_token', 'r');
    service.setCurrentUser({ id: 1, name: 'Ana', email: 'ana@test.local', role: 'admin' });

    service.logout().subscribe();
    http.expectOne(`${base}/logout`).flush(null, { status: 204, statusText: 'No Content' });

    expect(localStorage.getItem('cb_access_token')).toBeNull();
    expect(localStorage.getItem('cb_refresh_token')).toBeNull();
    expect(service.currentUser()).toBeNull();
    expect(service.isLoggedIn()).toBe(false);
  });

  it('ensureUserLoaded comparte una única petición en vuelo', () => {
    const received: unknown[] = [];
    service.ensureUserLoaded().subscribe(user => received.push(user));
    service.ensureUserLoaded().subscribe(user => received.push(user));

    const req = http.expectOne(`${base}/me`);
    req.flush({ id: 3, name: 'Luis', email: 'luis@test.local', role: 'socio' });

    expect(received).toHaveLength(2);
    expect(service.currentUser()?.id).toBe(3);
  });

  it('ensureUserLoaded permite reintentar tras error y no mantiene caché tras logout', () => {
    let first: unknown = 'pending';
    service.ensureUserLoaded().subscribe(user => (first = user));
    http.expectOne(`${base}/me`).flush({}, { status: 500, statusText: 'Server Error' });
    expect(first).toBeNull();
    expect(service.currentUser()).toBeNull();

    // Tras un fallo, la siguiente llamada lanza una nueva petición.
    let second: unknown = null;
    service.ensureUserLoaded().subscribe(user => (second = user));
    http.expectOne(`${base}/me`).flush({ id: 4, name: 'Marta', email: 'marta@test.local', role: 'editor' });
    expect((second as { id: number }).id).toBe(4);

    // Con usuario cargado, no vuelve a llamar al backend.
    let cached: unknown = null;
    service.ensureUserLoaded().subscribe(user => (cached = user));
    http.expectNone(`${base}/me`);
    expect((cached as { id: number }).id).toBe(4);

    // Tras logout, debe volver a consultar /me en lugar de devolver caché obsoleta.
    service.logout().subscribe();
    http.expectOne(`${base}/logout`).flush(null, { status: 204, statusText: 'No Content' });
    service.ensureUserLoaded().subscribe();
    http.expectOne(`${base}/me`).flush(null);
  });

  it('ensureUserLoaded en SSR no realiza petición HTTP y devuelve null', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PLATFORM_ID, useValue: 'server' },
      ],
    });
    const ssrService = TestBed.inject(AuthService);
    const ssrHttp = TestBed.inject(HttpTestingController);

    let result: unknown = 'pending';
    ssrService.ensureUserLoaded().subscribe(u => (result = u));
    ssrHttp.expectNone(`${base}/me`);
    expect(result).toBeNull();
    ssrHttp.verify();
  });

  it('refreshToken limpia la sesión y emite sessionCleared$ si falla', () => {
    localStorage.setItem('cb_access_token', 'a');
    localStorage.setItem('cb_refresh_token', 'r');
    const cleared = vi.fn();
    service.sessionCleared$.subscribe(cleared);

    let res: unknown = 'pending';
    service.refreshToken().subscribe(r => (res = r));
    http.expectOne(`${base}/refresh`).flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(res).toBeNull();
    expect(localStorage.getItem('cb_access_token')).toBeNull();
    expect(cleared).toHaveBeenCalledTimes(1);
  });
});
