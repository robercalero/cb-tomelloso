import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Match } from '../../../models/match.model';

@Component({
  selector: 'app-match-card',
  standalone: true,
  imports: [DatePipe],
  templateUrl: './match-card.component.html',
  styleUrl: './match-card.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class MatchCardComponent {
  readonly match = input.required<Match>();
  readonly onMatchClick = output<Match>();

  readonly isHomeWin = computed(() => {
    const m = this.match();
    if (m.status !== 'finished' || m.scoreHome == null || m.scoreAway == null) return false;
    return m.isHome ? m.scoreHome > m.scoreAway : m.scoreAway > m.scoreHome;
  });

  /** 'YYYY-MM-DD' (DATE) como día local: el pipe date lo lee en UTC y
   * desplaza el día en zonas UTC+X. 'HH:mm:ss' → 'HH:mm'. */
  protected toLocalDate(iso: string): Date {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  }

  protected shortTime(t: string | null | undefined): string {
    return (t || '').slice(0, 5);
  }

  handleClick(): void {
    this.onMatchClick.emit(this.match());
  }
}
