/**
 * Variables de entorno aisladas para la suite e2e.
 *
 * Se carga el `.env` real para reutilizar host/puerto/credenciales locales,
 * pero SIEMPRE se fuerza una base de datos cuyo nombre termina en `_test`.
 * `SEED_ENABLED=false` evita que los seeds de demostración contaminen los
 * fixtures de los tests.
 */
import { config } from 'dotenv';
import { resolve } from 'node:path';

config({ path: resolve(__dirname, '../.env') });

const testDb = process.env.TEST_DB_NAME || 'cbtomelloso_test';
if (!testDb.endsWith('_test')) {
  throw new Error(`TEST_DB_NAME debe terminar en _test (recibido: ${testDb})`);
}

process.env.NODE_ENV = 'test';
process.env.DB_NAME = testDb;
// Fase B del plan MySQL: con E2E_PRESERVE_SCHEMA=true se conserva el
// esquema creado desde schema.sql + migraciones y NO se sincroniza.
process.env.DB_SYNC = process.env.E2E_PRESERVE_SCHEMA === 'true' ? 'false' : 'true';
process.env.DB_LOGGING = 'false';
process.env.SEED_ENABLED = 'false';
process.env.THROTTLE_DISABLED = 'true';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret';
process.env.JWT_EXPIRES_IN = '15m';
process.env.JWT_REFRESH_EXPIRES_IN = '7d';
process.env.STRIPE_SECRET_KEY = 'sk_test_placeholder';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret';
process.env.ADMIN_EMAIL = 'admin@test.local';
