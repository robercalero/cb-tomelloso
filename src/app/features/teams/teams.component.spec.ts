import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Meta, Title } from '@angular/platform-browser';
import { TeamsComponent } from './teams.component';
import { PlayersService } from '../../core/services/players.service';
import { MatchesService } from '../../core/services/matches.service';
import { Team } from '../../models/team.model';

const team: Team = {
  id: 1,
  name: 'Senior Autonómica',
  category: 'Senior Autonómica',
  season: '2026-27',
  isActive: true,
  players: [],
};

function setup(initialTeams: Team[], loaded = true) {
  const teams = signal<Team[]>(initialTeams);
  const loadedTeams = signal(loaded);
  const playersService = {
    teams,
    loadedTeams,
    loadPlayers: vi.fn(),
    loadTeams: vi.fn(),
  };
  const matchesService = {
    recentResults: signal([]),
    loadedRecentResults: signal(true),
    loadRecentResults: vi.fn(),
  };

  TestBed.configureTestingModule({
    imports: [TeamsComponent],
    providers: [
      provideNoopAnimations(),
      { provide: PlayersService, useValue: playersService },
      { provide: MatchesService, useValue: matchesService },
      { provide: Title, useValue: { setTitle: vi.fn() } },
      { provide: Meta, useValue: { updateTag: vi.fn() } },
      { provide: PLATFORM_ID, useValue: 'server' },
    ],
  });

  const fixture = TestBed.createComponent(TeamsComponent);
  fixture.detectChanges();
  return { fixture, component: fixture.componentInstance, teams, loadedTeams };
}

describe('TeamsComponent (esqueleto)', () => {
  it('no muestra esqueleto si TransferState ya trae los equipos', () => {
    const { fixture, component } = setup([team]);

    expect(component.loadingTeams()).toBe(false);
    expect(fixture.nativeElement.querySelectorAll('.skeleton-card').length).toBe(0);
    expect(fixture.nativeElement.querySelectorAll('.team-name').length).toBe(1);
  });

  it('muestra esqueleto mientras la API no responde y lo apaga al llegar los equipos', () => {
    const { fixture, component, teams, loadedTeams } = setup([], false);

    expect(component.loadingTeams()).toBe(true);
    expect(fixture.nativeElement.querySelectorAll('.skeleton-card').length).toBeGreaterThan(0);

    teams.set([team]);
    loadedTeams.set(true);
    fixture.detectChanges();

    expect(component.loadingTeams()).toBe(false);
    expect(fixture.nativeElement.querySelectorAll('.skeleton-card').length).toBe(0);
  });

  it('apaga el esqueleto si la API responde sin equipos', () => {
    const { fixture, component, loadedTeams } = setup([], false);

    expect(component.loadingTeams()).toBe(true);

    loadedTeams.set(true);
    fixture.detectChanges();

    expect(component.loadingTeams()).toBe(false);
    expect(fixture.nativeElement.querySelectorAll('.skeleton-card').length).toBe(0);
  });
});
