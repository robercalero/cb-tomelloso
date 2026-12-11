import { ClassSerializerInterceptor, INestApplication, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import type { Server } from 'node:http';
import { createConnection } from 'mysql2/promise';
import { AppModule } from '../../src/app.module';
import { MailService } from '../../src/mail/mail.service';
import { PaymentsService } from '../../src/shop/payments/payments.service';

export interface StripeMockState {
  /** Evento que devolverá `constructEvent`. Si no se define, parsea el payload. */
  event?: Record<string, unknown>;
  /** Firma considerada válida. Si no se define, acepta cualquiera. */
  validSignature?: string;
}

export function createMailMock() {
  return {
    sendOrderConfirmation: jest.fn().mockResolvedValue(undefined),
    sendOrderShipped: jest.fn().mockResolvedValue(undefined),
    notifyAdminNewOrder: jest.fn().mockResolvedValue(undefined),
    sendContactConfirmation: jest.fn().mockResolvedValue(undefined),
    notifyAdminNewContact: jest.fn().mockResolvedValue(undefined),
    sendMemberWelcome: jest.fn().mockResolvedValue(undefined),
  };
}

export function createStripeMock(state: StripeMockState = {}) {
  return {
    // jest.fn permite comprobar que la firma se valida con el Buffer en bruto.
    constructEvent: jest.fn((payload: Buffer, signature: string) => {
      if (state.validSignature && signature !== state.validSignature) {
        throw new Error('Invalid signature');
      }
      return state.event ?? JSON.parse(payload.toString());
    }),
    createCheckoutSession: jest.fn().mockImplementation((dto: { orderId: number }) =>
      Promise.resolve({
        url: 'https://checkout.stripe.test/session',
        sessionId: 'cs_test_mock',
        orderId: dto.orderId,
      }),
    ),
  };
}

export interface TestContext {
  app: INestApplication;
  ds: DataSource;
  http: Server;
  mail: ReturnType<typeof createMailMock>;
  stripe: ReturnType<typeof createStripeMock>;
  stripeState: StripeMockState;
}

/**
 * Comprueba si el esquema ya fue creado en esta ejecución.
 *
 * TypeORM NO puede volver a sincronizar un esquema existente con el índice
 * único `uq_player_dorsal_team` (MariaDB lo necesita para la FK de team_id):
 * `synchronize` intenta recrear el índice y falla. Por eso solo el primer
 * suite sincroniza; el resto reutiliza el esquema y limpia datos con TRUNCATE.
 */
export async function schemaExists(): Promise<boolean> {
  const connection = await createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USERNAME || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME,
  });
  try {
    const [rows] = await connection.query(
      "SELECT COUNT(*) AS total FROM information_schema.tables WHERE table_schema = ? AND table_name = 'users'",
      [process.env.DB_NAME],
    );
    return Number((rows as { total: number }[])[0].total) > 0;
  } finally {
    await connection.end();
  }
}

export async function createTestApp(stripeState: StripeMockState = {}): Promise<TestContext> {
  const exists = await schemaExists();
  process.env.DB_SYNC = exists ? 'false' : 'true';

  const mail = createMailMock();
  const stripe = createStripeMock(stripeState);

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailService)
    .useValue(mail)
    .overrideProvider(PaymentsService)
    .useValue(stripe)
    .compile();

  const app = moduleRef.createNestApplication({ rawBody: true });
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));
  await app.init();

  const ds = app.get(DataSource);
  // El esquema se crea automáticamente al abrir la conexión (DB_SYNC=true).
  // NO se usa `synchronize(true)` por suite: el DROP de toda la base falla en
  // MariaDB por el orden de FKs/índices. La limpieza de datos va en
  // `resetDatabase()` (TRUNCATE con FOREIGN_KEY_CHECKS=0) por test.

  return { app, ds, http: app.getHttpServer() as Server, mail, stripe, stripeState };
}

export async function resetDatabase(ds: DataSource): Promise<void> {
  const runner = ds.createQueryRunner();
  await runner.connect();
  try {
    await runner.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const metadata of [...ds.entityMetadatas].reverse()) {
      await runner.query(`TRUNCATE TABLE \`${metadata.tableName}\``);
    }
    await runner.query('SET FOREIGN_KEY_CHECKS = 1');
  } finally {
    await runner.release();
  }
}

export function uniqueEmail(prefix = 'user'): string {
  return `${prefix}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}@test.local`;
}
