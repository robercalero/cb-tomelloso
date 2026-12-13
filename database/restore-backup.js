#!/usr/bin/env node
'use strict';

/**
 * Restaura un dump SQL en una base local/staging sin depender de la
 * codificación de la consola (PowerShell incluido).
 *
 * El dump se envía al cliente mysql en modo binario/UTF-8 mediante una tubería
 * de Node, con `--default-character-set=utf8mb4`. No se interpreta ni se
 * reescribe el SQL, así que los ENUM acentuados (Júnior, Alevín, Benjamín)
 * llegan intactos.
 *
 * Uso:
 *   node database/restore-backup.js --file=<dump.sql> --database=<destino>
 *   node database/restore-backup.js --file=... --database=cbtomelloso_restore_test
 *
 * Seguridad:
 *   - El destino debe terminar en `_test` salvo que se pase --allow-non-test.
 *   - Aborta si el dump contiene `USE` o `CREATE DATABASE`: evita cambiar de
 *     base a mitad de la restauración.
 *   - Nunca imprime host, usuario ni contraseña.
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createRequire } = require('node:module');

const backendDir = path.resolve(__dirname, '..', 'backend');
const requireBackend = createRequire(path.join(backendDir, 'package.json'));
const dotenv = requireBackend('dotenv');
dotenv.config({ path: path.join(backendDir, '.env'), override: false, quiet: true });

const args = process.argv.slice(2);
const hasFlag = (flag) => args.includes(flag);
const getOpt = (name) => {
  const prefix = `--${name}=`;
  const found = args.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
};

const file = getOpt('file');
const database = getOpt('database');

if (!file || !database) {
  console.error(
    'Uso: node database/restore-backup.js --file=<dump.sql> --database=<destino> [--allow-non-test]',
  );
  process.exit(2);
}

if (!/^[A-Za-z0-9_]+$/.test(database)) {
  console.error('ERROR: el nombre de la base solo puede contener letras, números y guion bajo.');
  process.exit(2);
}

if (!database.endsWith('_test') && !hasFlag('--allow-non-test')) {
  console.error(
    `ERROR: la base destino "${database}" no termina en _test. Usa --allow-non-test solo si es tu entorno de staging.`,
  );
  process.exit(2);
}

if (!fs.existsSync(file)) {
  console.error(`ERROR: no existe el dump: ${file}`);
  process.exit(2);
}

// Guarda: un dump con USE/CREATE DATABASE podría escribir en otra base.
const head = fs.readFileSync(file, { encoding: 'utf8' }).slice(0, 64 * 1024);
if (/^\s*(USE\s|CREATE\s+DATABASE\b)/im.test(head)) {
  console.error(
    'ERROR: el dump contiene USE o CREATE DATABASE. Exporta sin esas sentencias o elimínalas antes de restaurar.',
  );
  process.exit(2);
}

function findMysqlBinary() {
  if (process.env.MYSQL_BIN && fs.existsSync(process.env.MYSQL_BIN)) {
    return process.env.MYSQL_BIN;
  }
  const candidates = [
    'C:\\Program Files\\MariaDB 12.3\\bin\\mysql.exe',
    'C:\\Program Files\\MariaDB 11.4\\bin\\mysql.exe',
    'C:\\Program Files\\MySQL\\MySQL Server 8.4\\bin\\mysql.exe',
    'C:\\Program Files\\MySQL\\MySQL Workbench 8.0 CE\\mysql.exe',
  ];
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (found) return found;

  // Último recurso: confiar en el PATH.
  return 'mysql';
}

const mysqlBin = findMysqlBinary();
const host = process.env.DB_HOST || '127.0.0.1';
const port = process.env.DB_PORT || '3306';
const user = process.env.DB_USERNAME || 'root';
const password = process.env.DB_PASSWORD || '';

const baseArgs = [
  '--default-character-set=utf8mb4',
  '--host=' + host,
  '--port=' + port,
  '--user=' + user,
];

const childEnv = { ...process.env };
if (password) childEnv.MYSQL_PWD = password;

function run(argsList, { stdinFile = null } = {}) {
  return new Promise((resolve) => {
    const child = spawn(mysqlBin, argsList, { env: childEnv, stdio: ['pipe', 'inherit', 'inherit'] });
    child.on('error', (error) => {
      console.error(`ERROR: no se pudo ejecutar el cliente mysql: ${error.message}`);
      resolve({ code: 2 });
    });
    child.on('close', (code) => resolve({ code: code ?? 1 }));

    if (stdinFile) {
      const stream = fs.createReadStream(stdinFile);
      stream.on('error', (error) => {
        console.error(`ERROR: no se pudo leer el dump: ${error.message}`);
        child.kill();
        resolve({ code: 2 });
      });
      stream.pipe(child.stdin);
    } else {
      child.stdin.end();
    }
  });
}

(async () => {
  console.log(`Restaurando ${path.basename(file)} en la base ${database}…`);

  const created = await run([
    ...baseArgs,
    '--execute=CREATE DATABASE IF NOT EXISTS `' +
      database +
      '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci',
  ]);
  if (created.code !== 0) {
    console.error(`ERROR: no se pudo crear la base ${database} (exit ${created.code}).`);
    process.exit(created.code);
  }

  const imported = await run([...baseArgs, database], { stdinFile: file });
  if (imported.code !== 0) {
    console.error(`ERROR: la importación terminó con exit ${imported.code}.`);
    process.exit(imported.code);
  }

  const count = await run([
    ...baseArgs,
    '--skip-column-names',
    '--execute=SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = \'' + database + '\'',
  ]);
  if (count.code !== 0) {
    console.error('ERROR: no se pudo contar las tablas restauradas.');
    process.exit(count.code);
  }

  console.log(`RESTORE_OK base=${database}`);
  console.log('Comprueba ENUM acentuados y recuentos antes de usar la base.');
})();
