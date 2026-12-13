import { ChangeDetectionStrategy, Component, signal, computed, inject, PLATFORM_ID, OnInit, DestroyRef } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

// Evento del prompt de instalacion PWA (no existe en lib.dom como tipo).
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_KEY = 'pwa_banner_dismissed_at';
const DISMISS_TTL_MS = 30 * 24 * 60 * 60 * 1000;

@Component({
  selector: 'app-pwa-install-banner',
  standalone: true,
  template: `
    @if (showBanner()) {
      <div class="pwa-banner" role="banner" aria-label="Instalar aplicación">
        <div class="pwa-banner__content">
          <img src="assets/icons/icon-72x72.svg" alt="CB Tomelloso" class="pwa-banner__icon" width="40" height="40" loading="lazy" />
          <div class="pwa-banner__text">
            <strong>Instala la app del CB Tomelloso</strong>
            <span>Acceso rápido desde tu móvil</span>
          </div>
        </div>
        <div class="pwa-banner__actions">
          <button type="button" class="pwa-banner__btn pwa-banner__btn--install" (click)="install()">Instalar</button>
          <button type="button" class="pwa-banner__btn pwa-banner__btn--dismiss" (click)="dismiss()" aria-label="Cerrar aviso de instalación">✕</button>
        </div>
      </div>
    }
  `,
  styles: [`
    .pwa-banner {
      position: fixed; bottom: 0; left: 0; right: 0;
      background: var(--color-dark, #1a1a2e); color: white;
      padding: 0.75rem 1rem;
      display: flex; align-items: center; justify-content: space-between;
      gap: 1rem; z-index: 9999;
      box-shadow: 0 -2px 12px rgba(0,0,0,0.3);
    }
    .pwa-banner__content { display: flex; align-items: center; gap: 0.75rem; flex: 1; }
    .pwa-banner__icon { width: 40px; height: 40px; border-radius: 8px; flex-shrink: 0; }
    .pwa-banner__text { display: flex; flex-direction: column; }
    .pwa-banner__text strong { font-size: 0.85rem; }
    .pwa-banner__text span { font-size: 0.75rem; opacity: 0.8; }
    .pwa-banner__actions { display: flex; align-items: center; gap: 0.5rem; flex-shrink: 0; }
    .pwa-banner__btn {
      border: none; border-radius: 6px; padding: 0.5rem 1rem;
      font-weight: 600; cursor: pointer; font-size: 0.8rem;
    }
    .pwa-banner__btn--install { background: var(--color-accent); color: #1a1a1a; }
    .pwa-banner__btn--dismiss {
      background: transparent; color: rgba(255,255,255,0.6);
      padding: 0.5rem; font-size: 1.1rem;
    }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PwaInstallBannerComponent implements OnInit {
  private deferredPrompt = signal<BeforeInstallPromptEvent | null>(null);
  private dismissed = signal(false);
  readonly showBanner = computed(() => this.deferredPrompt() !== null && !this.dismissed());
  private platformId = inject(PLATFORM_ID);
  private destroyRef = inject(DestroyRef);

  private onBeforeInstallPrompt = (e: Event): void => {
    e.preventDefault();
    this.dismissed.set(this.isDismissedRecently());
    this.deferredPrompt.set(e as BeforeInstallPromptEvent);
  };

  private onAppInstalled = (): void => {
    this.deferredPrompt.set(null);
  };

  ngOnInit(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    try {
      if (this.isDismissedRecently()) {
        this.dismissed.set(true);
      }
    } catch { /* almacenamiento no disponible: se muestra con normalidad */ }
    window.addEventListener('beforeinstallprompt', this.onBeforeInstallPrompt);
    window.addEventListener('appinstalled', this.onAppInstalled);
    // Remueve los handlers al destruir el componente.
    this.destroyRef.onDestroy(() => {
      window.removeEventListener('beforeinstallprompt', this.onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', this.onAppInstalled);
    });
  }

  install(): void {
    const prompt = this.deferredPrompt();
    if (!prompt) return;
    void prompt.prompt();
    void prompt.userChoice.then(() => this.deferredPrompt.set(null));
  }

  dismiss(): void {
    this.dismissed.set(true);
    if (isPlatformBrowser(this.platformId)) {
      try { localStorage.setItem(DISMISS_KEY, Date.now().toString()); } catch { /* sin almacenamiento */ }
    }
  }

  private isDismissedRecently(): boolean {
    try {
      const raw = localStorage.getItem(DISMISS_KEY);
      // Compatibilidad con la bandera antigua (sin fecha): respeta el descarte.
      if (raw === null) {
        const legacy = localStorage.getItem('pwa_banner_dismissed');
        return legacy !== null;
      }
      const dismissedAt = Number(raw);
      if (!Number.isFinite(dismissedAt)) return true;
      return Date.now() - dismissedAt < DISMISS_TTL_MS;
    } catch {
      return false;
    }
  }
}
