/**
 * Orígenes CORS permitidos según el entorno.
 *
 * - En desarrollo se añaden orígenes locales extra (4000) para no bloquear
 *   diagnósticos con el servidor SSR de Angular (`npm start`).
 * - En producción NUNCA se permiten orígenes localhost/127.0.0.1, aunque
 *   `CORS_ORIGIN` los incluya por error.
 * - El frontend de producción siempre está permitido.
 */
export const PRODUCTION_ORIGIN = 'https://cb-tomelloso.onrender.com';

const DEFAULT_DEV_ORIGINS = ['http://localhost:4200', 'http://localhost:4000'];

function isLocalOrigin(origin: string): boolean {
  return /(^|:\/\/)(localhost|127\.0\.0\.1)(:|\/|$)/i.test(origin);
}

export function resolveCorsOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const configured = env.CORS_ORIGIN
    ? env.CORS_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean)
    : DEFAULT_DEV_ORIGINS;

  const isProduction = (env.NODE_ENV ?? '').toLowerCase() === 'production';
  const base = isProduction
    ? configured.filter((origin) => !isLocalOrigin(origin))
    : [...DEFAULT_DEV_ORIGINS, ...configured];

  return [...new Set([...base, PRODUCTION_ORIGIN])];
}
