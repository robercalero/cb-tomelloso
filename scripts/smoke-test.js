#!/usr/bin/env node
/**
 * Smoke test posterior al despliegue. SOLO LECTURA.
 *
 * Uso:
 *   node scripts/smoke-test.js https://cb-tomelloso-api.onrender.com
 *   node scripts/smoke-test.js --base https://cb-tomelloso-api.onrender.com
 *
 * Comprueba GET /api/v1/health, /teams, /players, /matches, /matches/upcoming,
 * /news, /sponsors, /shop/products y /contact (este último debe dar 401).
 * No incluye credenciales ni envía tokens.
 */

const TIMEOUT_MS = 15000;

const ENDPOINTS = [
  { path: '/api/v1/health', expected: 200 },
  { path: '/api/v1/teams', expected: 200 },
  { path: '/api/v1/players', expected: 200 },
  { path: '/api/v1/matches', expected: 200 },
  { path: '/api/v1/matches/upcoming', expected: 200 },
  { path: '/api/v1/news', expected: 200 },
  { path: '/api/v1/sponsors', expected: 200 },
  { path: '/api/v1/shop/products', expected: 200 },
  { path: '/api/v1/contact', expected: 401 },
];

function usage() {
  console.log('Uso: node scripts/smoke-test.js <URL_BASE>');
  console.log('Ejemplo: node scripts/smoke-test.js https://cb-tomelloso-api.onrender.com');
}

function parseBaseUrl(argv) {
  const args = argv.slice(2);
  const flagIndex = args.findIndex((arg) => arg === '--base' || arg === '-b');
  const value = flagIndex >= 0 ? args[flagIndex + 1] : args.find((arg) => !arg.startsWith('-'));
  if (!value) return null;
  return value.replace(/\/+$/, '');
}

async function timedFetch(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const started = Date.now();
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
      redirect: 'manual',
    });
    const text = await response.text();
    return {
      status: response.status,
      elapsedMs: Date.now() - started,
      text,
      error: null,
    };
  } catch (error) {
    return {
      status: null,
      elapsedMs: Date.now() - started,
      text: '',
      error: error.name === 'AbortError' ? `timeout ${TIMEOUT_MS} ms` : error.message,
    };
  } finally {
    clearTimeout(timer);
  }
}

function jsonValidity(text) {
  if (!text.trim()) return 'vacío';
  try {
    JSON.parse(text);
    return 'sí';
  } catch {
    return 'no';
  }
}

async function main() {
  const baseUrl = parseBaseUrl(process.argv);
  if (!baseUrl) {
    usage();
    process.exit(2);
  }

  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    console.error(`URL inválida: ${baseUrl}`);
    process.exit(2);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    console.error('La URL debe empezar por http:// o https://');
    process.exit(2);
  }

  console.log(`Smoke test (solo lectura) contra ${baseUrl}`);
  console.log('MÉTODO RUTA                              ESTADO  TIEMPO   JSON  RESULTADO');

  let failures = 0;
  for (const endpoint of ENDPOINTS) {
    const result = await timedFetch(`${baseUrl}${endpoint.path}`);
    const ok = result.status === endpoint.expected;
    if (!ok) failures++;
    const json = result.error ? '-' : jsonValidity(result.text);
    const status = result.status ?? 'ERROR';
    const outcome = ok ? 'OK' : `FALLO (esperado ${endpoint.expected})`;
    console.log(
      `GET    ${endpoint.path.padEnd(34)} ${String(status).padEnd(7)} ${String(result.elapsedMs).padStart(5)}ms ${json.padEnd(5)} ${outcome}${result.error ? ` — ${result.error}` : ''}`,
    );
  }

  console.log(failures === 0 ? 'RESULTADO: OK' : `RESULTADO: ${failures} fallo(s)`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(`Error inesperado: ${error.message}`);
  process.exit(1);
});
