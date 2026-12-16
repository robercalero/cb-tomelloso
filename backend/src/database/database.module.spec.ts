import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { buildDatabaseOptions, normalizePem } from './database.module';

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

const PEM = [
  '-----BEGIN CERTIFICATE-----',
  'MIIBTESTCESUPUESTO',
  '-----END CERTIFICATE-----',
].join('\n');

describe('buildDatabaseOptions', () => {
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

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

  it('desactiva SSL con DB_SSL=DISABLED (aunque haya CA) y no avisa', () => {
    const options = buildDatabaseOptions(
      configFrom({ ...BASE, DB_SSL: 'DISABLED', DB_SSL_CA: PEM }),
    );

    expect(options).toHaveProperty('ssl', false);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('valida la cadena con DB_SSL=REQUIRED y DB_SSL_CA con PEM', () => {
    const options = buildDatabaseOptions(
      configFrom({ ...BASE, DB_SSL: 'REQUIRED', DB_SSL_CA: PEM }),
    );

    expect(options).toHaveProperty('ssl', { ca: PEM, rejectUnauthorized: true });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('mantiene TLS sin validar y avisa si DB_SSL=REQUIRED no tiene DB_SSL_CA', () => {
    const options = buildDatabaseOptions(configFrom({ ...BASE, DB_SSL: 'REQUIRED' }));

    expect(options).toHaveProperty('ssl', { rejectUnauthorized: false });
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(String(warnSpy.mock.calls[0][0])).toContain('DB_SSL_CA');
    // El aviso nunca imprime valores de configuración.
    expect(String(warnSpy.mock.calls[0][0])).not.toContain('secreto');
    expect(String(warnSpy.mock.calls[0][0])).not.toContain('127.0.0.1');
  });

  it('avisa y no valida si DB_SSL_CA no parece un PEM', () => {
    const options = buildDatabaseOptions(
      configFrom({ ...BASE, DB_SSL: 'REQUIRED', DB_SSL_CA: 'no-es-un-pem' }),
    );

    expect(options).toHaveProperty('ssl', { rejectUnauthorized: false });
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(String(warnSpy.mock.calls[0][0])).toContain('PEM');
  });

  it('acepta un PEM de una sola línea con \\n literales', () => {
    const escaped = PEM.replace(/\n/g, '\\n');
    const options = buildDatabaseOptions(
      configFrom({ ...BASE, DB_SSL: 'REQUIRED', DB_SSL_CA: escaped }),
    );

    expect(options).toHaveProperty('ssl', { ca: PEM, rejectUnauthorized: true });
  });
});

describe('normalizePem', () => {
  it('convierte los \\n literales en saltos de línea reales', () => {
    expect(normalizePem('linea1\\nlinea2')).toBe('linea1\nlinea2');
  });

  it('respeta los saltos de línea reales y recorta espacios exteriores', () => {
    expect(normalizePem('  linea1\nlinea2\n  ')).toBe('linea1\nlinea2');
  });
});
