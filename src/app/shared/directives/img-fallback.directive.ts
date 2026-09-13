import { Directive, ElementRef, HostListener, inject, input } from '@angular/core';
import { PRODUCT_PLACEHOLDER } from '../utils/placeholder';

/**
 * Sustituye la imagen por un fallback local si la URL original
 * muere al cargar (CDN caducada, dominio bloqueado, 404).
 * Uso: <img [src]="url" appImgFallback />
 * Opcional: <img [src]="url" [appImgFallback]="otraUrl" />
 * SSR-safe: solo actúa ante el evento error del navegador.
 */
@Directive({
  selector: 'img[appImgFallback]',
  standalone: true,
})
export class ImgFallbackDirective {
  readonly appImgFallback = input<string>(PRODUCT_PLACEHOLDER);

  private el = inject(ElementRef);
  private swapped = false;

  @HostListener('error')
  onError(): void {
    const img = this.el.nativeElement as HTMLImageElement;
    const fallback = this.appImgFallback();
    if (!fallback || this.swapped || !img.src || img.src === fallback) return;
    this.swapped = true;
    // NgOptimizedImage genera srcset: hay que quitarlo o el navegador
    // puede ignorar el src sustituido y mantener la candidata rota.
    img.removeAttribute('srcset');
    img.src = fallback;
  }
}
