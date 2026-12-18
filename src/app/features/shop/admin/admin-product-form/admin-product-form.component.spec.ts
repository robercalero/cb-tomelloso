import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { of, throwError } from 'rxjs';
import { AdminProductFormComponent } from './admin-product-form.component';
import { ApiService } from '../../../../core/services/api.service';
import { AuthService } from '../../../../core/services/auth.service';
import { Product, ProductCategory } from '../../../../models/shop.model';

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
    id: 12,
    categoryId: 1,
    category,
    name: 'Sudadera antigua',
    slug: 'sudadera-antigua',
    description: 'Edición limitada',
    price: 35,
    comparePrice: null,
    images: ['/images/sudadera.jpg'],
    sizes: ['M', 'L'],
    colors: [{ name: 'Azul', hex: '#0000ff' }],
    stock: 4,
    sku: 'SUD-12',
    isActive: false,
    isFeatured: false,
    season: '2025/26',
    tags: ['invierno'],
    createdAt: '2026-12-17T10:00:00.000Z',
    ...overrides,
  };
}

describe('AdminProductFormComponent', () => {
  let api: {
    get: ReturnType<typeof vi.fn>;
    patch: ReturnType<typeof vi.fn>;
    post: ReturnType<typeof vi.fn>;
  };

  function setup(options: {
    navigationProduct?: Product | null;
    slugResponse?: Product | Error | null;
  } = {}) {
    api = {
      get: vi.fn((url: string) => {
        if (url === 'shop/categories') return of([category]);
        if (url.startsWith('shop/products/')) {
          if (options.slugResponse instanceof Error) {
            return throwError(() => options.slugResponse);
          }
          return of(options.slugResponse ?? null);
        }
        return of(null);
      }),
      patch: vi.fn(),
      post: vi.fn(),
    };

    const route = {
      snapshot: {
        paramMap: {
          get: (key: string) => (key === 'slug' ? 'sudadera-antigua' : null),
        },
      },
    };

    TestBed.configureTestingModule({
      imports: [AdminProductFormComponent],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: route },
        { provide: ApiService, useValue: api },
        { provide: AuthService, useValue: { isEditor: signal(true) } },
        { provide: Title, useValue: { setTitle: vi.fn() } },
      ],
    });

    const router = TestBed.inject(Router);
    vi.spyOn(router, 'getCurrentNavigation').mockReturnValue(
      options.navigationProduct
        ? ({ extras: { state: { product: options.navigationProduct } } } as never)
        : null,
    );
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const fixture = TestBed.createComponent(AdminProductFormComponent);
    fixture.detectChanges();
    return { fixture, component: fixture.componentInstance, navigate };
  }

  beforeEach(() => {
    window.history.replaceState({}, '');
  });

  it('edita un producto inactivo con los datos cargados en la lista sin pedir el detalle por slug', async () => {
    const inactive = makeProduct();
    const { fixture, component } = setup({
      navigationProduct: inactive,
      slugResponse: new Error('404'),
    });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(api.get).not.toHaveBeenCalledWith('shop/products/sudadera-antigua');
    expect(component.isEdit()).toBe(true);
    expect(component.loading()).toBe(false);
    expect(component.error()).toBe('');
    expect(component.formData).toMatchObject({
      name: 'Sudadera antigua',
      slug: 'sudadera-antigua',
      description: 'Edición limitada',
      price: 35,
      stock: 4,
      sku: 'SUD-12',
      isActive: false,
    });
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector<HTMLInputElement>('#name')!.value).toBe('Sudadera antigua');
    expect(el.textContent).not.toContain('Producto no encontrado');
  });

  it('guarda los cambios del producto inactivo con el PATCH administrativo', () => {
    const inactive = makeProduct();
    const { component, navigate } = setup({
      navigationProduct: inactive,
      slugResponse: new Error('404'),
    });

    component.formData.name = 'Sudadera editada';
    component.formData.stock = 5;
    api.patch.mockReturnValue(of({ ...inactive, name: 'Sudadera editada', stock: 5 }));

    component.save();

    expect(api.patch).toHaveBeenCalledWith(
      'shop/products/12',
      expect.objectContaining({
        name: 'Sudadera editada',
        stock: 5,
        isActive: false,
        price: 35,
      }),
    );
    expect(api.post).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(['/admin/tienda']);
  });

  it('mantiene la carga por slug cuando no hay datos de navegación', () => {
    const active = makeProduct({ isActive: true, name: 'Sudadera activa' });
    const { component } = setup({ navigationProduct: null, slugResponse: active });

    expect(api.get).toHaveBeenCalledWith('shop/products/sudadera-antigua');
    expect(component.formData.name).toBe('Sudadera activa');
    expect(component.error()).toBe('');
  });
});
