import { ChangeDetectionStrategy, Component, computed, HostListener, inject, OnInit, OnDestroy, signal, PLATFORM_ID } from '@angular/core';
import { DomSanitizer, Title, Meta, SafeResourceUrl } from '@angular/platform-browser';
import { MatTabsModule } from '@angular/material/tabs';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { DatePipe, isPlatformBrowser } from '@angular/common';
import { RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { GalleryService, GalleryItem } from '../../core/services/gallery.service';
import { InstagramService } from '../../core/services/instagram.service';
import { environment } from '../../../environments/environment';
import { resolveApiUrl } from '../../core/utils/api-url.utils';
import { ImgFallbackDirective } from '../../shared/directives/img-fallback.directive';

interface GalleryImage {
  id: number;
  src: string;
  title: string;
  category: string;
}

/**
 * Solo permite embeds de proveedores conocidos o mp4/webm directos.
 * Devuelve null para watch-URLs sin normalizar, dominios ajenos y
 * esquemas activos: el iframe nunca recibe una URL sin validar.
 */
function toEmbedUrl(raw: string): string | null {
  try {
    const u = new URL(raw, 'http://localhost');
    const host = u.hostname.replace(/^www\./, '');
    if ((host === 'youtube.com' || host === 'youtube-nocookie.com') && u.pathname.startsWith('/embed/')) return raw;
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const v = u.searchParams.get('v');
      if (u.pathname === '/watch' && v) return `https://www.youtube-nocookie.com/embed/${v}`;
      const short = u.pathname.match(/^\/(shorts|live|embed)\/([\w-]{6,})/);
      if (short) return `https://www.youtube-nocookie.com/embed/${short[2]}`;
    }
    if (host === 'youtu.be') {
      const id = u.pathname.slice(1).split(/[?#]/)[0];
      if (id) return `https://www.youtube-nocookie.com/embed/${id}`;
    }
    if (host === 'player.vimeo.com' && u.pathname.startsWith('/video/')) return raw;
    if (/\.(mp4|webm)(\?|#|$)/i.test(u.pathname)) return raw;
  } catch { /* URL inválida: se descarta */ }
  return null;
}

@Component({
  selector: 'app-gallery',
  standalone: true,
  imports: [
    MatTabsModule,
    MatIconModule,
    MatButtonModule,
    DatePipe,
    RouterLink,
    ImgFallbackDirective
  ],
  templateUrl: './gallery.component.html',
  styleUrl: './gallery.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class GalleryComponent implements OnInit, OnDestroy {
  private platformId = inject(PLATFORM_ID);
  private title = inject(Title);
  private meta = inject(Meta);
  private sanitizer = inject(DomSanitizer);
  private galleryService = inject(GalleryService);
  private instagramService = inject(InstagramService);

  readonly selectedCategory = signal<string>('todas');
  readonly selectedImage = signal<GalleryImage | null>(null);

  readonly categories = ['todas', 'equipos', 'partidos', 'eventos', 'entrenamientos'];

  readonly galleryItems = toSignal(
    this.galleryService.getGallery(),
    { initialValue: [] as GalleryItem[] }
  );

  readonly gallery = computed(() =>
    this.galleryItems().map(item => ({
      id: item.id,
      src: resolveApiUrl(item.url),
      title: item.title || item.eventName || '',
      category: this.mapCategory(item),
    }))
  );

  readonly filteredGallery = computed(() => {
    const cat = this.selectedCategory();
    if (cat === 'todas') return this.gallery();
    return this.gallery().filter(img => img.category === cat);
  });

  private mapCategory(item: GalleryItem): string {
    if (item.eventName) {
      const name = item.eventName.toLowerCase();
      if (name.includes('partido') || name.includes('encuentro')) return 'partidos';
      if (name.includes('entrena') || name.includes('escuela')) return 'entrenamientos';
      if (name.includes('presentación') || name.includes('equipo')) return 'equipos';
      if (name.includes('torneo') || name.includes('copa') || name.includes('solidario') || name.includes('fiesta') || name.includes('homenaje')) return 'eventos';
    }
    if (item.teamId) return 'equipos';
    return 'eventos';
  }

  readonly videos = computed(() =>
    this.galleryItems()
      .filter(item => item.mediaType === 'video')
      .map(v => ({
        id: `v-${v.id}`,
        title: v.title || v.eventName || '',
        embedUrl: toEmbedUrl(resolveApiUrl(v.url)),
      }))
      .filter((v): v is { id: string; title: string; embedUrl: string } => v.embedUrl !== null)
  );

  readonly safeVideoUrl = computed(() =>
    this.videos().reduce((acc, v) => {
      acc[v.id] = this.sanitizer.bypassSecurityTrustResourceUrl(v.embedUrl);
      return acc;
    }, {} as Record<string, SafeResourceUrl>)
  );

  readonly instagramPosts = computed(() =>
    this.instagramService.instagramNews().map(n => ({
      id: n.id,
      src: resolveApiUrl(n.imageUrl || ''),
      title: n.title,
      caption: n.excerpt,
      slug: n.slug,
      sourceUrl: n.sourceUrl || '',
      date: n.publishedAt || null,
      mediaCount: n.media?.length || 1,
    }))
  );

  private previousActiveElement: HTMLElement | null = null;
  private focusTimeout: ReturnType<typeof setTimeout> | null = null;

  readonly gradientColors = [
    'linear-gradient(135deg, #D4A017, #E8B830)',
    'linear-gradient(135deg, #1B8A3D, #27AE60)',
    'linear-gradient(135deg, #D4A017, #1B8A3D)',
    'linear-gradient(135deg, #B8890F, #D4A017)',
    'linear-gradient(135deg, #1B8A3D, #D4A017)',
    'linear-gradient(135deg, #D4A017, #B8890F)'
  ];

  ngOnInit(): void {
    this.title.setTitle(`Galería - ${environment.titleSuffix}`);
    this.meta.updateTag({ name: 'description', content: 'Galería de imágenes y vídeos del Club Baloncesto Tomelloso.' });
  }

  ngOnDestroy(): void {
    if (this.focusTimeout !== null) clearTimeout(this.focusTimeout);
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.selectedImage.set(null);
  }

  openLightbox(image: GalleryImage): void {
    this.previousActiveElement = isPlatformBrowser(this.platformId) ? document.activeElement as HTMLElement : null;
    this.selectedImage.set(image);
  }

  closeLightbox(): void {
    this.selectedImage.set(null);
    if (this.focusTimeout !== null) clearTimeout(this.focusTimeout);
    this.focusTimeout = setTimeout(() => this.previousActiveElement?.focus(), 100);
  }
}
