import { Injectable, inject, computed, signal, DestroyRef } from '@angular/core';
import { of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ApiService } from './api.service';
import { Match } from '../../models/match.model';

@Injectable({ providedIn: 'root' })
export class MatchesService {
  private api = inject(ApiService);
  private destroyRef = inject(DestroyRef);

  private _matches = signal<Match[]>([]);
  private _upcomingMatches = signal<Match[]>([]);
  private _recentResults = signal<Match[]>([]);

  // `loaded` se marca al recibir la respuesta (aunque sea vacía o falle):
  // distingue "aún no ha llegado nada" de "la API respondió sin partidos".
  private _loadedMatches = signal(false);
  private _loadedUpcomingMatches = signal(false);
  private _loadedRecentResults = signal(false);

  readonly matches = this._matches.asReadonly();
  readonly upcomingMatches = this._upcomingMatches.asReadonly();
  readonly recentResults = this._recentResults.asReadonly();

  readonly loadedMatches = this._loadedMatches.asReadonly();
  readonly loadedUpcomingMatches = this._loadedUpcomingMatches.asReadonly();
  readonly loadedRecentResults = this._loadedRecentResults.asReadonly();

  readonly homeMatches = computed(() =>
    this.matches().filter(m => m.isHome)
  );

  readonly awayMatches = computed(() =>
    this.matches().filter(m => !m.isHome)
  );

  loadMatches(): void {
    this.api.get<Match[]>('matches').pipe(
      catchError(() => of([] as Match[])),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(m => {
      this._matches.set(m);
      this._loadedMatches.set(true);
    });
  }

  loadUpcomingMatches(): void {
    this.api.get<Match[]>('matches/upcoming').pipe(
      catchError(() => of([] as Match[])),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(m => {
      this._upcomingMatches.set(m);
      this._loadedUpcomingMatches.set(true);
    });
  }

  loadRecentResults(): void {
    this.api.get<Match[]>('matches/results').pipe(
      catchError(() => of([] as Match[])),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(m => {
      this._recentResults.set(m);
      this._loadedRecentResults.set(true);
    });
  }
}
