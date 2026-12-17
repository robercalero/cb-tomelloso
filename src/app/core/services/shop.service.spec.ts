import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ShopService } from './shop.service';
import { environment } from '../../../environments/environment';

const base = environment.apiUrl;

describe('ShopService', () => {
  let service: ShopService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(ShopService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('consulta el pedido por número exigiendo el email codificado', () => {
    service.getOrderByNumber('CBT-2026-0001', 'ana+tienda@test.local').subscribe();
    const req = http.expectOne(
      `${base}/shop/orders/CBT-2026-0001?email=ana%2Btienda%40test.local`,
    );
    expect(req.request.method).toBe('GET');
    req.flush({});
  });

  it('consulta el pedido por sesión de Stripe también con email', () => {
    service.getOrderByStripeSession('cs_test_123', 'ana@test.local').subscribe();
    const req = http.expectOne(
      `${base}/shop/orders/by-stripe-session/cs_test_123?email=ana%40test.local`,
    );
    req.flush({});
  });

  it('sin email no añade query string', () => {
    service.getOrderByNumber('CBT-2026-0002').subscribe();
    http.expectOne(`${base}/shop/orders/CBT-2026-0002`).flush({});
  });

  it('devuelve null/vacío ante errores en vez de propagarlos', () => {
    let order: unknown = 'sin-asignar';
    service.getOrderByNumber('CBT-2026-0003', 'x@test.local').subscribe(o => (order = o));
    http.expectOne(`${base}/shop/orders/CBT-2026-0003?email=x%40test.local`)
      .flush({}, { status: 404, statusText: 'Not Found' });
    expect(order).toBeNull();

    let products: unknown;
    service.getProducts({ category: 'ropa', page: 2 }).subscribe(p => (products = p));
    http.expectOne(r => r.url === `${base}/shop/products`)
      .flush({}, { status: 500, statusText: 'Server Error' });
    expect(products).toEqual({ products: [], total: 0, pages: 0 });
  });

  it('serializa los filtros de productos como parámetros de consulta', () => {
    service.getProducts({ category: 'ropa', search: 'camiseta', page: 2, limit: 12 }).subscribe();
    const req = http.expectOne(r => r.url === `${base}/shop/products`);
    expect(req.request.params.get('category')).toBe('ropa');
    expect(req.request.params.get('search')).toBe('camiseta');
    expect(req.request.params.get('page')).toBe('2');
    expect(req.request.params.get('limit')).toBe('12');
    req.flush({ products: [], total: 0, pages: 0 });
  });

  it('el listado admin solicita includeInactive=true y propaga errores', () => {
    let failed = false;
    service.getAdminProducts({ page: 2, limit: 20 }).subscribe({
      error: () => (failed = true),
    });
    const req = http.expectOne(r => r.url === `${base}/shop/products`);
    expect(req.request.params.get('includeInactive')).toBe('true');
    expect(req.request.params.get('page')).toBe('2');
    expect(req.request.params.get('limit')).toBe('20');
    req.flush({}, { status: 500, statusText: 'Server Error' });
    expect(failed).toBe(true);
  });

  it('reactiva un producto con PATCH isActive=true', () => {
    service.reactivateProduct(7).subscribe();
    const req = http.expectOne(`${base}/shop/products/7`);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ isActive: true });
    req.flush({});
  });
});
