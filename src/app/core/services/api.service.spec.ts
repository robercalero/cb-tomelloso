import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApiService } from './api.service';
import { getApiBaseUrl } from '../utils/api-url.utils';

const base = getApiBaseUrl();

describe('ApiService', () => {
  let api: ApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('get serializa parámetros definidos y omite undefined', () => {
    api.get('news', { page: 2, category: 'club', search: undefined }).subscribe();

    const req = http.expectOne(r => r.url === `${base}/news`);
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('page')).toBe('2');
    expect(req.request.params.get('category')).toBe('club');
    expect(req.request.params.has('search')).toBe(false);
    req.flush([]);
  });

  it('post, patch y delete usan los métodos y rutas correctos', () => {
    api.post('contact', { name: 'Ana' }).subscribe();
    const postReq = http.expectOne(`${base}/contact`);
    expect(postReq.request.method).toBe('POST');
    expect(postReq.request.body).toEqual({ name: 'Ana' });
    postReq.flush({ id: 1 });

    api.patch('shop/orders/1/status', { status: 'paid' }).subscribe();
    const patchReq = http.expectOne(`${base}/shop/orders/1/status`);
    expect(patchReq.request.method).toBe('PATCH');
    patchReq.flush({ id: 1, status: 'paid' });

    api.delete('news/1').subscribe();
    const delReq = http.expectOne(`${base}/news/1`);
    expect(delReq.request.method).toBe('DELETE');
    delReq.flush(null);
  });

  it('propaga errores HTTP al suscriptor', () => {
    let status = 0;
    api.get('teams/999').subscribe({ error: err => (status = err.status) });
    http.expectOne(`${base}/teams/999`).flush({}, { status: 404, statusText: 'Not Found' });
    expect(status).toBe(404);
  });
});
