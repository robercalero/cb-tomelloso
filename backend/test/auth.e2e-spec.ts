import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { UsersService } from '../src/users/users.service';
import { compareRefreshToken } from '../src/users/users.service';
import {
  createTestApp,
  resetDatabase,
  uniqueEmail,
  type TestContext,
} from './utils/test-app';

describe('Auth y autorización (e2e)', () => {
  let ctx: TestContext;
  let app: INestApplication;
  let users: UsersService;

  const password = 'Secreta123!';

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;
    users = app.get(UsersService);
  });

  afterAll(async () => {
    if (ctx?.app) await ctx.app.close();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.ds);
  });

  async function createUser(
    role: 'admin' | 'editor' | 'socio' | 'visitante',
    isActive = true,
    email = uniqueEmail(role),
  ) {
    return users.create({ email, password, name: `Usuario ${role}`, role, isActive });
  }

  async function login(email: string, pass = password) {
    const res = await request(ctx.http)
      .post('/api/v1/auth/login')
      .send({ email, password: pass })
      .expect(200);
    return res.body as { accessToken: string; refreshToken: string; user: Record<string, unknown> };
  }

  it('registra un visitante y no expone el hash de contraseña', async () => {
    const email = uniqueEmail('registro');
    const res = await request(ctx.http)
      .post('/api/v1/auth/register')
      .send({ email, password, name: 'Nuevo Visitante' })
      .expect(201);

    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.refreshToken).toEqual(expect.any(String));
    expect(res.body.user).toMatchObject({ email, role: 'visitante' });
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
  });

  it('rechaza registro duplicado e inválido', async () => {
    const email = uniqueEmail('duplicado');
    await request(ctx.http)
      .post('/api/v1/auth/register')
      .send({ email, password, name: 'Primero' })
      .expect(201);

    await request(ctx.http)
      .post('/api/v1/auth/register')
      .send({ email, password, name: 'Segundo' })
      .expect(409);

    await request(ctx.http)
      .post('/api/v1/auth/register')
      .send({ email: uniqueEmail('corto'), password: '123', name: 'X' })
      .expect(400);
  });

  it('login correcto, perfil autenticado y credenciales incorrectas', async () => {
    const user = await createUser('socio');
    const tokens = await login(user.email);
    expect(tokens.user).toMatchObject({ id: user.id, role: 'socio' });

    const me = await request(ctx.http)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .expect(200);
    expect(me.body).toMatchObject({ id: user.id, email: user.email, role: 'socio' });

    await request(ctx.http)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: 'incorrecta' })
      .expect(401);

    await request(ctx.http)
      .post('/api/v1/auth/login')
      .send({ email: uniqueEmail('nadie'), password })
      .expect(401);
  });

  it('un usuario inactivo no puede iniciar sesión ni usar un token previo', async () => {
    const user = await createUser('socio');
    const tokens = await login(user.email);

    await users.remove(user.id);

    await request(ctx.http)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password })
      .expect(401);

    await request(ctx.http)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .expect(401);
  });

  it('un visitante no puede ejecutar operaciones administrativas', async () => {
    const user = await createUser('visitante');
    const tokens = await login(user.email);

    await request(ctx.http)
      .get('/api/v1/admin/stats')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .expect(403);

    await request(ctx.http)
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .expect(403);

    await request(ctx.http)
      .post('/api/v1/news')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .send({ title: 'Intento', content: 'x', category: 'club' })
      .expect(403);
  });

  it('un editor puede gestionar contenido pero no listar usuarios', async () => {
    const editor = await createUser('editor');
    const tokens = await login(editor.email);

    await request(ctx.http)
      .get('/api/v1/admin/stats')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .expect(200);

    await request(ctx.http)
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .expect(403);
  });

  it('un admin accede a usuarios y el hash de contraseña queda excluido', async () => {
    const admin = await createUser('admin');
    const tokens = await login(admin.email);

    const res = await request(ctx.http)
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .expect(200);

    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBe(1);
    expect(res.body[0].email).toBe(admin.email);
    expect(res.body[0].passwordHash).toBeUndefined();
    expect(res.body[0].refreshToken).toBeUndefined();
  });

  it('rechaza peticiones sin token, con token manipulado o rol elevado por payload', async () => {
    await request(ctx.http).get('/api/v1/admin/stats').expect(401);
    await request(ctx.http)
      .get('/api/v1/admin/stats')
      .set('Authorization', 'Bearer no.es.un.jwt')
      .expect(401);

    // Un token válido de visitante no sirve aunque el cliente manipule cabeceras.
    const user = await createUser('visitante');
    const tokens = await login(user.email);
    await request(ctx.http)
      .get('/api/v1/admin/stats')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .set('X-Role', 'admin')
      .expect(403);
  });

  it('rota el refresh token y lo invalida al cerrar sesión', async () => {
    const user = await createUser('socio');
    const tokens = await login(user.email);

    const refreshed = await request(ctx.http)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: tokens.refreshToken })
      .expect(200);

    expect(refreshed.body.refreshToken).not.toBe(tokens.refreshToken);

    // El refresh anterior ya no es válido.
    await request(ctx.http)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: tokens.refreshToken })
      .expect(401);

    await request(ctx.http)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${refreshed.body.accessToken}`)
      .expect(204);

    await request(ctx.http)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refreshed.body.refreshToken })
      .expect(401);

    const stored = await users.findByEmail(user.email);
    expect(stored?.refreshToken).toBeNull();
  });

  it('el refresh token se guarda hasheado (sha256+bcrypt), no en claro', async () => {
    const user = await createUser('socio');
    const tokens = await login(user.email);
    const stored = await users.findByEmail(user.email);

    expect(stored?.refreshToken).toBeTruthy();
    expect(stored?.refreshToken).not.toContain(tokens.refreshToken);
    await expect(compareRefreshToken(tokens.refreshToken, stored!.refreshToken!)).resolves.toBe(true);
  });

  it('dos renovaciones consecutivas en el mismo segundo generan tokens distintos con jti único e invalidan los previos', async () => {
    const user = await createUser('socio');
    const initial = await login(user.email);

    const first = await request(ctx.http)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: initial.refreshToken })
      .expect(200);

    const second = await request(ctx.http)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: first.body.refreshToken })
      .expect(200);

    expect(first.body.refreshToken).not.toBe(initial.refreshToken);
    expect(second.body.refreshToken).not.toBe(first.body.refreshToken);
    expect(second.body.refreshToken).not.toBe(initial.refreshToken);

    const decodePayload = (jwt: string) =>
      JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8')) as { jti?: string };
    const jti0 = decodePayload(initial.refreshToken).jti;
    const jti1 = decodePayload(first.body.refreshToken).jti;
    const jti2 = decodePayload(second.body.refreshToken).jti;
    expect(jti0).toBeTruthy();
    expect(jti1).toBeTruthy();
    expect(jti2).toBeTruthy();
    expect(new Set([jti0, jti1, jti2]).size).toBe(3);

    // Ni el token inicial ni el primero siguen siendo válidos tras la segunda rotación.
    await request(ctx.http)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: initial.refreshToken })
      .expect(401);

    await request(ctx.http)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: first.body.refreshToken })
      .expect(401);

    // Un token malformado o manipulado también devuelve 401.
    await request(ctx.http)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: 'no.es.valido' })
      .expect(401);
  });
});
