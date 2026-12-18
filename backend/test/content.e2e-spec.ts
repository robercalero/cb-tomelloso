import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { News } from '../src/news/entities/news.entity';
import { Team } from '../src/teams/entities/team.entity';
import { Player } from '../src/players/entities/player.entity';
import { ContactMessage } from '../src/contact/entities/contact-message.entity';
import { UsersService } from '../src/users/users.service';
import { createTestApp, resetDatabase, uniqueEmail, type TestContext } from './utils/test-app';

describe('Contenido público, validación y errores (e2e)', () => {
  let ctx: TestContext;
  let app: INestApplication;
  let ds: DataSource;
  let users: UsersService;

  const password = 'Secreta123!';

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;
    ds = ctx.ds;
    users = app.get(UsersService);
  });

  afterAll(async () => {
    if (ctx?.app) await ctx.app.close();
  });

  beforeEach(async () => {
    await resetDatabase(ds);
    jest.clearAllMocks();
  });

  async function tokenFor(role: 'admin' | 'editor' | 'socio' | 'visitante') {
    const user = await users.create({
      email: uniqueEmail(role),
      password,
      name: `Usuario ${role}`,
      role,
      isActive: true,
    });
    const res = await request(ctx.http)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password })
      .expect(200);
    return { user, token: res.body.accessToken as string };
  }

  function newsPayload(overrides: Record<string, unknown> = {}) {
    const slug = `noticia-${Math.random().toString(36).slice(2)}`;
    return {
      title: 'Gran victoria del senior',
      slug,
      excerpt: 'Resumen de la victoria',
      content: 'Contenido completo de la noticia',
      category: 'resultado',
      isPublished: true,
      ...overrides,
    };
  }

  describe('Noticias', () => {
    it('solo expone publicadas en listado y detalle; los borradores son privados', async () => {
      const { token } = await tokenFor('editor');

      const published = await request(ctx.http)
        .post('/api/v1/news')
        .set('Authorization', `Bearer ${token}`)
        .send(newsPayload({ title: 'Publicada' }))
        .expect(201);

      const draft = await request(ctx.http)
        .post('/api/v1/news')
        .set('Authorization', `Bearer ${token}`)
        .send(newsPayload({ title: 'Borrador', isPublished: false }))
        .expect(201);

      const list = await request(ctx.http).get('/api/v1/news').expect(200);
      expect(list.body.total).toBe(1);
      expect(list.body.data.map((n: News) => n.id)).toEqual([published.body.id]);

      // El detalle público de un borrador no existe.
      await request(ctx.http).get(`/api/v1/news/${draft.body.slug}`).expect(404);
      const detail = await request(ctx.http).get(`/api/v1/news/${published.body.slug}`).expect(200);
      expect(detail.body.title).toBe('Publicada');

      // Listar borradores sin token: 403; como editor: permitido.
      await request(ctx.http).get('/api/v1/news?isPublished=false').expect(403);
      const drafts = await request(ctx.http)
        .get('/api/v1/news?isPublished=false')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(drafts.body.total).toBe(1);
      expect(drafts.body.data[0].id).toBe(draft.body.id);
    });

    it('registra visitas solo en noticias publicadas', async () => {
      const { token } = await tokenFor('editor');
      const published = await request(ctx.http)
        .post('/api/v1/news')
        .set('Authorization', `Bearer ${token}`)
        .send(newsPayload())
        .expect(201);
      const draft = await request(ctx.http)
        .post('/api/v1/news')
        .set('Authorization', `Bearer ${token}`)
        .send(newsPayload({ isPublished: false }))
        .expect(201);

      await request(ctx.http).post(`/api/v1/news/${published.body.slug}/view`).expect(204);
      await request(ctx.http).post(`/api/v1/news/${draft.body.slug}/view`).expect(404);

      const repo = ds.getRepository(News);
      expect((await repo.findOneByOrFail({ id: published.body.id })).views).toBe(1);
      expect((await repo.findOneByOrFail({ id: draft.body.id })).views).toBe(0);
    });

    it('valida DTOs, rechaza campos desconocidos y aplica roles en escritura', async () => {
      const { token: editorToken } = await tokenFor('editor');
      const { token: visitorToken } = await tokenFor('visitante');
      const { token: adminToken } = await tokenFor('admin');

      // Falta el slug.
      await request(ctx.http)
        .post('/api/v1/news')
        .set('Authorization', `Bearer ${editorToken}`)
        .send({ title: 'Sin slug', excerpt: 'x', content: 'y' })
        .expect(400);

      // Campo no declarado en el DTO (forbidNonWhitelisted).
      await request(ctx.http)
        .post('/api/v1/news')
        .set('Authorization', `Bearer ${editorToken}`)
        .send({ ...newsPayload(), hacks: true })
        .expect(400);

      // Un visitante no escribe.
      await request(ctx.http)
        .post('/api/v1/news')
        .set('Authorization', `Bearer ${visitorToken}`)
        .send(newsPayload())
        .expect(403);

      // Solo un admin puede borrar (soft delete → deja de ser público).
      const created = await request(ctx.http)
        .post('/api/v1/news')
        .set('Authorization', `Bearer ${editorToken}`)
        .send(newsPayload())
        .expect(201);

      await request(ctx.http)
        .delete(`/api/v1/news/${created.body.id}`)
        .set('Authorization', `Bearer ${editorToken}`)
        .expect(403);

      await request(ctx.http)
        .delete(`/api/v1/news/${created.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(204);

      await request(ctx.http).get(`/api/v1/news/${created.body.slug}`).expect(404);
    });
  });

  describe('Equipos y jugadores', () => {
    it('el listado público filtra equipos y jugadores inactivos', async () => {
      const teamRepo = ds.getRepository(Team);
      const playerRepo = ds.getRepository(Player);

      const activeTeam = await teamRepo.save(
        teamRepo.create({ name: 'Senior', category: 'Senior Autonómica', season: '2025/26', isActive: true }),
      );
      const inactiveTeam = await teamRepo.save(
        teamRepo.create({ name: 'Cadete', category: 'Cadete', season: '2025/26', isActive: false }),
      );

      await playerRepo.save([
        playerRepo.create({ teamId: activeTeam.id, name: 'Activo', surname: 'Uno', dorsal: 1, isActive: true }),
        playerRepo.create({ teamId: activeTeam.id, name: 'Baja', surname: 'Dos', dorsal: 2, isActive: false }),
        playerRepo.create({ teamId: inactiveTeam.id, name: 'Otro', surname: 'Tres', dorsal: 3, isActive: true }),
      ]);

      const res = await request(ctx.http).get('/api/v1/teams').expect(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].name).toBe('Senior');
      expect(res.body[0].players).toHaveLength(1);
      expect(res.body[0].players[0].name).toBe('Activo');
    });

    it('valida la categoría del equipo y protege la escritura', async () => {
      const { token: editorToken } = await tokenFor('editor');
      const { token: visitorToken } = await tokenFor('visitante');

      await request(ctx.http)
        .post('/api/v1/teams')
        .set('Authorization', `Bearer ${editorToken}`)
        .send({ name: 'Senior', category: 'Categoría Inventada', season: '2025/26' })
        .expect(400);

      await request(ctx.http)
        .post('/api/v1/teams')
        .set('Authorization', `Bearer ${visitorToken}`)
        .send({ name: 'Senior', category: 'Senior Autonómica', season: '2025/26' })
        .expect(403);

      const created = await request(ctx.http)
        .post('/api/v1/teams')
        .set('Authorization', `Bearer ${editorToken}`)
        .send({ name: 'Senior', category: 'Senior Autonómica', season: '2025/26' })
        .expect(201);
      expect(created.body.name).toBe('Senior');
    });
  });

  describe('Contacto', () => {
    it('guarda el mensaje, envía los correos y valida la entrada', async () => {
      const created = await request(ctx.http)
        .post('/api/v1/contact')
        .send({
          name: 'Juan Pérez',
          email: 'juan@test.local',
          subject: 'socio',
          message: 'Quiero información para hacerme socio.',
        })
        .expect(201);

      expect(created.body.isRead).toBe(false);
      expect(created.body.isActive).toBe(true);
      expect(ctx.mail.sendContactConfirmation).toHaveBeenCalledTimes(1);
      expect(ctx.mail.notifyAdminNewContact).toHaveBeenCalledTimes(1);

      await request(ctx.http)
        .post('/api/v1/contact')
        .send({ name: 'Mal', email: 'no-es-email', message: 'x' })
        .expect(400);

      await request(ctx.http)
        .post('/api/v1/contact')
        .send({ name: 'Mal', email: 'ok@test.local', subject: 'inventado', message: 'x' })
        .expect(400);
    });

    it('GET /contact devuelve exactamente los mensajes activos', async () => {
      const { token: adminToken } = await tokenFor('admin');
      const repo = ds.getRepository(ContactMessage);

      const activeA = await repo.save(
        repo.create({
          name: 'Activa A',
          email: 'activa.a@test.local',
          subject: 'general',
          message: 'Mensaje activo A',
          isRead: false,
          isActive: true,
        }),
      );
      const inactive = await repo.save(
        repo.create({
          name: 'Inactiva',
          email: 'inactiva@test.local',
          subject: 'general',
          message: 'Mensaje inactivo',
          isRead: false,
          isActive: false,
        }),
      );
      const activeB = await repo.save(
        repo.create({
          name: 'Activa B',
          email: 'activa.b@test.local',
          subject: 'general',
          message: 'Mensaje activo B',
          isRead: false,
          isActive: true,
        }),
      );

      const res = await request(ctx.http)
        .get('/api/v1/contact')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const ids = res.body.map((m: ContactMessage) => m.id).sort((a: number, b: number) => a - b);
      expect(ids).toEqual([activeA.id, activeB.id].sort((a, b) => a - b));
      expect(ids).not.toContain(inactive.id);
    });

    it('el listado de mensajes está restringido a admin y el borrado es lógico', async () => {
      const { token: adminToken } = await tokenFor('admin');
      const { token: visitorToken } = await tokenFor('visitante');

      const created = await request(ctx.http)
        .post('/api/v1/contact')
        .send({ name: 'Ana', email: 'ana@test.local', message: 'Hola' })
        .expect(201);

      await request(ctx.http)
        .get('/api/v1/contact')
        .set('Authorization', `Bearer ${visitorToken}`)
        .expect(403);

      const list = await request(ctx.http)
        .get('/api/v1/contact')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(list.body.map((m: ContactMessage) => m.id)).toContain(created.body.id);

      await request(ctx.http)
        .delete(`/api/v1/contact/${created.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(204);

      const after = await request(ctx.http)
        .get('/api/v1/contact')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(after.body.map((m: ContactMessage) => m.id)).not.toContain(created.body.id);

      // La fila sigue existiendo (soft delete).
      const row = await ds.getRepository(ContactMessage).findOneByOrFail({ id: created.body.id });
      expect(row.isActive).toBe(false);
    });
  });

  describe('Errores genéricos', () => {
    it('devuelve 404 en recursos inexistentes y rutas desconocidas', async () => {
      await request(ctx.http).get('/api/v1/news/no-existe-esta-noticia').expect(404);
      await request(ctx.http).get('/api/v1/teams/99999').expect(404);
      await request(ctx.http).get('/api/v1/ruta-inexistente').expect(404);
    });

    it('devuelve 400 con identificadores no numéricos', async () => {
      await request(ctx.http).get('/api/v1/teams/abc').expect(400);
    });
  });
});
