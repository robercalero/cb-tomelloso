import { validateProductionEnv } from './validate-env';

const VALID = {
  NODE_ENV: 'production',
  BASE_URL: 'https://cb-tomelloso-api.onrender.com',
  FRONTEND_URL: 'https://cb-tomelloso.onrender.com',
  JWT_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'b'.repeat(32),
};

describe('validateProductionEnv', () => {
  it('no valida nada fuera de producción', () => {
    expect(() => validateProductionEnv({ NODE_ENV: 'development' })).not.toThrow();
  });

  it('acepta una configuración de producción válida', () => {
    expect(() => validateProductionEnv(VALID)).not.toThrow();
  });

  it('rechaza BASE_URL y FRONTEND_URL ausentes o con localhost', () => {
    expect(() => validateProductionEnv({ ...VALID, BASE_URL: '' })).toThrow(/BASE_URL/);
    expect(() => validateProductionEnv({ ...VALID, FRONTEND_URL: 'http://localhost:4200' })).toThrow(
      /FRONTEND_URL/,
    );
  });

  it('rechaza JWT_SECRET o JWT_REFRESH_SECRET ausentes', () => {
    expect(() => validateProductionEnv({ ...VALID, JWT_SECRET: '' })).toThrow(/JWT_SECRET/);
    expect(() => validateProductionEnv({ ...VALID, JWT_REFRESH_SECRET: '' })).toThrow(
      /JWT_REFRESH_SECRET/,
    );
  });

  it('rechaza secretos de menos de 32 caracteres', () => {
    expect(() => validateProductionEnv({ ...VALID, JWT_SECRET: 'corto' })).toThrow(
      /al menos 32 caracteres/,
    );
    expect(() => validateProductionEnv({ ...VALID, JWT_REFRESH_SECRET: 'corto' })).toThrow(
      /al menos 32 caracteres/,
    );
  });

  it('rechaza secretos iguales entre sí', () => {
    expect(() =>
      validateProductionEnv({ ...VALID, JWT_REFRESH_SECRET: VALID.JWT_SECRET }),
    ).toThrow(/distintos/);
  });

  it('no filtra los valores de los secretos en el mensaje', () => {
    const secret = 'valor-secreto-que-no-debe-aparecer';
    try {
      validateProductionEnv({ ...VALID, JWT_SECRET: secret, JWT_REFRESH_SECRET: secret });
      throw new Error('debería haber lanzado');
    } catch (error) {
      expect((error as Error).message).not.toContain(secret);
    }
  });
});
