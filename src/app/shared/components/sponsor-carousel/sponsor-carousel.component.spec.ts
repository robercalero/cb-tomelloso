import { TestBed } from '@angular/core/testing';
import { SponsorCarouselComponent } from './sponsor-carousel.component';
import { Sponsor } from '../../../models/sponsor.model';

const sponsor: Sponsor = {
  id: 1,
  name: 'Val Brokers · Jiménez Valentín Seguros',
  logoUrl: '/assets/sponsors/valbrokers.png',
  websiteUrl: 'https://valbrokers.com/',
  tier: 'principal',
  isActive: true,
  sortOrder: 1,
};

function setup(sponsors: Sponsor[]) {
  TestBed.configureTestingModule({ imports: [SponsorCarouselComponent] });
  const fixture = TestBed.createComponent(SponsorCarouselComponent);
  fixture.componentRef.setInput('sponsors', sponsors);
  fixture.detectChanges();
  return fixture;
}

describe('SponsorCarouselComponent', () => {
  it('muestra el logo cuando la URL carga bien', () => {
    const fixture = setup([sponsor]);

    expect(fixture.nativeElement.querySelectorAll('img').length).toBe(2);
    expect(fixture.nativeElement.querySelector('.sponsor-logo-fallback')).toBeNull();
  });

  it('sustituye el logo roto por el nombre del patrocinador', () => {
    const fixture = setup([sponsor]);

    const img = fixture.nativeElement.querySelector('img') as HTMLImageElement;
    img.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelectorAll('img').length).toBe(0);
    const fallback = fixture.nativeElement.querySelector('.sponsor-logo-fallback');
    expect(fallback?.textContent).toContain('Val Brokers');
  });

  it('muestra el nombre si el patrocinador no tiene logo', () => {
    const fixture = setup([{ ...sponsor, logoUrl: '' }]);

    expect(fixture.nativeElement.querySelectorAll('img').length).toBe(0);
    expect(fixture.nativeElement.querySelector('.sponsor-logo-fallback')?.textContent).toContain(
      'Val Brokers',
    );
  });
});
