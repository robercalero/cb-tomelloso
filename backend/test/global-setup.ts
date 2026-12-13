/**
 * Recrea la base de datos de test antes de la suite.
 *
 * Salvaguarda: solo se elimina una base cuyo nombre termina en `_test`.
 * Nunca toca `cbtomelloso` (base real).
 */
import { config } from 'dotenv';
import { resolve } from 'node:path';
import { createConnection } from 'mysql2/promise';

export default async function globalSetup(): Promise<void> {
  config({ path: resolve(__dirname, '../.env') });

  const dbName = process.env.TEST_DB_NAME || 'cbtomelloso_test';
  if (!dbName.endsWith('_test')) {
    throw new Error(`Negativa a recrear una base que no termine en _test: ${dbName}`);
  }

  const connection = await createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USERNAME || 'root',
    password: process.env.DB_PASSWORD || '',
  });

  try {
    if (process.env.E2E_PRESERVE_SCHEMA === 'true') {
      // Fase B del plan MySQL: conservar el esquema creado desde
      // database/schema.sql y las migraciones. Solo se crea si no existe.
      await connection.query(
        `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
      );
      return;
    }
    await connection.query(`DROP DATABASE IF EXISTS \`${dbName}\``);
    await connection.query(
      `CREATE DATABASE \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
  } finally {
    await connection.end();
  }
}
