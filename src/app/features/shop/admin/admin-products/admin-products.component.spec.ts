import { TestBed } from '@angular/core/testing';
import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { provideRouter, RouterLink } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { AdminProductsComponent } from './admin-products.component';
import { ShopService } from '../../../../core/services/shop.service';
import { AuthService } from '../../../../core/services/auth.service';
import { Product, ProductCategory } from '../../../../models/shop.model';

registerLocaleData(localeEs);

const category: ProductCategory = {
  id: 1,
  name: 'Ropa',
  slug: 'ropa',
  description: null,
  imageUrl: null,
  sortOrder: 1,
  isActive: true,
};

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: 1,
    categoryId: 1,
    category,
    name: 'Camiseta',
    slug: 'camiseta',
    description: null,
    price: 20,
    comparePrice: null,
    images: null,
    sizes: null,
    colors: null,
    stock: 10,
    sku: null,
    isActive: true,
    isFeatured: false,
    season: null,
    tags: null,
    createdAt: '2026-12-17T10:00:00.000Z',
    ...overrides,
  };
}

describe('AdminProductsComponent', () => {
  let shop: {
    getAdminProducts: ReturnType<typeof vi.fn>;
    reactivateProduct: ReturnType<typeof vi.fn>;
  };

  function setup(getResult: unknown) {
    shop = {
      getAdminProducts: vi.fn().mockReturnValue(getResult),
      reactivateProduct: vi.fn(),
    };

    TestBed.configureTestingModule({
      imports: [AdminProductsComponent],
      providers: [
        provideRouter([]),
        { provide: ShopService, useValue: shop },
        { provide: AuthService, useValue: { isEditor: signal(true) } },
      ],
    });

    const fixture = TestBed.createComponent(AdminProductsComponent);
    fixture.detectChanges();
    return { fixture, component: fixture.componentInstance };
  }

  it('muestra carga y después productos activos e inactivos marcados', () => {
    const response = new Subject<{ products: Product[]; total: number; pages: number }>();
    const { fixture, component } = setup(response.asObservable());
    const el: HTMLElement = fixture.nativeElement;

    expect(shop.getAdminProducts).toHaveBeenCalledWith({ page: 1, limit: 20 });
    expect(component.initialLoading()).toBe(true);
    expect(el.textContent).toContain('Cargando productos…');
    expect(el.textContent).not.toContain('No hay productos');

    response.next({
      products: [
        makeProduct({ id: 1, name: 'Activa', slug: 'activa', isActive: true }),
        makeProduct({ id: 2, name: 'Inactiva', slug: 'inactiva', isActive: false }),
      ],
      total: 2,
      pages: 1,
    });
    response.complete();
    fixture.detectChanges();

    const rows = el.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(2);
    expect(el.textContent).toContain('Activa');
    expect(el.textContent).toContain('Inactivo');
    expect(rows[1].classList.contains('row--inactive')).toBe(true);
    expect(el.querySelectorAll('.btn-reactivate')).toHaveLength(1);
    expect(el.textContent).not.toContain('No hay productos');
  });

  it('muestra vacío solo tras una carga correcta sin productos', () => {
    const { fixture } = setup(of({ products: [], total: 0, pages: 0 }));
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;

    expect(el.textContent).toContain('No hay productos');
    expect(el.textContent).not.toContain('No se pudieron cargar los productos');
  });

  it('muestra error con reintento tras fallo inicial', () => {
    const { fixture, component } = setup(throwError(() => new Error('fallo')));
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;

    expect(component.error()).toBe('No se pudieron cargar los productos');
    expect(el.textContent).toContain('No se pudieron cargar los productos');
    expect(el.textContent).toContain('Reintentar');
    expect(el.textContent).not.toContain('No hay productos');

    shop.getAdminProducts.mockReturnValue(
      of({ products: [makeProduct({ id: 3, name: 'Recuperada' })], total: 1, pages: 1 }),
    );
    el.querySelector<HTMLButtonElement>('.btn-retry')!.click();
    fixture.detectChanges();

    expect(el.textContent).toContain('Recuperada');
    expect(el.textContent).not.toContain('No se pudieron cargar los productos');
  });

  it('pasa el producto cargado en el estado de navegación al editar', () => {
    const inactive = makeProduct({
      id: 9,
      name: 'Sudadera antigua',
      slug: 'sudadera-antigua',
      isActive: false,
    });
    const { fixture } = setup(of({ products: [inactive], total: 1, pages: 1 }));
    fixture.detectChanges();

    const editDebug = fixture.debugElement.query(By.css('.btn-edit'));
    const link = editDebug.injector.get(RouterLink);

    expect(link.state).toEqual({ product: inactive });
  });

  it('reactiva un producto inactivo mediante el PATCH administrativo', () => {
    const inactive = makeProduct({ id: 5, name: 'Antigua', slug: 'antigua', isActive: false });
    const { fixture } = setup(of({ products: [inactive], total: 1, pages: 1 }));
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;

    shop.reactivateProduct.mockReturnValue(of({ ...inactive, isActive: true }));
    el.querySelector<HTMLButtonElement>('.btn-reactivate')!.click();
    fixture.detectChanges();

    expect(shop.reactivateProduct).toHaveBeenCalledWith(5);
    expect(fixture.componentInstance.products()[0].isActive).toBe(true);
    expect(el.querySelectorAll('.btn-reactivate')).toHaveLength(0);
    expect(el.textContent).toContain('Activo');
    expect(el.textContent).not.toContain('Inactivo');
  });

  it('muestra error si la reactivación falla y mantiene el producto inactivo', () => {
    const inactive = makeProduct({ id: 6, name: 'Antigua 2', slug: 'antigua-2', isActive: false });
    const { fixture } = setup(of({ products: [inactive], total: 1, pages: 1 }));
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;

    shop.reactivateProduct.mockReturnValue(throwError(() => new Error('fallo')));
    el.querySelector<HTMLButtonElement>('.btn-reactivate')!.click();
    fixture.detectChanges();

    expect(el.textContent).toContain('No se pudo reactivar el producto');
    expect(fixture.componentInstance.products()[0].isActive).toBe(false);
    expect(el.querySelectorAll('.btn-reactivate')).toHaveLength(1);
  });
});
