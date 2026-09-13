import { Directive, ElementRef, Renderer2, effect, inject, input, PLATFORM_ID, DestroyRef } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

@Directive({
  selector: '[appCounterAnim]',
  standalone: true
})
export class CounterAnimDirective {
  private el = inject(ElementRef);
  private renderer = inject(Renderer2);
  private platformId = inject(PLATFORM_ID);
  private destroyRef = inject(DestroyRef);

  readonly targetValue = input(0);
  readonly duration = input(2000);

  private previousTarget = 0;
  private rafId: number | null = null;
  private observer: IntersectionObserver | null = null;
  private pendingTarget: number | null = null;

  constructor() {
    // Limpieza: cancela el frame pendiente y desconecta el observer.
    this.destroyRef.onDestroy(() => {
      if (this.rafId !== null && isPlatformBrowser(this.platformId)) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      this.observer?.disconnect();
      this.observer = null;
    });

    effect(() => {
      const target = this.targetValue();
      if (target === 0 || !isPlatformBrowser(this.platformId)) return;
      if (target === this.previousTarget) return;
      this.previousTarget = target;
      this.animateWhenVisible(target);
    });
  }

  private animateWhenVisible(target: number): void {
    // Solo anima cuando el elemento es visible en el viewport.
    if (typeof IntersectionObserver === 'undefined') {
      this.animateCount(target);
      return;
    }
    this.pendingTarget = target;
    this.observer ??= new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting && this.pendingTarget !== null) {
          const t = this.pendingTarget;
          this.pendingTarget = null;
          this.observer?.disconnect();
          this.animateCount(t);
        }
      }
    }, { threshold: 0.2 });
    this.observer.disconnect();
    this.observer.observe(this.el.nativeElement);
  }

  private animateCount(target: number): void {
    // Cancela cualquier animacion previa antes de empezar una nueva.
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    const startTime = performance.now();
    const startValue = 0;

    const update = (currentTime: number) => {
      const elapsed = currentTime - startTime;
      const progress = Math.min(elapsed / this.duration(), 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = Math.floor(startValue + (target - startValue) * eased);

      this.renderer.setProperty(this.el.nativeElement, 'textContent', current);

      if (progress < 1) {
        this.rafId = requestAnimationFrame(update);
      } else {
        this.rafId = null;
        this.renderer.setProperty(this.el.nativeElement, 'textContent', target);
      }
    };

    this.rafId = requestAnimationFrame(update);
  }
}
