import { Injectable, inject, signal, isDevMode, PLATFORM_ID, DestroyRef } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { of, timer } from 'rxjs';
import { tap, retry, catchError } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ApiService } from './api.service';
import { Sponsor } from '../../models/sponsor.model';

const RETRY_DELAYS = [5000, 10000, 15000];
const CACHE_KEY = 'cbt_sponsors';

@Injectable({ providedIn: 'root' })
export class SponsorsService {
  private api = inject(ApiService);
  private platformId = inject(PLATFORM_ID);
  private destroyRef = inject(DestroyRef);

  private _sponsors = signal<Sponsor[]>([]);

  readonly sponsors = this._sponsors.asReadonly();

  loadSponsors(): void {
    const cached = this.loadFromCache();
    if (cached) {
      this._sponsors.set(cached);
    }

    const req$ = this.api.get<Sponsor[]>('sponsors');
    // En SSR no reintentar: 30 s de retries tumbarían el render del servidor.
    const withRetry$ = isPlatformBrowser(this.platformId)
      ? req$.pipe(retry({
          count: 3,
          delay: (_, retryCount) => timer(RETRY_DELAYS[retryCount - 1] ?? 15000),
        }))
      : req$;
    withRetry$.pipe(
      tap(s => this.saveToCache(s)),
      catchError(() => of(this._sponsors())),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(s => this._sponsors.set(s));
  }

  private loadFromCache(): Sponsor[] | null {
    try {
      if (!isPlatformBrowser(this.platformId)) return null;
      const raw = sessionStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as Sponsor[];
    } catch {
      return null;
    }
  }

  private saveToCache(sponsors: Sponsor[]): void {
    try {
      if (!isPlatformBrowser(this.platformId)) return;
      if (!isDevMode()) sessionStorage.setItem(CACHE_KEY, JSON.stringify(sponsors));
    } catch {
      // localStorage may be full
    }
  }
}
