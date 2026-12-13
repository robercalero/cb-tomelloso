import { Module } from '@nestjs/common';
import { TypeOrmModule, type TypeOrmModuleOptions } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';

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
    // Aiven presenta una cadena con certificado autofirmado: se mantiene el
    // comportamiento previo (sin verificar la cadena) cuando SSL no está DISABLED.
    ssl:
      config.get<string>('DB_SSL') === 'DISABLED'
        ? false
        : { rejectUnauthorized: false },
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
