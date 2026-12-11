#!/usr/bin/env node
'use strict';

/**
 * Comprobacion de esquema de CB Tomelloso (solo lectura).
 *
 * Verifica lo que el codigo espera de la base de datos antes de
 * desplegar: columnas de soft delete, tracking_number, indice unico
 * de Stripe, tabla media, valores de ENUM y collations.
 *
 * Uso:
 *   node database/check-schema.js
 *   node database/check-schema.js --duplicates
 *   node database/check-schema.js --json
 *   node database/check-schema.js --strict-collation
 *
 * No modifica nada. Sale con codigo 1 si hay FAIL.
 */

const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const backendDir = path.resolve(__dirname, '..', 'backend');
const requireBackend = createRequire(path.join(backendDir, 'package.json'));
const dotenv = requireBackend('dotenv');
const mysql = requireBackend('mysql2/promise');

dotenv.config({ path: path.join(backendDir, '.env'), override: false, quiet: true });

const args = process.argv.slice(2);
const hasFlag = (flag) => args.includes(flag);

// El fichero de credenciales de Aiven solo se carga con --allow-remote.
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

const DUPLICATES_QUERY =
  'SELECT stripe_session_id, COUNT(*) AS total FROM orders WHERE stripe_session_id IS NOT NULL GROUP BY stripe_session_id HAVING COUNT(*) > 1 ORDER BY total DESC, stripe_session_id;';

async function tableExists(conn, table) {
  const [rows] = await conn.query(
    'SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
    [table],
  );
  return Number(rows[0].n) > 0;
}

