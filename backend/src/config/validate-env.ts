/**
 * Validación de arranque para producción.
 *
 * No imprime valores: solo el nombre de la variable que falla. Se ejecuta
 * antes de crear la aplicación para que un despliegue mal configurado no
 * llegue a aceptar peticiones.
 */
export interface EnvLike {
  NODE_ENV?: string;
  BASE_URL?: string;
  FRONTEND_URL?: string;
  JWT_SECRET?: string;
  JWT_REFRESH_SECRET?: string;
}

const REQUIRED_URLS = ['BASE_URL', 'FRONTEND_URL'] as const;
const REQUIRED_JWT = ['JWT_SECRET', 'JWT_REFRESH_SECRET'] as const;
const MIN_JWT_LENGTH = 32;

export function validateProductionEnv(env: EnvLike = process.env): void {
  if ((env.NODE_ENV ?? '').toLowerCase() !== 'production') return;

  for (const key of REQUIRED_URLS) {
    const value = env[key] ?? '';
    if (!value || value.includes('localhost')) {
      throw new Error(`${key} debe estar configurada en producción (sin localhost)`);
    }
  }

  for (const key of REQUIRED_JWT) {
    const value = env[key] ?? '';
    if (!value) {
      throw new Error(`${key} debe estar configurada en producción`);
    }
    if (value.length < MIN_JWT_LENGTH) {
      throw new Error(`${key} debe tener al menos ${MIN_JWT_LENGTH} caracteres en producción`);
    }
  }

  if (env.JWT_SECRET === env.JWT_REFRESH_SECRET) {
    throw new Error('JWT_SECRET y JWT_REFRESH_SECRET deben ser distintos en producción');
  }
}
