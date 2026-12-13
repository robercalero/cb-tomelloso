import type { ConfigService } from '@nestjs/config';
import { buildDatabaseOptions } from './database.module';

function configFrom(values: Record<string, string | undefined>): ConfigService {
  return {
    get: (key: string, defaultValue?: string) =>
      Object.prototype.hasOwnProperty.call(values, key) ? values[key] : defaultValue,
  } as unknown as ConfigService;
}

const BASE = {
  DB_HOST: '127.0.0.1',
  DB_PORT: '3306',
  DB_USERNAME: 'usuario',
  DB_PASSWORD: 'secreto',
  DB_NAME: 'cbtomelloso',
  DB_SSL: 'DISABLED',
};

describe('buildDatabaseOptions', () => {
  it('no envía timezone si DB_TIMEZONE no está definida', () => {
    const options = buildDatabaseOptions(configFrom(BASE));

    expect(options).not.toHaveProperty('timezone');
  });

  it('envía timezone cuando DB_TIMEZONE está definida', () => {
    const options = buildDatabaseOptions(configFrom({ ...BASE, DB_TIMEZONE: '+02:00' }));

    expect(options).toHaveProperty('timezone', '+02:00');
  });

  it('envía timezone=Z cuando DB_TIMEZONE=Z', () => {
    const options = buildDatabaseOptions(configFrom({ ...BASE, DB_TIMEZONE: 'Z' }));

    expect(options).toHaveProperty('timezone', 'Z');
  });

  it('trata una cadena vacía como no definida', () => {
    const options = buildDatabaseOptions(configFrom({ ...BASE, DB_TIMEZONE: '' }));

    expect(options).not.toHaveProperty('timezone');
  });

  it('desactiva SSL con DB_SSL=DISABLED', () => {
    const options = buildDatabaseOptions(configFrom(BASE));

    expect(options).toHaveProperty('ssl', false);
  });

  it('mantiene SSL sin verificar la cadena con DB_SSL=REQUIRED', () => {
    const options = buildDatabaseOptions(configFrom({ ...BASE, DB_SSL: 'REQUIRED' }));

    expect(options).toHaveProperty('ssl', { rejectUnauthorized: false });
  });
});
