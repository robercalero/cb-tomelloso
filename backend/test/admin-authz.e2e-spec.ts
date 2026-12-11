import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import { UsersService } from '../src/users/users.service';
import {
  createTestApp,
  resetDatabase,
  uniqueEmail,
  type TestContext,
} from './utils/test-app';
import { collectAdminRoutes, concretePath, type AdminRoute } from './utils/admin-routes';

describe('Autorización de endpoints administrativos (e2e)', () => {
  let ctx: TestContext;
  let app: INestApplication;
  let http: Server;
  let users: UsersService;
  let routes: AdminRoute[];

  const password = 'Secreta123!';

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;
    http = ctx.http;
    users = app.get(UsersService);
    routes = collectAdminRoutes(app);
    // La lista se genera desde los controladores, no se mantiene a mano.
    console.log(
      ['Rutas administrativas detectadas:', ...routes.map((r) => `${r.method} ${r.path}`)].join('\n  '),
    );
  });

  afterAll(async () => {
    if (ctx?.app) await ctx.app.close();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.ds);
  });

  async function tokenFor(role: 'admin' | 'socio'): Promise<string> {
    const user = await users.create({
      email: uniqueEmail(role),
      password,
      name: `Usuario ${role}`,
      role,
      isActive: true,
    });
    const res = await request(http)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password })
      .expect(200);
    return res.body.accessToken as string;
  }

  function call(route: AdminRoute, token?: string) {
    const verb = route.method.toLowerCase();
    // Supertest expone un método por verbo; el inventario ya usa el enum de Nest.
    const req = (request(http) as any)[verb](concretePath(route.path));
    if (token) req.set('Authorization', `Bearer ${token}`);
    if (route.method !== 'GET' && route.method !== 'DELETE') req.send({});
    return req;
  }

  it('encuentra los endpoints administrativos esperados', () => {
    expect(routes.length).toBeGreaterThan(0);
    const paths = routes.map((r) => `${r.method} ${r.path}`);
    expect(paths).toEqual(
      expect.arrayContaining([
        'GET /api/v1/contact',
        'GET /api/v1/shop/orders',
        'GET /api/v1/users',
        'POST /api/v1/news',
        'POST /api/v1/shop/products',
      ]),
    );
    for (const route of routes) {
      expect(route.roles).toContain('admin');
      expect(route.guards).toEqual(expect.arrayContaining(['JwtAuthGuard', 'RolesGuard']));
    }
  });

  it('todos los endpoints administrativos devuelven 401 sin token', async () => {
    for (const route of routes) {
      const res = await call(route);
      expect({ route: `${route.method} ${route.path}`, status: res.status }).toEqual({
        route: `${route.method} ${route.path}`,
        status: 401,
      });
    }
  });

  it('todos los endpoints administrativos devuelven 403 con un usuario no admin', async () => {
    const token = await tokenFor('socio');
    for (const route of routes) {
      const res = await call(route, token);
      expect({ route: `${route.method} ${route.path}`, status: res.status }).toEqual({
        route: `${route.method} ${route.path}`,
        status: 403,
      });
    }
  });

  it('un admin supera la autorización en todos los endpoints', async () => {
    const token = await tokenFor('admin');
    const blocked: string[] = [];
    const serverErrors: string[] = [];

    for (const route of routes) {
      const res = await call(route, token);
      const label = `${route.method} ${route.path} -> ${res.status}`;
      if (res.status === 401 || res.status === 403) blocked.push(label);
      if (res.status >= 500) serverErrors.push(label);
    }

    expect(blocked).toEqual([]);
    expect(serverErrors).toEqual([]);
  });
});
