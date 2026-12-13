import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { of, Subject, throwError } from 'rxjs';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from '../services/auth.service';
import { ToastService } from '../services/toast.service';

function setup() {
  const auth = {
    getAccessToken: vi.fn().mockReturnValue('token-viejo'),
    refreshToken: vi.fn().mockReturnValue(of({ accessToken: 'token-nuevo' })),
  };
  const toast = { error: vi.fn(), warning: vi.fn() };

  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(withInterceptors([authInterceptor])),
      provideHttpClientTesting(),
      { provide: AuthService, useValue: auth },
      { provide: ToastService, useValue: toast },
    ],
  });

  return {
    auth,
    toast,
    client: TestBed.inject(HttpClient),
    http: TestBed.inject(HttpTestingController),
  };
}

describe('authInterceptor', () => {
  it('añade el Bearer a las peticiones normales', () => {
    const { client, http } = setup();

    client.get('/api/v1/teams').subscribe();
    const req = http.expectOne('/api/v1/teams');
    expect(req.request.headers.get('Authorization')).toBe('Bearer token-viejo');
    req.flush([]);
  });

  it('no añade el Bearer a login ni refresh', () => {
    const { client, http } = setup();

    client.post('/api/v1/auth/login', {}).subscribe();
    const login = http.expectOne('/api/v1/auth/login');
    expect(login.request.headers.has('Authorization')).toBe(false);
    login.flush({});

    client.post('/api/v1/auth/refresh', {}).subscribe();
    const refresh = http.expectOne('/api/v1/auth/refresh');
    expect(refresh.request.headers.has('Authorization')).toBe(false);
    refresh.flush({});
  });

  it('muestra un aviso global en 403 y 429', () => {
    const { client, http, toast } = setup();

    client.get('/api/v1/admin/stats').subscribe({ error: () => {} });
    http.expectOne('/api/v1/admin/stats').flush({}, { status: 403, statusText: 'Forbidden' });
    expect(toast.error).toHaveBeenCalledWith('Sin permiso para esta acción.');

    client.get('/api/v1/contact').subscribe({ error: () => {} });
    http.expectOne('/api/v1/contact').flush({}, { status: 429, statusText: 'Too Many Requests' });
    expect(toast.warning).toHaveBeenCalled();
  });

  it('en 401 renueva el token y reintenta la petición con el nuevo', () => {
    const { client, http, auth } = setup();
    const received: unknown[] = [];

    client.get('/api/v1/me').subscribe(data => received.push(data));

    const first = http.expectOne('/api/v1/me');
    expect(first.request.headers.get('Authorization')).toBe('Bearer token-viejo');
    first.flush({}, { status: 401, statusText: 'Unauthorized' });

    const retried = http.expectOne('/api/v1/me');
    expect(retried.request.headers.get('Authorization')).toBe('Bearer token-nuevo');
    retried.flush({ id: 1 });

    expect(auth.refreshToken).toHaveBeenCalledTimes(1);
    expect(received).toEqual([{ id: 1 }]);
  });

  it('no reintenta peticiones no idempotentes (POST)', () => {
    const { client, http } = setup();
    let errored = false;

    client.post('/api/v1/shop/orders', {}).subscribe({ error: () => (errored = true) });
    const req = http.expectOne('/api/v1/shop/orders');
    req.flush({}, { status: 500, statusText: 'Server Error' });

    expect(errored).toBe(true);
    http.expectNone('/api/v1/shop/orders');
  });

  it('comparte un único refresh ante dos 401 concurrentes', () => {
    const { client, http, auth } = setup();
    const refresh$ = new Subject<{ accessToken: string }>();
    auth.refreshToken.mockReturnValue(refresh$);
    const res1: unknown[] = [];
    const res2: unknown[] = [];

    client.get('/api/v1/a').subscribe(d => res1.push(d));
    client.get('/api/v1/b').subscribe(d => res2.push(d));

    http.expectOne('/api/v1/a').flush({}, { status: 401, statusText: 'Unauthorized' });
    http.expectOne('/api/v1/b').flush({}, { status: 401, statusText: 'Unauthorized' });

    refresh$.next({ accessToken: 'token-nuevo' });
    refresh$.complete();

    const retryA = http.expectOne('/api/v1/a');
    const retryB = http.expectOne('/api/v1/b');
    expect(retryA.request.headers.get('Authorization')).toBe('Bearer token-nuevo');
    expect(retryB.request.headers.get('Authorization')).toBe('Bearer token-nuevo');
    retryA.flush({ ok: 'a' });
    retryB.flush({ ok: 'b' });

    expect(auth.refreshToken).toHaveBeenCalledTimes(1);
    expect(res1).toEqual([{ ok: 'a' }]);
    expect(res2).toEqual([{ ok: 'b' }]);
  });

  it('propaga el error si el refresh falla y aplica cooldown', () => {
    vi.useFakeTimers();
    try {
      const { client, http, auth } = setup();
      auth.refreshToken.mockReturnValue(throwError(() => new Error('sin refresh')));
      let errored = false;

      client.get('/api/v1/me').subscribe({ error: () => (errored = true) });
      http.expectOne('/api/v1/me').flush({}, { status: 401, statusText: 'Unauthorized' });
      expect(errored).toBe(true);

      // Durante el cooldown (30s) no intenta otro refresh ante un 401.
      let errored2 = false;
      client.get('/api/v1/me').subscribe({ error: () => (errored2 = true) });
      http.expectOne('/api/v1/me').flush({}, { status: 401, statusText: 'Unauthorized' });
      expect(errored2).toBe(true);
      expect(auth.refreshToken).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(31_000);
    } finally {
      vi.useRealTimers();
    }
  });
});
