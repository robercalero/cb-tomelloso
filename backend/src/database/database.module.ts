import { Logger, Module } from '@nestjs/common';
import { TypeOrmModule, type TypeOrmModuleOptions } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';

const PEM_BEGIN = '-----BEGIN CERTIFICATE-----';

/**
 * Render guarda las variables de entorno en una sola línea, así que es fácil
 * que un PEM acabe con `\n` literales en vez de saltos reales. Se aceptan
 * ambas formas; el base64 de un PEM nunca contiene barras invertidas.
 */
export function normalizePem(pem: string): string {
  return pem.trim().replace(/\\n/g, '\n');
}

/**
 * SSL de la conexión a MySQL:
 * - `DB_SSL=DISABLED` -> sin TLS.
 * - `DB_SSL_CA` con un PEM válido -> TLS validando la cadena del servidor.
 * - Sin PEM -> comportamiento histórico (TLS sin validar la cadena) y aviso
 *   en el arranque, sin imprimir valores de configuración.
 */
function buildSslOptions(mode: string | undefined, ca: string | undefined): false | { ca?: string; rejectUnauthorized: boolean } {
  if (mode === 'DISABLED') return false;

  const logger = new Logger('DatabaseModule');
  const normalized = ca ? normalizePem(ca) : '';

  if (!normalized) {
    logger.warn(
      'DB_SSL_CA no configurada: la conexión TLS con la base de datos no valida la cadena del servidor. ' +
        'Define DB_SSL_CA con el PEM de la CA de Aiven para activar la validación.',
    );
    return { rejectUnauthorized: false };
  }

  if (!normalized.includes(PEM_BEGIN)) {
    logger.warn(
      'DB_SSL_CA no contiene un PEM de certificado válido: se mantiene TLS sin validar la cadena del servidor.',
    );
    return { rejectUnauthorized: false };
  }

  return { ca: normalized, rejectUnauthorized: true };
}

/**
 * Opciones de conexión. `DB_TIMEZONE` es opcional: si no está definida no se
 * envía `timezone` a mysql2 y el comportamiento es idéntico al anterior.
 */
export function buildDatabaseOptions(config: ConfigService): TypeOrmModuleOptions {
  const timezone = config.get<string>('DB_TIMEZONE');
  return {
    type: 'mysql',
    host: config.get<string>('DB_HOST'),
    port: parseInt(config.get<string>('DB_PORT') ?? '3306', 10),
    username: config.get<string>('DB_USERNAME'),
    password: config.get<string>('DB_PASSWORD'),
    database: config.get<string>('DB_NAME'),
    autoLoadEntities: true,
    synchronize:
      config.get<string>('NODE_ENV')?.toLowerCase() !== 'production' &&
      config.get<string>('DB_SYNC', 'true') !== 'false',
    logging: config.get<string>('DB_LOGGING', config.get<string>('NODE_ENV')?.toLowerCase() !== 'production' ? 'true' : 'false') === 'true',
    charset: 'utf8mb4',
    // Con DB_SSL_CA se valida la cadena; sin ella se mantiene el
    // comportamiento previo (TLS sin verificar) y se avisa en el arranque.
    ssl: buildSslOptions(config.get<string>('DB_SSL'), config.get<string>('DB_SSL_CA')),
    ...(timezone ? { timezone } : {}),
    // ── Connection resilience for Render free-tier cold starts ──
    retryAttempts: 5,
    retryDelay: 3000,
    extra: {
      connectTimeout: 30000,       // 30s to establish connection
      waitForConnections: true,
      connectionLimit: 5,          // keep pool small for free tier
      queueLimit: 0,               // unlimited queue (mysql2 has no acquireTimeout)
    },
  };
}

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: buildDatabaseOptions,
    }),
  ],
})
export class DatabaseModule {}
