import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Meta, Title } from '@angular/platform-browser';
import { AgendaComponent } from './agenda.component';
import { MatchesService } from '../../core/services/matches.service';
import { Match } from '../../models/match.model';

const match: Match = {
  id: 1,
  teamId: 1,
  homeTeam: 'CB Tomelloso',
  awayTeam: 'Rival',
  matchDate: '2026-12-20',
  matchTime: '18:00',
  competition: 'Senior Autonómica',
  venue: 'Pabellón',
  isHome: true,
  status: 'scheduled',
};

function setup(initial: { upcoming: Match[]; results: Match[]; all: Match[] }, loaded = true) {
  const upcomingMatches = signal<Match[]>(initial.upcoming);
  const recentResults = signal<Match[]>(initial.results);
  const matches = signal<Match[]>(initial.all);
  const loadedUpcomingMatches = signal(loaded);
  const loadedRecentResults = signal(loaded);
  const loadedMatches = signal(loaded);
  const matchesService = {
    upcomingMatches,
    recentResults,
    matches,
    loadedUpcomingMatches,
    loadedRecentResults,
    loadedMatches,
    loadMatches: vi.fn(),
    loadUpcomingMatches: vi.fn(),
    loadRecentResults: vi.fn(),
  };

  TestBed.configureTestingModule({
    imports: [AgendaComponent],
    providers: [
      provideNoopAnimations(),
      { provide: MatchesService, useValue: matchesService },
      { provide: Title, useValue: { setTitle: vi.fn() } },
      { provide: Meta, useValue: { updateTag: vi.fn() } },
      { provide: PLATFORM_ID, useValue: 'server' },
    ],
  });

  const fixture = TestBed.createComponent(AgendaComponent);
  fixture.detectChanges();
  return {
    fixture,
    component: fixture.componentInstance,
    upcomingMatches,
    recentResults,
    matches,
    loadedUpcomingMatches,
    loadedRecentResults,
    loadedMatches,
  };
}

describe('AgendaComponent (esqueletos)', () => {
  it('no muestra esqueletos si TransferState ya trae los partidos', () => {
    const { fixture, component } = setup({
      upcoming: [match],
      results: [{ ...match, id: 2, status: 'finished', scoreHome: 80, scoreAway: 70 }],
      all: [match],
    });

    expect(component.loadingUpcoming()).toBe(false);
    expect(component.loadingResults()).toBe(false);
    expect(component.loadingAll()).toBe(false);
    expect(fixture.nativeElement.querySelectorAll('.match-skeleton').length).toBe(0);
    expect(fixture.nativeElement.querySelectorAll('app-match-card').length).toBeGreaterThan(0);
  });

  it('mantiene el esqueleto de próximos mientras la API no responde', () => {
    const { fixture, component, upcomingMatches, loadedUpcomingMatches } = setup(
      { upcoming: [], results: [], all: [] },
      false,
    );

    expect(component.loadingUpcoming()).toBe(true);
    expect(fixture.nativeElement.querySelectorAll('.match-skeleton').length).toBe(3);

    upcomingMatches.set([match]);
    loadedUpcomingMatches.set(true);
    fixture.detectChanges();

    expect(component.loadingUpcoming()).toBe(false);
    expect(fixture.nativeElement.querySelectorAll('.match-skeleton').length).toBe(0);
    expect(fixture.nativeElement.querySelectorAll('app-match-card').length).toBe(1);
  });

  it('apaga los tres esqueletos cuando la API responde vacía', () => {
    const { fixture, component, loadedUpcomingMatches, loadedRecentResults, loadedMatches } = setup(
      { upcoming: [], results: [], all: [] },
      false,
    );

    expect(component.loadingUpcoming()).toBe(true);

    // Respuesta HTTP vacía: las listas siguen vacías pero ya han cargado.
    loadedUpcomingMatches.set(true);
    loadedRecentResults.set(true);
    loadedMatches.set(true);
    fixture.detectChanges();

    expect(component.loadingUpcoming()).toBe(false);
    expect(component.loadingResults()).toBe(false);
    expect(component.loadingAll()).toBe(false);
    expect(fixture.nativeElement.querySelectorAll('.match-skeleton').length).toBe(0);
    expect(fixture.nativeElement.querySelector('.empty-state')?.textContent).toContain(
      'No hay próximos partidos',
    );
  });
});
