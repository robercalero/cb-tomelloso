import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { NewsService } from './news.service';
import { ApiService } from './api.service';
import { News } from '../../models/news.model';
import { environment } from '../../../environments/environment';

const origin = environment.apiUrl.replace(/\/api\/v1\/?$/, '');

function makeNews(overrides: Partial<News> = {}): News {
  return {
    id: 1,
    title: 'Noticia',
    slug: 'noticia',
    excerpt: 'Resumen',
    content: 'Cuerpo',
    imageUrl: '/images/club.jpg',
    category: 'club',
    source: 'web',
    sourceUrl: undefined,
    isFeatured: false,
    isPublished: true,
    views: 0,
    publishedAt: '2026-09-01T10:00:00.000Z',
    createdAt: '2026-09-01T10:00:00.000Z',
    updatedAt: '2026-09-01T10:00:00.000Z',
    ...overrides,
  } as News;
}

describe('NewsService', () => {
  let api: { get: ReturnType<typeof vi.fn> };

  function createService(): NewsService {
    TestBed.configureTestingModule({
      providers: [{ provide: ApiService, useValue: api }],
    });
    return TestBed.inject(NewsService);
  }

  beforeEach(() => {
    api = { get: vi.fn().mockReturnValue(of([])) };
  });

  it('filtra borradores/sin imagen, ordena por fecha descendente, limita a 6 y proxifica Instagram', () => {
    const igUrl = 'https://scontent.fna.fbcdn.net/foto.jpg';
    const list: News[] = [
      makeNews({ id: 1, isPublished: false }),
      makeNews({ id: 2, imageUrl: undefined }),
      makeNews({
        id: 3,
        source: 'instagram',
        imageUrl: igUrl,
        publishedAt: '2026-09-10T10:00:00.000Z',
      }),
      makeNews({
        id: 4,
        imageUrl: 'javascript:alert(1)',
        publishedAt: '2026-09-09T10:00:00.000Z',
      }),
      ...Array.from({ length: 6 }, (_, i) =>
        makeNews({
          id: 10 + i,
          publishedAt: `2026-09-0${i + 1}T10:00:00.000Z`,
        }),
      ),
    ];
    api.get.mockReturnValue(of(list));
    const service = createService();

    service.loadHeroSlides();

    const slides = service.heroSlides();
    expect(slides).toHaveLength(6);
    expect(slides[0].id).toBe(3);
    expect(slides[0].imageUrl).toBe(
      `${origin}/api/v1/media/proxy?url=${encodeURIComponent(igUrl)}`,
    );
    expect(slides[1].id).toBe(4);
    expect(slides[1].imageUrl).toBe('');
  });

  it('devuelve lista vacía si falla la carga de hero', () => {
    api.get.mockReturnValue(throwError(() => new Error('timeout')));
    const service = createService();

    service.loadHeroSlides();

    expect(service.heroSlides()).toEqual([]);
  });
});