async function tableInfo(conn, table) {
  const [rows] = await conn.query(
    'SELECT TABLE_NAME, TABLE_COLLATION FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
    [table],
  );
  return rows[0] || null;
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

async function duplicateRows(conn) {
  const [rows] = await conn.query(DUPLICATES_QUERY);
  return rows;
}

function hasEnumValue(columnType, value) {
  return Boolean(columnType && columnType.includes(`'${value}'`));
}

function banner() {
  console.log('CB Tomelloso - check-schema (solo lectura)');
  console.log(`Base de datos: ${dbConfig.database || '(sin DB_NAME)'} @ ${maskHost(dbConfig.host)}:${dbConfig.port}`);
  console.log(`Entorno: ${isRemote ? 'REMOTO (Aiven/SSL)' : 'LOCAL'}`);
  console.log('');
}

function printResults(results) {
  for (const result of results) {
    console.log(`[${result.status}] ${result.name}: ${result.detail}`);
  }
  const summary = results.reduce(
    (acc, result) => {
      acc[result.status] = (acc[result.status] || 0) + 1;
      return acc;
    },
    { PASS: 0, FAIL: 0, WARN: 0, INFO: 0 },
  );
  console.log('');
  console.log(`Resumen: ${summary.PASS} PASS, ${summary.FAIL} FAIL, ${summary.WARN} WARN, ${summary.INFO} INFO`);
}

async function main() {
  if (!dbConfig.database) {
    console.error('Falta DB_NAME. Define las variables de entorno o backend/.env.');
    return 2;
  }
  if (isRemote && !hasFlag('--allow-remote')) {
    console.error('ABORTADO: destino remoto detectado. Anade --allow-remote para consultar Aiven.');
    console.error('Este script no se conecta a Aiven por defecto.');
    return 2;
  }

  let conn;
  try {
    conn = await mysql.createConnection(dbConfig);

    if (hasFlag('--server-info')) {
      const [rows] = await conn.query(
        'SELECT VERSION() AS version, @@global.sql_mode AS sql_mode, @@global.time_zone AS time_zone, @@global.collation_server AS collation_server',
      );
      console.log(JSON.stringify(rows[0], null, 2));
      return 0;
    }

    if (hasFlag('--duplicates')) {
      if (!(await tableExists(conn, 'orders'))) {
        console.error('No existe la tabla orders.');
        return 1;
      }
      const rows = await duplicateRows(conn);
      console.log(`Consulta: ${DUPLICATES_QUERY}`);
      console.log(JSON.stringify(rows, null, 2));
      if (rows.length) {
        console.error(`Hay ${rows.length} stripe_session_id duplicados. No se puede crear uq_orders_stripe_session.`);
        return 1;
      }
      console.log('No hay stripe_session_id duplicados.');
      return 0;
    }

    if (!hasFlag('--json')) banner();
    const results = [];
    const add = (status, name, detail) => results.push({ status, name, detail });

    // 1. Soft delete en matches
    const matchActive = await columnInfo(conn, 'matches', 'is_active');
    if (matchActive) {
      add('PASS', 'matches.is_active', `existe (${matchActive.COLUMN_TYPE}, default ${matchActive.COLUMN_DEFAULT})`);
    } else {
      add('FAIL', 'matches.is_active', 'FALTA. /matches fallara al consultar la columna is_active.');
    }

    // 2. Soft delete en contact_messages
    const contactActive = await columnInfo(conn, 'contact_messages', 'is_active');
    if (contactActive) {
      add('PASS', 'contact_messages.is_active', `existe (${contactActive.COLUMN_TYPE}, default ${contactActive.COLUMN_DEFAULT})`);
    } else {
      add('FAIL', 'contact_messages.is_active', 'FALTA. /contact fallara al consultar la columna is_active.');
    }

    // 3. tracking_number
    const tracking = await columnInfo(conn, 'orders', 'tracking_number');
    if (tracking) {
      add('PASS', 'orders.tracking_number', `existe (${tracking.COLUMN_TYPE})`);
    } else {
      add('FAIL', 'orders.tracking_number', 'FALTA. La consulta de pedidos fallara (TypeORM selecciona todas las columnas).');
    }

    // 4. Indice unico de Stripe. Se acepta cualquier nombre en local
    //    (TypeORM synchronize genera IDX_...), pero en Aiven se exige
    //    el nombre que crea la migracion 003.
    const [stripeIndexes] = await conn.query(
      `SELECT INDEX_NAME, NON_UNIQUE, SEQ_IN_INDEX, COLUMN_NAME
         FROM information_schema.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'orders'
          AND COLUMN_NAME = 'stripe_session_id'
        ORDER BY INDEX_NAME, SEQ_IN_INDEX`,
    );
    const uniqueOnStripe = stripeIndexes.filter((row) => Number(row.NON_UNIQUE) === 0);
    const namedUnique = uniqueOnStripe.find((row) => row.INDEX_NAME === 'uq_orders_stripe_session');
    if (namedUnique) {
      add('PASS', 'orders.uq_orders_stripe_session', 'UNIQUE (stripe_session_id) presente con el nombre esperado.');
    } else if (uniqueOnStripe.length) {
      const names = [...new Set(uniqueOnStripe.map((row) => row.INDEX_NAME))].join(', ');
      add(
        isRemote ? 'FAIL' : 'WARN',
        'orders.uq_orders_stripe_session',
        `hay UNIQUE sobre stripe_session_id pero con otro nombre: ${names}. En Aiven se espera uq_orders_stripe_session (migracion 003).`,
      );
    } else {
      add('FAIL', 'orders.uq_orders_stripe_session', 'FALTA el indice unico sobre stripe_session_id.');
    }

    // 5. Indice no unico redundante (informativo)
    const nonUniqueIndex = await indexInfo(conn, 'orders', 'idx_orders_stripe_session');
    if (nonUniqueIndex.length && uniqueOnStripe.length) {
      add(
        'WARN',
        'orders.idx_orders_stripe_session',
        'el indice no unico es redundante con el unico. Retirada opcional: ALTER TABLE `orders` DROP INDEX `idx_orders_stripe_session`;',
      );
    } else if (nonUniqueIndex.length) {
      add('INFO', 'orders.idx_orders_stripe_session', 'existe el indice no unico (sin el unico todavia).');
    }

    // 6. Tabla media
    const media = await tableInfo(conn, 'media');
    if (media) {
      add('PASS', 'media', `existe (collation ${media.TABLE_COLLATION})`);
    } else {
      add('FAIL', 'media', 'FALTA la tabla media. La cache/proxy de imagenes fallara.');
    }

    // 7. teams.category -> Junior U19
    const teamCategory = await columnInfo(conn, 'teams', 'category');
    if (!teamCategory) {
      add('FAIL', 'teams.category', 'FALTA la tabla/columna.');
    } else if (hasEnumValue(teamCategory.COLUMN_TYPE, 'Junior U19')) {
      add('PASS', 'teams.category', `contiene Junior U19 (${teamCategory.COLUMN_TYPE})`);
    } else {
      add('FAIL', 'teams.category', `NO contiene Junior U19. Actual: ${teamCategory.COLUMN_TYPE}`);
    }

    // 8. members.member_type -> infantil y protector
    const memberType = await columnInfo(conn, 'members', 'member_type');
    if (!memberType) {
      add('FAIL', 'members.member_type', 'FALTA la tabla/columna.');
    } else {
      const missing = ['infantil', 'protector'].filter((value) => !hasEnumValue(memberType.COLUMN_TYPE, value));
      if (missing.length) {
        add('FAIL', 'members.member_type', `faltan ${missing.join(', ')}. Actual: ${memberType.COLUMN_TYPE}`);
      } else {
        add('PASS', 'members.member_type', `contiene infantil y protector (${memberType.COLUMN_TYPE})`);
      }
    }

    // 9. Duplicados de stripe_session_id
    if (await tableExists(conn, 'orders')) {
      const rows = await duplicateRows(conn);
      if (rows.length) {
        add(
          'FAIL',
          'orders.stripe_session_id duplicados',
          `${rows.length} valores duplicados. Consulta: ${DUPLICATES_QUERY}`,
        );
      } else {
        add('PASS', 'orders.stripe_session_id duplicados', 'ninguno.');
      }
    }

    // 10. Collations distintas de utf8mb4_unicode_ci
    const [oddTables] = await conn.query(
      `SELECT TABLE_NAME, TABLE_COLLATION
         FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_TYPE = 'BASE TABLE'
          AND TABLE_COLLATION IS NOT NULL
          AND TABLE_COLLATION <> 'utf8mb4_unicode_ci'
        ORDER BY TABLE_NAME`,
    );
    const [oddColumns] = await conn.query(
      `SELECT TABLE_NAME, COLUMN_NAME, COLLATION_NAME
         FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND COLLATION_NAME IS NOT NULL
          AND COLLATION_NAME <> 'utf8mb4_unicode_ci'
        ORDER BY TABLE_NAME, ORDINAL_POSITION`,
    );
    if (!oddTables.length && !oddColumns.length) {
      add('PASS', 'collations', 'todas las tablas y columnas usan utf8mb4_unicode_ci.');
    } else {
      const details = [
        ...oddTables.map((row) => `tabla ${row.TABLE_NAME}=${row.TABLE_COLLATION}`),
        ...oddColumns.map((row) => `columna ${row.TABLE_NAME}.${row.COLUMN_NAME}=${row.COLLATION_NAME}`),
      ];
      add(
        hasFlag('--strict-collation') ? 'FAIL' : 'WARN',
        'collations',
        `${details.join('; ')}. Si media aparece aqui, evalua la migracion opcional 005 antes de convertirla. En MariaDB las columnas JSON aparecen como longtext utf8mb4_bin; en MySQL 8.4 no tienen collation.`,
      );
    }

    // 11. Estado del runner (informativo)
    if (await tableExists(conn, 'schema_migrations')) {
      const [rows] = await conn.query(
        'SELECT version, name, applied_by, applied_at FROM `schema_migrations` ORDER BY version',
      );
      add(
        'INFO',
        'schema_migrations',
        rows.length
          ? rows.map((row) => `${row.version} (${row.applied_by}, ${row.applied_at})`).join('; ')
          : 'la tabla existe pero esta vacia.',
      );
    } else {
      add('INFO', 'schema_migrations', 'no existe; el runner la creara al aplicar.');
    }

    if (hasFlag('--json')) {
      const summary = results.reduce(
        (acc, result) => {
          acc[result.status] = (acc[result.status] || 0) + 1;
          return acc;
        },
        { PASS: 0, FAIL: 0, WARN: 0, INFO: 0 },
      );
      console.log(JSON.stringify({ database: dbConfig.database, host: maskHost(dbConfig.host), remote: isRemote, summary, results }, null, 2));
    } else {
      printResults(results);
    }

    return results.some((result) => result.status === 'FAIL') ? 1 : 0;
  } catch (error) {
    console.error(`ERROR de conexion/consulta: ${sanitize(`${error.code || ''} ${error.message}`)}`);
    return 1;
  } finally {
    if (conn) await conn.end();
  }
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error('ERROR FATAL:', sanitize(error && (error.stack || error.message) ? error.stack || error.message : error));
    process.exit(1);
  });
