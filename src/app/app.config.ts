import {
  ApplicationConfig,
  provideZonelessChangeDetection,
  provideAppInitializer,
  LOCALE_ID,
  ErrorHandler,
  isDevMode,
  PLATFORM_ID,
  inject,
} from '@angular/core';
import { isPlatformServer } from '@angular/common';
import { provideRouter, withInMemoryScrolling, withViewTransitions } from '@angular/router';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import {
  provideClientHydration,
  withEventReplay,
  withNoIncrementalHydration,
} from '@angular/platform-browser';
import { provideServiceWorker } from '@angular/service-worker';
import { routes } from './app.routes';
import { authInterceptor } from './core/interceptors/auth.interceptor';
import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, catchError, of, timeout } from 'rxjs';
import { AuthService, AuthUser } from './core/services/auth.service';
import { getApiBaseUrl } from './core/utils/api-url.utils';

registerLocaleData(localeEs);

function initAuth(authService: AuthService, http: HttpClient, platformId: Object) {
  return async () => {
    if (isPlatformServer(platformId)) return;
    const token = authService.getAccessToken();
    if (!token) return;
    if (authService.isTokenExpired()) {
      const refreshed = await firstValueFrom(
        authService.refreshToken().pipe(catchError(() => of(null))),
      );
      if (!refreshed) return;
    }
    const user = await firstValueFrom(
      http.get<AuthUser>(`${getApiBaseUrl()}/auth/me`).pipe(
        timeout(5_000),
        catchError(() => of(null)),
      ),
    );
    if (user) authService.setCurrentUser(user);
  };
}

class ViewTransitionErrorHandler implements ErrorHandler {
  handleError(error: unknown): void {
    // Solo se degrada el aborto benigno de la transición (p. ej. clic
    // solapado o pestaña oculta): todo lo demás sigue siendo error real.
    if (
      error instanceof DOMException &&
      error.name === 'InvalidStateError' &&
      error.message.includes('Transition was aborted')
    ) {
      console.debug('[view-transition] transición abortada (benigno)');
      return;
    }
    console.error(error);
  }
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideZonelessChangeDetection(),
    provideRouter(
      routes,
      withViewTransitions({ skipInitialTransition: true }),
      withInMemoryScrolling({ scrollPositionRestoration: 'enabled', anchorScrolling: 'enabled' }),
    ),
    provideHttpClient(withFetch(), withInterceptors([authInterceptor])),
    provideClientHydration(withEventReplay(), withNoIncrementalHydration()),
    provideAnimationsAsync(),
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:3000',
    }),
    { provide: LOCALE_ID, useValue: 'es' },
    provideAppInitializer(() => {
      const authService = inject(AuthService);
      const http = inject(HttpClient);
      const platformId = inject(PLATFORM_ID);
      return initAuth(authService, http, platformId)();
    }),
    { provide: ErrorHandler, useClass: ViewTransitionErrorHandler },
  ],
};
