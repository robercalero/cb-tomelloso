import request from 'supertest';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import { AppModule } from '../src/app.module';
import { MailService } from '../src/mail/mail.service';
import { PaymentsService } from '../src/shop/payments/payments.service';
import { createMailMock, createStripeMock, schemaExists } from './utils/test-app';

describe('Throttling / Rate limiting (e2e)', () => {
  async function bootWithEnv(nodeEnv: string, throttleDisabled: string): Promise<INestApplication> {
    const exists = await schemaExists();
    const dbSync = exists ? 'false' : 'true';
    const prevNodeEnv = process.env.NODE_ENV;
    const prevDisabled = process.env.THROTTLE_DISABLED;
    const prevSync = process.env.DB_SYNC;

    process.env.NODE_ENV = nodeEnv;
    process.env.THROTTLE_DISABLED = throttleDisabled;
    process.env.DB_SYNC = dbSync;

    try {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(MailService)
        .useValue(createMailMock())
        .overrideProvider(PaymentsService)
        .useValue(createStripeMock())
        .overrideProvider(ConfigService)
        .useValue({
          get: (key: string, defaultVal?: unknown) => {
            if (key === 'NODE_ENV') return nodeEnv;
            if (key === 'THROTTLE_DISABLED') return throttleDisabled;
            if (key === 'DB_SYNC') return dbSync;
            return process.env[key] ?? defaultVal;
          },
        })
        .compile();

      const app = moduleRef.createNestApplication();
      app.setGlobalPrefix('api/v1');
      await app.init();
      return app;
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      process.env.THROTTLE_DISABLED = prevDisabled;
      process.env.DB_SYNC = prevSync;
    }
  }

  it('aplica rate limiting en NODE_ENV=test cuando THROTTLE_DISABLED=false', async () => {
    const app = await bootWithEnv('test', 'false');
    try {
      const server = app.getHttpServer() as Server;
      // POST /auth/login tiene @Throttle({ default: { ttl: 60000, limit: 5 } })
      for (let i = 0; i < 5; i++) {
        await request(server)
          .post('/api/v1/auth/login')
          .send({ email: 'nadie@test.local', password: 'wrong' })
          .expect(401);
      }

      await request(server)
        .post('/api/v1/auth/login')
        .send({ email: 'nadie@test.local', password: 'wrong' })
        .expect(429);
    } finally {
      await app.close();
    }
  });

  it('NO desactiva el throttling fuera de test aunque THROTTLE_DISABLED=true', async () => {
    const app = await bootWithEnv('development', 'true');
    try {
      const server = app.getHttpServer() as Server;
      for (let i = 0; i < 5; i++) {
        await request(server)
          .post('/api/v1/auth/login')
          .send({ email: 'nadie@test.local', password: 'wrong' })
          .expect(401);
      }

      await request(server)
        .post('/api/v1/auth/login')
        .send({ email: 'nadie@test.local', password: 'wrong' })
        .expect(429);
    } finally {
      await app.close();
    }
  });

  it('mantiene el throttling activo con NODE_ENV=production', async () => {
    const app = await bootWithEnv('production', 'true');
    try {
      const server = app.getHttpServer() as Server;
      for (let i = 0; i < 5; i++) {
        await request(server)
          .post('/api/v1/auth/login')
          .send({ email: 'nadie@test.local', password: 'wrong' })
          .expect(401);
      }

      await request(server)
        .post('/api/v1/auth/login')
        .send({ email: 'nadie@test.local', password: 'wrong' })
        .expect(429);
    } finally {
      await app.close();
    }
  });

  it('/auth/refresh tiene un límite de 10 por minuto', async () => {
    const app = await bootWithEnv('test', 'false');
    try {
      const server = app.getHttpServer() as Server;
      for (let i = 0; i < 10; i++) {
        await request(server)
          .post('/api/v1/auth/refresh')
          .send({ refreshToken: 'token.invalido.x' })
          .expect(401);
      }

      await request(server)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: 'token.invalido.x' })
        .expect(429);
    } finally {
      await app.close();
    }
  });

  it('/contact tiene un límite de 3 por minuto', async () => {
    const app = await bootWithEnv('test', 'false');
    try {
      const server = app.getHttpServer() as Server;
      const message = {
        name: 'Ana',
        email: 'ana@test.local',
        message: 'Consulta de prueba',
      };
      for (let i = 0; i < 3; i++) {
        await request(server).post('/api/v1/contact').send(message).expect(201);
      }

      await request(server).post('/api/v1/contact').send(message).expect(429);
    } finally {
      await app.close();
    }
  });
});
