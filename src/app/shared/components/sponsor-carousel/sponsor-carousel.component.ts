import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { Sponsor } from '../../../models/sponsor.model';

@Component({
  selector: 'app-sponsor-carousel',
  standalone: true,
  templateUrl: './sponsor-carousel.component.html',
  styleUrl: './sponsor-carousel.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SponsorCarouselComponent {
  readonly sponsors = input.required<Sponsor[]>();

  // Logos que el navegador no pudo cargar: se sustituyen por el nombre.
  private readonly failedLogos = signal<ReadonlySet<number>>(new Set());

  showLogo(sponsor: Sponsor): boolean {
    return Boolean(sponsor.logoUrl) && !this.failedLogos().has(sponsor.id);
  }

  onLogoError(sponsorId: number): void {
    this.failedLogos.update(prev => new Set(prev).add(sponsorId));
  }
}
