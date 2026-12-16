import { Injectable, inject, computed, signal, DestroyRef } from '@angular/core';
import { of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ApiService } from './api.service';
import { Player } from '../../models/player.model';
import { Team } from '../../models/team.model';

export const TEAM_CATEGORIES = {
  SENIOR: 'Senior Autonómica',
  JUNIOR: 'Junior U19',
  BASE: 'Minibasket',
} as const;

/** Grupos de categorías para las pestañas de /equipos.
 * Listas explícitas: ninguna categoría queda huérfana aunque
 * aparezcan equipos nuevos (p. ej. Senior Zonal). */
export const SENIOR_CATEGORIES: readonly string[] = ['Senior Autonómica', 'Senior Zonal'];
export const JUNIOR_CATEGORIES: readonly string[] = ['Júnior', 'Junior U19'];
export const BASE_CATEGORIES: readonly string[] = ['Cadete', 'Infantil', 'Alevín', 'Benjamín', 'Minibasket'];

@Injectable({ providedIn: 'root' })
export class PlayersService {
  private api = inject(ApiService);
  private destroyRef = inject(DestroyRef);

  private _players = signal<Player[]>([]);
  private _teams = signal<Team[]>([]);

  // `loaded` se marca al recibir la respuesta (aunque sea vacía o falle).
  private _loadedPlayers = signal(false);
  private _loadedTeams = signal(false);

  readonly players = this._players.asReadonly();
  readonly teams = this._teams.asReadonly();
  readonly loadedPlayers = this._loadedPlayers.asReadonly();
  readonly loadedTeams = this._loadedTeams.asReadonly();

  readonly seniorAutoTeam = computed(() =>
    this.teams().find(t => t.category === TEAM_CATEGORIES.SENIOR)
  );

  readonly juniorTeams = computed(() =>
    this.teams().filter(t => t.category === TEAM_CATEGORIES.JUNIOR)
  );

  readonly baseTeam = computed(() =>
    this.teams().find(t => t.category === TEAM_CATEGORIES.BASE)
  );

  getPlayersByTeam(teamId: number): Player[] {
    return this.players().filter(p => p.teamId === teamId);
  }

  loadPlayers(): void {
    this.api.get<Player[]>('players').pipe(
      catchError(() => of([] as Player[])),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(p => {
      this._players.set(p);
      this._loadedPlayers.set(true);
    });
  }

  loadTeams(): void {
    this.api.get<Team[]>('teams').pipe(
      catchError(() => of([] as Team[])),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(t => {
      this._teams.set(t);
      this._loadedTeams.set(true);
    });
  }
}
