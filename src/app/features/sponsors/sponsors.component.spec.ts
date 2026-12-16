import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Meta, Title } from '@angular/platform-browser';
import { SponsorsComponent } from './sponsors.component';
import { SponsorsService } from '../../core/services/sponsors.service';
import { Sponsor } from '../../models/sponsor.model';

const main: Sponsor = {
  id: 1,
  name: 'Val Brokers · Jiménez Valentín Seguros',
  logoUrl: '/assets/sponsors/valbrokers.png',
  websiteUrl: 'https://valbrokers.com/',
  tier: 'principal',
  isActive: true,
  sortOrder: 1,
};

const other: Sponsor = {
  id: 2,
  name: 'Ayuntamiento de Tomelloso',
  logoUrl: '/assets/sponsors/ayuntamiento.png',
  tier: 'oro',
  isActive: true,
  sortOrder: 2,
};

function setup(sponsors: Sponsor[]) {
  TestBed.configureTestingModule({
    imports: [SponsorsComponent],
    providers: [
      provideRouter([]),
      { provide: SponsorsService, useValue: { sponsors: signal(sponsors), loadSponsors: vi.fn() } },
      { provide: Title, useValue: { setTitle: vi.fn() } },
      { provide: Meta, useValue: { updateTag: vi.fn() } },
    ],
  });

  const fixture = TestBed.createComponent(SponsorsComponent);
  fixture.detectChanges();
  return fixture;
}

describe('SponsorsComponent (respaldo de logos)', () => {
  it('sustituye el logo principal roto por el nombre, sin tocar el resto', () => {
    const fixture = setup([main, other]);

    const mainImg = fixture.nativeElement.querySelector('.sponsor-big-img') as HTMLImageElement;
    expect(mainImg).not.toBeNull();

    mainImg.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.sponsor-big-img')).toBeNull();
    expect(fixture.nativeElement.querySelector('.sponsor-big-fallback')?.textContent).toContain(
      'Val Brokers',
    );
    expect(fixture.nativeElement.querySelector('.sponsor-card-img')).not.toBeNull();
  });

  it('sustituye el logo de colaborador roto por el nombre', () => {
    const fixture = setup([main, other]);

    const cardImg = fixture.nativeElement.querySelector('.sponsor-card-img') as HTMLImageElement;
    cardImg.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.sponsor-card-img')).toBeNull();
    expect(fixture.nativeElement.querySelector('.sponsor-card-fallback')?.textContent).toContain(
      'Ayuntamiento de Tomelloso',
    );
  });
});
