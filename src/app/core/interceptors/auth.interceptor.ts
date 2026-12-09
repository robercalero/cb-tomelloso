import { HttpInterceptorFn, HttpRequest, HttpHandlerFn, HttpErrorResponse, HttpEvent } from '@angular/common/http';
import { inject } from '@angular/core';
import { BehaviorSubject, Observable, catchError, filter, retry, switchMap, take, throwError, timer } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { ToastService } from '../services/toast.service';

const REFRESH_COOLDOWN = 30_000;

function createRefreshState() {
  let isRefreshing = false;
  // Solo limita reintentos tras un FALLO (no tras éxito): evita bloquear
  // la recuperación cuando el token ya se renovó correctamente.
  let lastRefreshFailure = 0;
  const refreshQueue$ = new BehaviorSubject<{ accessToken: string | null } | null>(null);
  return { isRefreshing, lastRefreshFailure, refreshQueue$ };
}

const refreshState = createRefreshState();

export const authInterceptor: HttpInterceptorFn = (
  req: HttpRequest<unknown>,
  next: HttpHandlerFn,
): Observable<HttpEvent<unknown>> => {
  const authService = inject(AuthService);
  const toast = inject(ToastService);
  const token = authService.getAccessToken();

  const skipPaths = ['/auth/refresh', '/auth/login'];
  const isAuthRequest = skipPaths.some(p => req.url.endsWith(p));
  if (isAuthRequest) {
    return next(req);
  }

  const authReq = token
    ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } })
    : req;

  return next(authReq).pipe(
    retry({
      count: 3,
      delay: (error: HttpErrorResponse, retryCount: number) => {
        // Solo reintentar GET idempotentes: un POST reintentado
        // duplicaría pedidos, pagos o mensajes.
        if (req.method !== 'GET') throw error;
        const retryable = error instanceof HttpErrorResponse && (error.status === 0 || error.status >= 500);
        if (!retryable) throw error;
        return timer(Math.min(1000 * Math.pow(2, retryCount - 1), 5000));
      },
    }),
    catchError((error: HttpErrorResponse) => {
      // UX para errores globales: en vez de listas vacías silenciosas.
      if (error.status === 403) {
        toast.error('Sin permiso para esta acción.');
      } else if (error.status === 429) {
        toast.warning('Demasiados intentos. Espera un minuto e inténtalo de nuevo.');
      }
      if (error.status === 401 && token) {
        const now = Date.now();
        if (now - refreshState.lastRefreshFailure < REFRESH_COOLDOWN) {
          return throwError(() => error);
        }
        if (!refreshState.isRefreshing) {
          refreshState.isRefreshing = true;
          refreshState.refreshQueue$.next(null);

          return authService.refreshToken().pipe(
            switchMap((res) => {
              refreshState.isRefreshing = false;
              refreshState.refreshQueue$.next({ accessToken: res?.accessToken ?? null });
              if (!res) {
                refreshState.lastRefreshFailure = Date.now();
                return throwError(() => error);
              }
              refreshState.lastRefreshFailure = 0;
              const retryReq = req.clone({
                setHeaders: { Authorization: `Bearer ${res.accessToken}` },
              });
              return next(retryReq);
            }),
            catchError((refreshError) => {
              refreshState.isRefreshing = false;
              refreshState.lastRefreshFailure = Date.now();
              refreshState.refreshQueue$.next({ accessToken: null });
              return throwError(() => refreshError);
            }),
          );
        } else {
          return refreshState.refreshQueue$.pipe(
            filter((data) => data !== null),
            take(1),
            switchMap((data) => {
              if (!data?.accessToken) {
                return throwError(() => error);
              }
              const retryReq = req.clone({
                setHeaders: { Authorization: `Bearer ${data.accessToken}` },
              });
              return next(retryReq);
            }),
          );
        }
      }
      return throwError(() => error);
    }),
  );
};
