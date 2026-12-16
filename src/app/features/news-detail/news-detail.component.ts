import { ChangeDetectionStrategy, Component, computed, inject, effect, OnInit, signal, DestroyRef, PLATFORM_ID, HostListener, Renderer2, TransferState, makeStateKey } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DatePipe, isPlatformBrowser } from '@angular/common';
import { Title, Meta, DomSanitizer } from '@angular/platform-browser';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { toSignal, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { map, switchMap, catchError, of, tap } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { News, MediaItem } from '../../models/news.model';
import { environment } from '../../../environments/environment';
import { resolveApiUrl } from '../../core/utils/api-url.utils';
import { setCanonical } from '../../core/utils/canonical.utils';
import { ImgFallbackDirective } from '../../shared/directives/img-fallback.directive';

@Component({
  selector: 'app-news-detail',
  standalone: true,
  imports: [RouterLink, DatePipe, MatIconModule, MatButtonModule, ImgFallbackDirective],
  templateUrl: './news-detail.component.html',
  styleUrl: './news-detail.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class NewsDetailComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private api = inject(ApiService);
  private title = inject(Title);
  private meta = inject(Meta);
  private destroyRef = inject(DestroyRef);
  private platformId = inject(PLATFORM_ID);
  private sanitizer = inject(DomSanitizer);
  private renderer = inject(Renderer2);
  private transferState = inject(TransferState);

  readonly loading = signal(true);
  readonly notFound = signal(false);

  private readonly rawNews = toSignal(
    this.route.paramMap.pipe(
      map(params => params.get('slug') as string),
      switchMap(slug => {
        // TransferState: el servidor deja la noticia y el cliente la
        // reutiliza sin segundo HTTP (evita hydration mismatch).
        const key = makeStateKey<News | null>(`news-${slug}`);
        if (this.transferState.hasKey(key)) {
          const cached = this.transferState.get(key, null);
          this.transferState.remove(key);
          return of(cached);
        }
        return this.api.get<News>(`news/${slug}`).pipe(
          tap(n => {
            if (n && !isPlatformBrowser(this.platformId)) this.transferState.set(key, n);
          }),
          catchError(() => of(null)),
        );
      }),
      // Cualquier respuesta (incluida la cacheada o vacía) termina la carga:
      // si no hay noticia se muestra el estado "no encontrada", nunca un
      // esqueleto infinito.
      tap(n => {
        this.loading.set(false);
        if (!n) this.notFound.set(true);
      }),
    ),
    { initialValue: null }
  );

  readonly news = computed(() => {
    const n = this.rawNews();
    if (!n) return undefined;
    return {
      ...n,
      imageUrl: resolveApiUrl(n.imageUrl),
      media: n.media?.map(m => ({
        ...m,
        url: resolveApiUrl(m.url),
        thumbnail: m.thumbnail ? resolveApiUrl(m.thumbnail) : undefined,
      })) as MediaItem[] | undefined,
    };
  });

  readonly safeContent = computed(() => {
    const n = this.news();
    return n ? this.sanitizer.bypassSecurityTrustHtml(n.content) : '';
  });

  readonly lightboxIndex = signal<number | null>(null);
  readonly lightboxMedia = signal<MediaItem[]>([]);
  private previousActiveElement: HTMLElement | null = null;
  private focusTimeout: ReturnType<typeof setTimeout> | null = null;
  private lastViewedSlug: string | null = null;

  constructor() {
    effect(() => {
      const n = this.news();
      if (n) {
        this.title.setTitle(`${n.title} - ${environment.titleSuffix}`);
        this.meta.updateTag({ name: 'description', content: n.excerpt });
        setCanonical(`/noticia/${n.slug}`);
        this.loading.set(false);
        this.notFound.set(false);
        if (n.media && n.media.length > 0) {
          this.lightboxMedia.set(n.media);
        }
        // Una sola vez por noticia (no por recomputo): se usa el slug
        // cargado, no el snapshot, para no imputar al slug anterior.
        if (n.slug !== this.lastViewedSlug && isPlatformBrowser(this.platformId)) {
          this.lastViewedSlug = n.slug;
          this.api.post(`news/${n.slug}/view`, {}).pipe(
            catchError(() => of(null)),
            takeUntilDestroyed(this.destroyRef),
          ).subscribe();
        }
      }
    });
  }

  ngOnInit(): void {
    const slug = this.route.snapshot.paramMap.get('slug');
    if (!slug) {
      this.loading.set(false);
      this.notFound.set(true);
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.lightboxIndex() !== null) {
      this.closeLightbox();
    }
  }

  openLightbox(index: number): void {
    this.previousActiveElement = isPlatformBrowser(this.platformId) ? document.activeElement as HTMLElement : null;
    this.lightboxIndex.set(index);
    this.renderer.setStyle(document.body, 'overflow', 'hidden');
  }

  closeLightbox(): void {
    this.lightboxIndex.set(null);
    this.renderer.removeStyle(document.body, 'overflow');
    if (this.focusTimeout !== null) clearTimeout(this.focusTimeout);
    this.focusTimeout = setTimeout(() => this.previousActiveElement?.focus(), 100);
    this.destroyRef.onDestroy(() => {
      if (this.focusTimeout !== null) clearTimeout(this.focusTimeout);
    });
  }

  prevImage(): void {
    const idx = this.lightboxIndex();
    if (idx !== null && idx > 0) {
      this.lightboxIndex.set(idx - 1);
    }
  }

  nextImage(): void {
    const idx = this.lightboxIndex();
    const media = this.lightboxMedia();
    if (idx !== null && idx < media.length - 1) {
      this.lightboxIndex.set(idx + 1);
    }
  }

  trackMedia(_index: number, item: MediaItem): string {
    return item.url;
  }
}
