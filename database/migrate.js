#!/usr/bin/env node
'use strict';

/**
 * Runner de migraciones SQL de CB Tomelloso.
 *
 * Diseñado para MySQL 8.4 (Aiven) y MariaDB local. Es deliberadamente
 * conservador:
 *   - No se conecta a Aiven sin --allow-remote.
 *   - No aplica nada sin --apply.
 *   - No marca 003 como aplicada con --baseline.
 *   - No aplica la migración opcional 005 sin --include-optional.
 *   - 001 es solo local y se omite en remoto.
 *   - Verifica el esquema después de cada migración antes de registrarla.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');

const backendDir = path.resolve(__dirname, '..', 'backend');
const requireBackend = createRequire(path.join(backendDir, 'package.json'));
const dotenv = requireBackend('dotenv');
const mysql = requireBackend('mysql2/promise');

dotenv.config({ path: path.join(backendDir, '.env'), override: false, quiet: true });

const args = process.argv.slice(2);
const hasFlag = (flag) => args.includes(flag);

// El fichero de credenciales de Aiven solo se carga con --allow-remote.
// Asi el flujo local sigue usando backend/.env y no hay sorpresas.
const aivenEnvPath = path.join(backendDir, '.env.aiven');
if (hasFlag('--allow-remote')) {
  if (fs.existsSync(aivenEnvPath)) {
    dotenv.config({ path: aivenEnvPath, override: true, quiet: true });
  } else if (
    process.env.DB_SSL !== 'REQUIRED' &&
    !/aivencloud\.com/i.test(process.env.DB_HOST || '')
  ) {
    console.error(
      'ERROR: --allow-remote requiere backend/.env.aiven (ignorado por Git) o variables DB_* de Aiven ya exportadas.',
    );
    process.exit(2);
  }
  if (!process.env.DB_NAME) {
    console.error('ERROR: falta DB_NAME en el entorno remoto.');
    process.exit(2);
  }
}
const getOpt = (name) => {
  const prefix = `--${name}=`;
  const found = args.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
};

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');
const LOCAL_ONLY = new Set(['001']);
const NON_BASELINEABLE = new Set(['003']);
const OPTIONAL = new Set(['005']);

// Checksums de migraciones:
// - Al registrar una migracion NUEVA se guarda el SHA-256 del texto normalizado a LF y sin BOM.
// - Al comparar con un checksum ya registrado se aceptan tres variantes del archivo actual:
//   1) bytes tal cual se leen, 2) texto normalizado a LF (sin BOM), 3) texto normalizado a CRLF (sin BOM).
//   Asi un cambio de saltos de linea (CRLF <-> LF) no se confunde con un cambio real de contenido.
function sha256Hex(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function checksumVariants(sql) {
  const raw = String(sql);
  const withoutBom = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  const lf = withoutBom.replace(/\r\n?/g, '\n');
  const crlf = lf.replace(/\n/g, '\r\n');
  return { raw: sha256Hex(raw), lf: sha256Hex(lf), crlf: sha256Hex(crlf) };
}

function canonicalChecksum(sql) {
  return checksumVariants(sql).lf;
}

// 'exacto' | 'saltos-de-linea' | 'contenido-distinto'
function compareChecksum(sql, recorded) {
  const variants = checksumVariants(sql);
  if (recorded === variants.raw) return 'exacto';
  if (recorded === variants.lf || recorded === variants.crlf) return 'saltos-de-linea';
  return 'contenido-distinto';
}

function checksumLabel(comparison) {
  if (comparison === 'exacto') return 'checksum OK';
  if (comparison === 'saltos-de-linea') return 'checksum OK (solo saltos de línea)';
  return 'CHECKSUM DISTINTO (contenido distinto)';
}

// SSL opcional con CA propia (Aiven). Solo afecta a runner/check-schema:
// la aplicacion en produccion sigue usando `ssl: {}`.
function buildSslConfig() {
  if (process.env.DB_SSL !== 'REQUIRED') return undefined;
  const caPath = process.env.DB_SSL_CA;
  if (!caPath) return {};
  const resolved = path.isAbsolute(caPath) ? caPath : path.resolve(backendDir, caPath);
  if (!fs.existsSync(resolved)) {
    console.error(`ERROR: DB_SSL_CA apunta a un fichero inexistente: ${caPath}`);
    process.exit(2);
  }
  return { ca: fs.readFileSync(resolved) };
}

const dbConfig = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USERNAME || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME,
  ssl: buildSslConfig(),
  multipleStatements: true,
  charset: 'utf8mb4',
  connectTimeout: 15000,
};

const isRemote = /aivencloud\.com/i.test(dbConfig.host) || process.env.DB_SSL === 'REQUIRED';

// Nunca imprimir el host ni la password en claro. Se aplica a logs y errores.
function maskHost(host) {
  return isRemote ? '*** (host remoto oculto)' : host;
}

function sanitize(text) {
  let out = String(text ?? '');
  if (dbConfig.host) out = out.split(dbConfig.host).join('***');
  if (dbConfig.password) out = out.split(dbConfig.password).join('***');
  return out;
}

function usage() {
  console.log('Uso: node database/migrate.js <comando> [opciones]');
  console.log('');
  console.log('Comandos:');
  console.log('  --status                 Muestra aplicadas y pendientes (solo lectura).');
  console.log('  --dry-run                Preflight sin escribir nada.');
  console.log('  --apply                  Aplica las pendientes y las registra.');
  console.log('  --baseline=001,002       Marca como aplicadas SIN ejecutar (requiere --confirm-baseline).');
  console.log('');
  console.log('Opciones:');
  console.log('  --allow-remote           Permite conectar a Aiven/SSL (desactivado por defecto).');
  console.log('  --confirm-baseline       Confirma el baseline explicito.');
  console.log('  --include-optional       Incluye la migración opcional 005.');
  console.log('');
  console.log('Variables: DB_HOST DB_PORT DB_USERNAME DB_PASSWORD DB_NAME DB_SSL');
  console.log('Remoto: ademas de --allow-remote, --apply/--baseline exigen ALLOW_AIVEN=true.');
}

function banner() {
  console.log('CB Tomelloso - migraciones SQL');
  console.log(`Base de datos: ${dbConfig.database || '(sin DB_NAME)'} @ ${maskHost(dbConfig.host)}:${dbConfig.port}`);
  console.log(`Entorno: ${isRemote ? 'REMOTO (Aiven/SSL)' : 'LOCAL'}`);
  console.log('');
}

function loadMigrations() {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((file) => /^\d+_.+\.sql$/i.test(file) && !/\.down\.sql$/i.test(file))
    .sort((a, b) => Number(/^(\d+)_/.exec(a)[1]) - Number(/^(\d+)_/.exec(b)[1]))
    .map((file) => {
      const version = /^(\d+)_/.exec(file)[1];
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      return {
        version,
        name: file,
        sql,
        checksum: canonicalChecksum(sql),
      };
    });
}

async function tableExists(conn, table) {
  const [rows] = await conn.query(
    'SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
    [table],
  );
  return Number(rows[0].n) > 0;
}

async function columnInfo(conn, table, column) {
  const [rows] = await conn.query(
    `SELECT COLUMN_TYPE, COLUMN_DEFAULT, IS_NULLABLE
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ?
        AND COLUMN_NAME = ?`,
    [table, column],
  );
  return rows[0] || null;
}

async function indexInfo(conn, table, index) {
  const [rows] = await conn.query(
    `SELECT NON_UNIQUE, SEQ_IN_INDEX, COLUMN_NAME
       FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ?
        AND INDEX_NAME = ?
      ORDER BY SEQ_IN_INDEX`,
    [table, index],
  );
  return rows;
}

async function tableCollation(conn, table) {
  const [rows] = await conn.query(
    'SELECT TABLE_COLLATION FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
    [table],
  );
  return rows[0] ? rows[0].TABLE_COLLATION : null;
}

async function duplicateStripeSessions(conn) {
  const [rows] = await conn.query(
    `SELECT stripe_session_id, COUNT(*) AS total
       FROM orders
      WHERE stripe_session_id IS NOT NULL
      GROUP BY stripe_session_id
      HAVING COUNT(*) > 1
      ORDER BY total DESC, stripe_session_id`,
  );
  return rows;
}

function hasEnumValue(columnType, value) {
  return Boolean(columnType && columnType.includes(`'${value}'`));
}

async function ensureMigrationsTable(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS \`schema_migrations\` (
      \`version\` VARCHAR(20) NOT NULL,
      \`name\` VARCHAR(255) NOT NULL,
      \`checksum\` CHAR(64) NOT NULL,
      \`applied_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      \`applied_by\` VARCHAR(100) NOT NULL DEFAULT 'runner',
      \`execution_ms\` INT NULL,
      PRIMARY KEY (\`version\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

async function loadApplied(conn) {
  if (!(await tableExists(conn, 'schema_migrations'))) return new Map();
  const [rows] = await conn.query(
    'SELECT version, name, checksum, applied_at, applied_by FROM `schema_migrations`',
  );
  return new Map(rows.map((row) => [row.version, row]));
}

async function preflight(conn, migration) {
  const { version } = migration;

  if (version === '001') {
    return { ok: true, details: ['001 es solo local; en remoto se omite.'] };
  }

  if (version === '002') {
    if (!(await tableExists(conn, 'teams'))) {
      return { ok: false, message: 'No existe la tabla teams.', query: null };
    }
    const col = await columnInfo(conn, 'teams', 'category');
    if (!col) return { ok: false, message: 'No existe teams.category.', query: null };
    const exists = hasEnumValue(col.COLUMN_TYPE, 'Junior U19');
    return {
      ok: true,
      details: [
        `teams.category actual: ${col.COLUMN_TYPE}`,
        exists
          ? 'Junior U19 ya existe: no se modificara.'
          : 'Junior U19 falta: se anadira conservando el resto de valores.',
      ],
    };
  }

  if (version === '003') {
    for (const table of ['matches', 'contact_messages', 'orders']) {
      if (!(await tableExists(conn, table))) {
        return { ok: false, message: `No existe la tabla ${table}.`, query: null };
      }
    }
    const details = [];
    for (const [table, column] of [
      ['matches', 'is_active'],
      ['contact_messages', 'is_active'],
      ['orders', 'tracking_number'],
    ]) {
      const info = await columnInfo(conn, table, column);
      details.push(`${table}.${column}: ${info ? 'ya existe' : 'se anadira'}`);
    }
    const idx = await indexInfo(conn, 'orders', 'uq_orders_stripe_session');
    details.push(`uq_orders_stripe_session: ${idx.length ? 'ya existe' : 'se anadira'}`);
    const dups = await duplicateStripeSessions(conn);
    if (dups.length > 0) {
      return {
        ok: false,
        message: `Hay ${dups.length} stripe_session_id duplicados. Abortado: no se puede crear uq_orders_stripe_session.`,
        query:
          'SELECT stripe_session_id, COUNT(*) AS total FROM orders WHERE stripe_session_id IS NOT NULL GROUP BY stripe_session_id HAVING COUNT(*) > 1 ORDER BY total DESC, stripe_session_id;',
        rows: dups,
        details,
      };
    }
    details.push('Duplicados de stripe_session_id: ninguno.');
    details.push('idx_orders_stripe_session (no unico) no se elimina.');
    return { ok: true, details };
  }

  if (version === '004') {
    if (!(await tableExists(conn, 'members'))) {
      return { ok: false, message: 'No existe la tabla members.', query: null };
    }
    const col = await columnInfo(conn, 'members', 'member_type');
    if (!col) return { ok: false, message: 'No existe members.member_type.', query: null };
    const missing = ['infantil', 'protector'].filter((value) => !hasEnumValue(col.COLUMN_TYPE, value));
    return {
      ok: true,
      details: [
        `members.member_type actual: ${col.COLUMN_TYPE}`,
        missing.length
          ? `Faltan: ${missing.join(', ')}. Se anadiran.`
          : 'infantil y protector ya existen.',
      ],
    };
  }

  if (version === '005') {
    const collation = await tableCollation(conn, 'media');
    if (!collation) return { ok: false, message: 'No existe la tabla media.', query: null };
    return {
      ok: true,
      details: [
        `media collation actual: ${collation}`,
        collation === 'utf8mb4_unicode_ci'
          ? 'Ya es utf8mb4_unicode_ci: no se modificara.'
          : 'Se convertiria a utf8mb4_unicode_ci (opcional).',
      ],
    };
  }

  if (version === '006') {
    for (const table of ['cart_items', 'order_items']) {
      if (!(await tableExists(conn, table))) {
        return { ok: false, message: `No existe la tabla ${table}.`, query: null };
      }
      const col = await columnInfo(conn, table, 'size');
      if (!col) return { ok: false, message: `No existe ${table}.size.`, query: null };
    }
    const details = [];
    for (const table of ['cart_items', 'order_items']) {
      const col = await columnInfo(conn, table, 'size');
      const length = Number(col.CHARACTER_MAXIMUM_LENGTH);
      details.push(
        `${table}.size: ${col.COLUMN_TYPE} (${length >= 50 ? 'ya admite 50' : 'se ampliara a 50'})`,
      );
    }
    return { ok: true, details };
  }

  return { ok: true, details: [] };
}

async function postCheck(conn, migration) {
  const { version } = migration;

  if (version === '001') {
    return { ok: true, message: '001 no requiere comprobacion automatica.' };
  }

  if (version === '002') {
    const col = await columnInfo(conn, 'teams', 'category');
    return col && hasEnumValue(col.COLUMN_TYPE, 'Junior U19')
      ? { ok: true, message: 'teams.category contiene Junior U19.' }
      : { ok: false, message: 'teams.category NO contiene Junior U19.' };
  }

  if (version === '003') {
    const missing = [];
    for (const [table, column] of [
      ['matches', 'is_active'],
      ['contact_messages', 'is_active'],
      ['orders', 'tracking_number'],
    ]) {
      if (!(await columnInfo(conn, table, column))) missing.push(`${table}.${column}`);
    }
    const idx = await indexInfo(conn, 'orders', 'uq_orders_stripe_session');
    if (!idx.length || Number(idx[0].NON_UNIQUE) !== 0) {
      missing.push('uq_orders_stripe_session UNIQUE');
    }
    if (!(await tableExists(conn, 'media'))) missing.push('media');
    return missing.length
      ? { ok: false, message: `Faltan tras aplicar 003: ${missing.join(', ')}` }
      : { ok: true, message: '003 verificado: columnas, indice unico y media presentes.' };
  }

  if (version === '004') {
    const col = await columnInfo(conn, 'members', 'member_type');
    const missing = ['infantil', 'protector'].filter((value) => !hasEnumValue(col?.COLUMN_TYPE, value));
    return missing.length
      ? { ok: false, message: `Faltan en members.member_type: ${missing.join(', ')}` }
      : { ok: true, message: 'members.member_type contiene infantil y protector.' };
  }

  if (version === '005') {
    const collation = await tableCollation(conn, 'media');
    return collation === 'utf8mb4_unicode_ci'
      ? { ok: true, message: 'media usa utf8mb4_unicode_ci.' }
      : { ok: false, message: `media sigue en ${collation || '(sin tabla)'}.` };
  }

  if (version === '006') {
    const short = [];
    for (const table of ['cart_items', 'order_items']) {
      const col = await columnInfo(conn, table, 'size');
      if (!col || Number(col.CHARACTER_MAXIMUM_LENGTH) < 50) short.push(`${table}.size`);
    }
    return short.length
      ? { ok: false, message: `Siguen sin admitir 50 caracteres: ${short.join(', ')}` }
      : { ok: true, message: 'cart_items.size y order_items.size admiten 50 caracteres.' };
  }

  return { ok: true, message: 'Sin comprobacion definida.' };
}

function printPreflight(result) {
  for (const detail of result.details || []) console.log(`  - ${detail}`);
  if (!result.ok) {
    console.error(`  ERROR: ${result.message}`);
    if (result.query) console.error(`  Consulta: ${result.query}`);
    if (result.rows && result.rows.length) {
      console.error('  Filas duplicadas:');
      for (const row of result.rows) {
        console.error(`    stripe_session_id=${row.stripe_session_id} total=${row.total}`);
      }
    }
  }
}

async function cmdStatus(conn) {
  banner();
  const applied = await loadApplied(conn);
  const exists = await tableExists(conn, 'schema_migrations');
  console.log(`Tabla schema_migrations: ${exists ? 'existe' : 'no existe (se creara al aplicar)'}`);
  console.log('');
  for (const migration of loadMigrations()) {
    const row = applied.get(migration.version);
    const labels = [
      OPTIONAL.has(migration.version) ? '[opcional]' : '',
      LOCAL_ONLY.has(migration.version) ? '[solo local]' : '',
    ].filter(Boolean).join(' ');
    if (!row) {
      console.log(`PENDIENTE  ${migration.version}  ${migration.name} ${labels}`.trimEnd());
      continue;
    }
    const checksum = checksumLabel(compareChecksum(migration.sql, row.checksum));
    console.log(
      `APLICADA   ${migration.version}  ${migration.name} ${labels} (${row.applied_by}, ${row.applied_at}, ${checksum})`.trimEnd(),
    );
  }
  return 0;
}

async function cmdDryRun(conn) {
  banner();
  const applied = await loadApplied(conn);
  let failed = false;
  console.log('Modo dry-run: no se crea schema_migrations ni se modifica nada.');
  console.log('');
  for (const migration of loadMigrations()) {
    if (applied.has(migration.version)) {
      const existing = applied.get(migration.version);
      const comparison = compareChecksum(migration.sql, existing.checksum);
      if (comparison === 'contenido-distinto') {
        console.warn(
          `AVISO: ${migration.version} ya aplicada pero el contenido del archivo es distinto al registrado. No se reaplica.`,
        );
      } else if (comparison === 'saltos-de-linea') {
        console.log(
          `SKIP       ${migration.version}  ${migration.name} (ya aplicada; checksum equivalente por saltos de línea)`,
        );
      } else {
        console.log(`SKIP       ${migration.version}  ${migration.name} (ya aplicada)`);
      }
      continue;
    }
    if (LOCAL_ONLY.has(migration.version) && isRemote) {
      console.log(`SKIP       ${migration.version}  ${migration.name} (solo local; no se aplica en remoto)`);
      continue;
    }
    if (OPTIONAL.has(migration.version) && !hasFlag('--include-optional')) {
      console.log(`SKIP       ${migration.version}  ${migration.name} (opcional; usar --include-optional)`);
      continue;
    }
    console.log(`PENDIENTE  ${migration.version}  ${migration.name}`);
    const result = await preflight(conn, migration);
    printPreflight(result);
    if (!result.ok) failed = true;
  }
  console.log('');
  if (failed) {
    console.error('Dry-run FALLIDO: corrige los errores antes de aplicar.');
    return 1;
  }
  console.log('Dry-run OK: no se ha modificado la base de datos.');
  return 0;
}

async function cmdApply(conn) {
  banner();
  if (isRemote && process.env.ALLOW_AIVEN !== 'true') {
    console.error('ABORTADO: para aplicar en remoto define ALLOW_AIVEN=true y pasa --allow-remote.');
    return 2;
  }
  await ensureMigrationsTable(conn);
  const applied = await loadApplied(conn);
  let appliedCount = 0;
  let skipped = 0;

  for (const migration of loadMigrations()) {
    const existing = applied.get(migration.version);
    if (existing) {
      const comparison = compareChecksum(migration.sql, existing.checksum);
      if (comparison === 'contenido-distinto') {
        console.warn(
          `AVISO: ${migration.version} ya aplicada pero el contenido del archivo es distinto al registrado. No se reaplica.`,
        );
      } else if (comparison === 'saltos-de-linea') {
        console.log(
          `SKIP       ${migration.version}  ${migration.name} (ya aplicada; checksum equivalente por saltos de línea)`,
        );
      } else {
        console.log(`SKIP       ${migration.version}  ${migration.name} (ya aplicada)`);
      }
      skipped += 1;
      continue;
    }
    if (LOCAL_ONLY.has(migration.version) && isRemote) {
      console.log(`SKIP       ${migration.version}  ${migration.name} (solo local; no se aplica en remoto)`);
      skipped += 1;
      continue;
    }
    if (OPTIONAL.has(migration.version) && !hasFlag('--include-optional')) {
      console.log(`SKIP       ${migration.version}  ${migration.name} (opcional; usar --include-optional)`);
      skipped += 1;
      continue;
    }

    console.log(`APLICANDO  ${migration.version}  ${migration.name}`);
    const pre = await preflight(conn, migration);
    printPreflight(pre);
    if (!pre.ok) {
      console.error('ABORTADO: preflight fallido. No se ha marcado la migracion como aplicada.');
      return 1;
    }

    const started = Date.now();
    try {
      await conn.query(migration.sql);
    } catch (error) {
      console.error(`ERROR al ejecutar ${migration.name}: ${sanitize(`${error.code || ''} ${error.message}`)}`);
      console.error('La migracion NO se marca como aplicada. Es idempotente: corrige y repite.');
      return 1;
    }
    const elapsed = Date.now() - started;

    const post = await postCheck(conn, migration);
    if (!post.ok) {
      console.error(`ERROR de verificacion tras ${migration.name}: ${post.message}`);
      console.error('La migracion NO se marca como aplicada. Revisa el esquema y repite.');
      return 1;
    }

    await conn.query(
      'INSERT INTO `schema_migrations` (`version`, `name`, `checksum`, `applied_by`, `execution_ms`) VALUES (?, ?, ?, ?, ?)',
      [migration.version, migration.name, migration.checksum, 'runner', elapsed],
    );
    console.log(`OK         ${migration.version}  ${migration.name} (${elapsed} ms) - ${post.message}`);
    appliedCount += 1;
  }

  console.log('');
  console.log(`Resumen: ${appliedCount} aplicada(s), ${skipped} omitida(s).`);
  return 0;
}

async function cmdBaseline(conn) {
  banner();
  if (isRemote && process.env.ALLOW_AIVEN !== 'true') {
    console.error('ABORTADO: para baseline en remoto define ALLOW_AIVEN=true y pasa --allow-remote.');
    return 2;
  }
  const raw = getOpt('baseline');
  if (!raw) {
    console.error('Uso: --baseline=001,002 --confirm-baseline');
    return 2;
  }
  if (!hasFlag('--confirm-baseline')) {
    console.error('ABORTADO: --baseline requiere --confirm-baseline. No se marca nada sin confirmacion explicita.');
    return 2;
  }

  const list = raw.split(',').map((value) => value.trim()).filter(Boolean);
  const migrations = loadMigrations();
  const byVersion = new Map(migrations.map((migration) => [migration.version, migration]));

  for (const version of list) {
    if (!byVersion.has(version)) {
      console.error(`ABORTADO: version desconocida ${version}`);
      return 2;
    }
    if (NON_BASELINEABLE.has(version)) {
      console.error(
        `ABORTADO: ${version} no se puede baselinear. 003 esta parcialmente aplicada y debe completarse con el runner.`,
      );
      return 2;
    }
    if (LOCAL_ONLY.has(version) && isRemote) {
      console.error(`ABORTADO: ${version} es solo local y no se puede baselinear en remoto.`);
      return 2;
    }
  }

  await ensureMigrationsTable(conn);
  const applied = await loadApplied(conn);
  for (const version of list) {
    if (applied.has(version)) {
      console.log(`SKIP       ${version} (ya aplicada)`);
      continue;
    }
    const migration = byVersion.get(version);
    await conn.query(
      'INSERT INTO `schema_migrations` (`version`, `name`, `checksum`, `applied_by`, `execution_ms`) VALUES (?, ?, ?, ?, ?)',
      [migration.version, migration.name, migration.checksum, 'baseline', null],
    );
    console.log(`BASELINE   ${migration.version}  ${migration.name} (marcada como aplicada sin ejecutar SQL)`);
  }
  console.log('Baseline completado. Verifica el esquema real con check-schema.');
  return 0;
}

async function main() {
  if (!dbConfig.database) {
    console.error('Falta DB_NAME. Define las variables de entorno o backend/.env.');
    return 2;
  }
  if (isRemote && !hasFlag('--allow-remote')) {
    console.error('ABORTADO: destino remoto detectado. Anade --allow-remote para continuar.');
    console.error('Este runner no se conecta a Aiven por defecto.');
    return 2;
  }
  if (isRemote) {
    console.warn('AVISO: destino REMOTO. Revisa backup y dry-run antes de aplicar.');
  }

  let conn;
  try {
    conn = await mysql.createConnection(dbConfig);
    if (hasFlag('--status')) return await cmdStatus(conn);
    if (hasFlag('--dry-run')) return await cmdDryRun(conn);
    if (getOpt('baseline')) return await cmdBaseline(conn);
    if (hasFlag('--apply')) return await cmdApply(conn);
    usage();
    return 2;
  } catch (error) {
    console.error(`ERROR de conexion/ejecucion: ${sanitize(`${error.code || ''} ${error.message}`)}`);
    return 1;
  } finally {
    if (conn) await conn.end();
  }
}

if (require.main === module) {
  main()
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error('ERROR FATAL:', sanitize(error && (error.stack || error.message) ? error.stack || error.message : error));
      process.exit(1);
    });
}

module.exports = {
  checksumVariants,
  canonicalChecksum,
  compareChecksum,
  checksumLabel,
  loadMigrations,
};
