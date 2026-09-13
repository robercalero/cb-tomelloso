import { Injectable, inject, DestroyRef, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { interval, timer, of, Subscription } from 'rxjs';
import { switchMap, catchError, retry } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';

@Injectable({ providedIn: 'root' })
export class KeepAliveService {
  private http = inject(HttpClient);
  private authService = inject(AuthService);
  private destroyRef = inject(DestroyRef);
  private platformId = inject(PLATFORM_ID);
  private sub: Subscription | null = null;

  start() {
    // No arrancar en SSR: interval + window/localStorage no existen en servidor.
    if (!isPlatformBrowser(this.platformId)) return;
    if (!this.authService.getAccessToken()) return;
    if (this.sub && !this.sub.closed) return;
    this.sub = interval(300_000).pipe(
      takeUntilDestroyed(this.destroyRef),
      switchMap(() =>
        this.http.get(`${environment.apiUrl}/health`, { responseType: 'text' }).pipe(
          // Reintento acotado con backoff (antes: retryWhen infinito).
          retry({ count: 2, delay: (_error, retryCount) => timer(5_000 * retryCount) }),
          catchError(() => of(null)),
        ),
      ),
    ).subscribe();
    this.destroyRef.onDestroy(() => this.stop());
  }

  stop(): void {
    this.sub?.unsubscribe();
    this.sub = null;
  }
}
