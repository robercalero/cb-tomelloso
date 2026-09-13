import { ChangeDetectionStrategy, Component, effect, inject, OnInit, signal, computed, PLATFORM_ID, afterNextRender } from '@angular/core';
import { Title, Meta } from '@angular/platform-browser';
import { isPlatformBrowser } from '@angular/common';
import { MatTabsModule } from '@angular/material/tabs';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatchesService } from '../../core/services/matches.service';
import { MatchCardComponent } from '../../shared/components/match-card/match-card.component';
import { Match } from '../../models/match.model';
import { environment } from '../../../environments/environment';

type ViewMode = 'list' | 'calendar';

@Component({
  selector: 'app-agenda',
  standalone: true,
  imports: [
    MatTabsModule,
    MatIconModule,
    MatButtonModule,
    MatchCardComponent
  ],
  templateUrl: './agenda.component.html',
  styleUrl: './agenda.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AgendaComponent implements OnInit {
  private matchesService = inject(MatchesService);
  private title = inject(Title);
  private meta = inject(Meta);
  private platformId = inject(PLATFORM_ID);

  readonly matches = this.matchesService.matches;
  readonly upcomingMatches = this.matchesService.upcomingMatches;
  readonly recentResults = this.matchesService.recentResults;

  readonly viewMode = signal<ViewMode>('list');
  readonly filterTeam = signal<string | null>(null);

  readonly filteredUpcomingMatches = computed(() => {
    const filter = this.filterTeam();
    if (!filter) return this.upcomingMatches();
    return this.upcomingMatches().filter(m => m.competition === filter);
  });

  readonly filteredRecentResults = computed(() => {
    const filter = this.filterTeam();
    if (!filter) return this.recentResults();
    return this.recentResults().filter(m => m.competition === filter);
  });

  readonly filteredMatches = computed(() => {
    const filter = this.filterTeam();
    if (!filter) return this.matches();
    return this.matches().filter(m => m.competition === filter);
  });
  readonly loadingUpcoming = signal(true);
  readonly loadingResults = signal(true);
  readonly loadingAll = signal(true);
  private upcomingResolved = false;
  private resultsResolved = false;
  private allResolved = false;

  // Opciones derivadas de los datos (no hardcodeadas): cualquier
  // competición nueva aparece sola en el filtro.
  readonly competitionTypes = computed(() => [
    'Todas',
    ...Array.from(new Set(this.matches().map(m => m.competition).filter(Boolean))).sort(),
  ]);

  ngOnInit(): void {
    this.title.setTitle(`Agenda / Partidos - ${environment.titleSuffix}`);
    this.meta.updateTag({ name: 'description', content: 'Calendario de partidos del Club Baloncesto Tomelloso. Próximos encuentros y resultados.' });

    this.matchesService.loadMatches();
    this.matchesService.loadUpcomingMatches();
    this.matchesService.loadRecentResults();
  }

  readonly monthNames = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];

  // Mes visible determinista: enero-2024 en servidor Y en primer render
  // de cliente (evita hydration mismatch); tras hidratar se sincroniza
  // al mes real solo en navegador.
  readonly viewDate = signal(new Date(2024, 0, 1));

  readonly calendarDays = computed(() => {
    const v = this.viewDate();
    return Array.from(
      { length: new Date(v.getFullYear(), v.getMonth() + 1, 0).getDate() },
      (_, i) => i + 1,
    );
  });

  readonly currentMonthYear = computed(() => {
    const v = this.viewDate();
    return `${this.monthNames[v.getMonth()]} ${v.getFullYear()}`;
  });

  readonly calendarMap = computed(() => {
    const ref = this.viewDate();
    const map = new Map<number, Match[]>();
    for (const m of this.matches()) {
      const date = this.parseLocalDate(m.matchDate);
      if (date.getMonth() !== ref.getMonth() || date.getFullYear() !== ref.getFullYear()) continue;
      const arr = map.get(date.getDate()) ?? [];
      arr.push(m);
      map.set(date.getDate(), arr);
    }
    return map;
  });

  /** 'YYYY-MM-DD' (columna DATE) como fecha local: new Date(str)
   * lo interpreta en UTC y desplaza el día en zonas UTC+X. */
  private parseLocalDate(iso: string): Date {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  }

  getMatchesForDay(day: number): Match[] {
    return this.calendarMap().get(day) ?? [];
  }

  constructor() {
    if (isPlatformBrowser(this.platformId)) {
      afterNextRender(() => {
        const now = new Date();
        this.viewDate.set(new Date(now.getFullYear(), now.getMonth(), 1));
      });
    }
    effect(() => {
      this.upcomingMatches();
      if (!this.upcomingResolved) {
        this.upcomingResolved = true;
        return;
      }
      this.loadingUpcoming.set(false);
    });
    effect(() => {
      this.recentResults();
      if (!this.resultsResolved) {
        this.resultsResolved = true;
        return;
      }
      this.loadingResults.set(false);
    });
    effect(() => {
      this.matches();
      if (!this.allResolved) {
        this.allResolved = true;
        return;
      }
      this.loadingAll.set(false);
    });
  }
}
