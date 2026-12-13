import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, map, of, switchMap } from 'rxjs';
import { AuthService } from '../services/auth.service';

export const authGuard: CanActivateFn = (route, state) => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const returnUrl = state.url.replace(/^\//, '');
  const requiredRoles = route.data?.['roles'] as string[] | undefined;

  const checkRoles = (role?: string): boolean => {
    if (!requiredRoles || requiredRoles.length === 0) return true;
    if (role && requiredRoles.includes(role)) return true;
    router.navigate(['/']);
    return false;
  };
  const toLogin = (): boolean => {
    router.navigate(['/admin/login'], { queryParams: { returnUrl } });
    return false;
  };

  if (!authService.isLoggedIn()) return toLogin();

  if (!authService.isTokenExpired()) {
    const userRole = authService.currentUser()?.role;
    if (userRole) return checkRoles(userRole);
    // Token válido pero usuario aún no cargado (p. ej. backend frío):
    // intentar cargarlo una vez antes de expulsar.
    return authService.ensureUserLoaded().pipe(
      map(user => {
        if (!user) return toLogin();
        return checkRoles(user.role);
      }),
    );
  }

  // Token caducado pero con refresh disponible: renovar una vez
  // antes de expulsar (evita bucle login→admin con backend frío).
  return authService.refreshToken().pipe(
    switchMap(res => (res ? authService.ensureUserLoaded() : of(null))),
    map(user => {
      if (!user) return toLogin();
      return checkRoles(user.role);
    }),
    catchError(() => of(toLogin())),
  );
};
