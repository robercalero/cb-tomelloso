import { routes } from './app.routes';
import { authGuard } from './core/guards/auth.guard';
import { shopRoutes } from './features/shop/shop.routes';

describe('configuración de rutas', () => {
  it('protege /admin con authGuard y roles de admin/editor', () => {
    const admin = routes.find(r => r.path === 'admin');
    expect(admin).toBeTruthy();
    expect(admin?.canActivate).toContain(authGuard);
    expect(admin?.data?.['roles']).toEqual(['admin', 'editor']);
  });

  it('el login de admin es público', () => {
    const login = routes.find(r => r.path === 'admin/login');
    expect(login).toBeTruthy();
    expect(login?.canActivate).toBeUndefined();
  });

  it('la tienda se carga de forma perezosa con checkout y pedido', () => {
    const shop = routes.find(r => r.path === 'tienda');
    expect(typeof shop?.loadChildren).toBe('function');
    const paths = shopRoutes.map(r => r.path);
    expect(paths).toContain('checkout');
    expect(paths).toContain('pedido/:orderNumber');
    expect(paths).toContain(':slug');
  });

  it('las rutas desconocidas redirigen a 404', () => {
    const wildcard = routes.find(r => r.path === '**');
    expect(wildcard?.redirectTo).toBe('404');
    expect(routes.find(r => r.path === '404')).toBeTruthy();
  });
});
