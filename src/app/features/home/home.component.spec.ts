import { PLATFORM_ID, signal } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Meta, Title } from '@angular/platform-browser';
import { HomeComponent } from './home.component';
import { CartStore } from '../../core/services/cart.store';
import { MatchesService } from '../../core/services/matches.service';
import { NewsService } from '../../core/services/news.service';
import { ShopService } from '../../core/services/shop.service';
import { SponsorsService } from '../../core/services/sponsors.service';
import { Product } from '../../models/shop.model';

registerLocaleData(localeEs);

// jsdom no implementa IntersectionObserver y los bloques @defer (on viewport)
// de la portada lo consultan durante el render de prueba.
class IntersectionObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): [] { return []; }
}

(globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver =
  IntersectionObserverStub;

const product: Product = {
  id: 1,
  categoryId: null,
  category: null,
  name: 'Camiseta',
  slug: 'camiseta',
  description: null,
  price: 25,
  comparePrice: null,
  images: [],
  sizes: ['M'],
  colors: null,
  stock: 5,
  sku: null,
  isActive: true,
  isFeatured: true,
  season: null,
  tags: null,
  createdAt: new Date().toISOString(),
};

/**
 * `loaded` reproduce lo que hace el servicio real: mientras la API no
 * responde vale false; al llegar la respuesta (con datos, vacía o con error)
 * pasa a true.
 */
function setup(initialProducts: Product[], loaded = true) {
  const featuredProducts = signal<Product[]>(initialProducts);
  const loadedFeaturedProducts = signal(loaded);
  const shopService = {
    featuredProducts,
    loadedFeaturedProducts,
    loadFeaturedProducts: vi.fn(),
  };
  const matchesService = {
    upcomingMatches: signal([]),
    recentResults: signal([]),
    loadedUpcomingMatches: signal(true),
    loadedRecentResults: signal(true),
    loadUpcomingMatches: vi.fn(),
    loadRecentResults: vi.fn(),
  };
  const newsService = {
    heroSlides: signal([]),
    loadHeroSlides: vi.fn(),
  };
  const sponsorsService = {
    sponsors: signal([]),
    loadSponsors: vi.fn(),
  };
  const cartStore = { addItem: vi.fn() };

  TestBed.configureTestingModule({
    imports: [HomeComponent],
    providers: [
      provideRouter([]),
      { provide: ShopService, useValue: shopService },
      { provide: MatchesService, useValue: matchesService },
      { provide: NewsService, useValue: newsService },
      { provide: SponsorsService, useValue: sponsorsService },
      { provide: CartStore, useValue: cartStore },
      { provide: Title, useValue: { setTitle: vi.fn() } },
      { provide: Meta, useValue: { updateTag: vi.fn() } },
      // Sin temporizadores de navegador: el estado bajo prueba es igual en
      // servidor y cliente.
      { provide: PLATFORM_ID, useValue: 'server' },
    ],
  });

  const fixture = TestBed.createComponent(HomeComponent);
  fixture.detectChanges();
  return { fixture, component: fixture.componentInstance, featuredProducts, loadedFeaturedProducts };
}

describe('HomeComponent (esqueleto de productos)', () => {
  it('no muestra esqueleto si TransferState ya trae los productos', () => {
    const { fixture, component } = setup([product]);

    expect(component.loadingProducts()).toBe(false);
    expect(fixture.nativeElement.querySelectorAll('.product-skeleton').length).toBe(0);
    expect(fixture.nativeElement.querySelectorAll('app-product-card').length).toBe(1);
  });

  it('muestra esqueleto mientras la API no responde y lo cambia por tarjetas al llegar', () => {
    const { fixture, component, featuredProducts, loadedFeaturedProducts } = setup([], false);

    expect(component.loadingProducts()).toBe(true);
    expect(fixture.nativeElement.querySelectorAll('.product-skeleton').length).toBe(4);

    featuredProducts.set([product]);
    loadedFeaturedProducts.set(true);
    fixture.detectChanges();

    expect(component.loadingProducts()).toBe(false);
    expect(fixture.nativeElement.querySelectorAll('.product-skeleton').length).toBe(0);
    expect(fixture.nativeElement.querySelectorAll('app-product-card').length).toBe(1);
  });

  it('apaga el esqueleto y muestra el estado vacío si la API responde sin destacados', () => {
    const { fixture, component, loadedFeaturedProducts } = setup([], false);

    expect(component.loadingProducts()).toBe(true);

    // Respuesta HTTP vacía: la lista sigue vacía pero `loaded` pasa a true.
    loadedFeaturedProducts.set(true);
    fixture.detectChanges();

    expect(component.loadingProducts()).toBe(false);
    expect(fixture.nativeElement.querySelectorAll('.product-skeleton').length).toBe(0);
    expect(fixture.nativeElement.querySelector('.empty-state')?.textContent).toContain('Próximamente');
  });
});
