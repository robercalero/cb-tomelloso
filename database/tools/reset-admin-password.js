#!/usr/bin/env node
/**
 * Restablece la contraseña de un usuario admin y borra su refresh token.
 *
 * Uso normal (Aiven, SSL con CA verificada):
 *   node database/tools/reset-admin-password.js
 *
 * Prueba local (MariaDB de desarrollo, sin SSL):
 *   node database/tools/reset-admin-password.js --env backend/.env --no-ssl
 *
 * Verificación de solo lectura (sin escribir):
 *   node database/tools/reset-admin-password.js --verify
 *   node database/tools/reset-admin-password.js --verify --env backend/.env --no-ssl
 *
 * La contraseña se escribe en la terminal con entrada oculta. Nunca se imprime,
 * ni se guarda, ni se registra. El hash tampoco se muestra.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const BACKEND_DIR = path.resolve(__dirname, '..', '..', 'backend');
const bcrypt = require(path.join(BACKEND_DIR, 'node_modules', 'bcrypt'));
const mysql = require(path.join(BACKEND_DIR, 'node_modules', 'mysql2', 'promise'));

const DEFAULT_ENV_FILE = path.join(BACKEND_DIR, '.env.aiven');
const DEFAULT_CA_FILE = path.join(BACKEND_DIR, 'certs', 'aiven-ca.pem');
const MIN_PASSWORD_LENGTH = 12;
const BCRYPT_COST = 12;
const ADMIN_ROLE = 'admin';

function parseArgs(argv) {
  const args = { envFile: DEFAULT_ENV_FILE, caFile: DEFAULT_CA_FILE, ssl: true, verify: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--env') {
      args.envFile = path.resolve(argv[++i] || '');
    } else if (arg === '--ca') {
      args.caFile = path.resolve(argv[++i] || '');
    } else if (arg === '--no-ssl') {
      args.ssl = false;
    } else if (arg === '--verify') {
      args.verify = true;
    } else {
      throw new Error(`Argumento no reconocido: ${arg}`);
    }
  }
  return args;
}

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`No existe el archivo de entorno indicado: ${filePath}`);
  }
  const env = {};
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

function buildConnectionOptions(env, args) {
  const options = {
    host: env.DB_HOST,
    port: env.DB_PORT ? Number(env.DB_PORT) : 3306,
    user: env.DB_USERNAME,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    charset: 'utf8mb4',
    connectTimeout: 20000,
  };
  if (!options.host || !options.user || !options.database) {
    throw new Error('Faltan DB_HOST, DB_USERNAME o DB_NAME en el archivo de entorno');
  }
  if (args.ssl) {
    if (!fs.existsSync(args.caFile)) {
      throw new Error('No existe el certificado CA indicado para SSL');
    }
    options.ssl = {
      ca: fs.readFileSync(args.caFile, 'utf8'),
      rejectUnauthorized: true,
    };
  }
  return options;
}

/** Lee una línea de la terminal sin mostrar lo escrito. */
function readHidden(promptText) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) {
      reject(new Error('Se necesita una terminal interactiva para escribir la contraseña'));
      return;
    }
    process.stdout.write(promptText);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';

    const cleanup = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener('data', onData);
    };

    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          cleanup();
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          cleanup();
          process.stdout.write('\n');
          process.exit(130);
        }
        if (ch === '\u007f' || ch === '\b') {
          value = value.slice(0, -1);
          continue;
        }
        if (ch >= ' ' && ch !== '\u001b') {
          value += ch;
        }
      }
    };

    stdin.on('data', onData);
  });
}

function readLine(promptText) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) {
      reject(new Error('Se necesita una terminal interactiva'));
      return;
    }
    process.stdout.write(promptText);
    stdin.resume();
    stdin.setEncoding('utf8');
    const onData = (chunk) => {
      stdin.pause();
      stdin.removeListener('data', onData);
      resolve(chunk.replace(/[\r\n]+$/, ''));
    };
    stdin.on('data', onData);
  });
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    return { ok: false, reason: `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres` };
  }
  if (Buffer.byteLength(password, 'utf8') > 72) {
    return { ok: false, reason: 'La contraseña no puede superar 72 bytes (límite de bcrypt)' };
  }
  return { ok: true };
}

function hashPassword(password) {
  return bcrypt.hash(password, BCRYPT_COST);
}

function verifyPassword(password, hash) {
  return bcrypt.compare(password, hash);
}

function formatDate(value) {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
}

async function promptNewPassword() {
  const password = await readHidden('Contraseña nueva (no se mostrará): ');
  const check = validatePassword(password);
  if (!check.ok) {
    throw new Error(check.reason);
  }
  const confirmation = await readHidden('Repite la contraseña nueva: ');
  if (password !== confirmation) {
    throw new Error('Las contraseñas no coinciden');
  }
  return password;
}

async function connect(args) {
  const env = parseEnvFile(args.envFile);
  const options = buildConnectionOptions(env, args);
  return mysql.createConnection(options);
}

async function listAdmins(connection) {
  const [rows] = await connection.execute(
    'SELECT id, email, role, created_at, updated_at, (refresh_token IS NULL) AS refresh_null FROM users WHERE role = ? ORDER BY id',
    [ADMIN_ROLE],
  );
  return rows;
}

function printAdmins(rows) {
  for (const row of rows) {
    console.log(
      `${row.id} | ${row.email} | ${row.role} | creado ${formatDate(row.created_at)} | actualizado ${formatDate(row.updated_at)} | refresh_token ${row.refresh_null ? 'NULL' : 'presente'}`,
    );
  }
}

async function verify(args) {
  const connection = await connect(args);
  try {
    const rows = await listAdmins(connection);
    if (rows.length === 0) {
      console.log('No hay usuarios con rol admin.');
      return 1;
    }
    printAdmins(rows);
    return 0;
  } finally {
    await connection.end();
  }
}

async function reset(args) {
  const connection = await connect(args);
  try {
    const admins = await listAdmins(connection);
    if (admins.length === 0) {
      throw new Error('No hay usuarios con rol admin');
    }

    console.log('Usuarios admin (sin hashes):');
    printAdmins(admins);

    let target = admins[0];
    if (admins.length > 1) {
      const answer = (await readLine('Escribe el id del admin a actualizar: ')).trim();
      target = admins.find((row) => String(row.id) === answer);
      if (!target) {
        throw new Error('Id no válido o no pertenece a un admin');
      }
    }

    const password = await promptNewPassword();
    const hash = await hashPassword(password);

    const confirmation = (await readLine(`Escribe SI para actualizar el usuario ${target.id} (${target.email}): `)).trim();
    if (confirmation.toUpperCase() !== 'SI') {
      console.log('Cancelado: no se ha escrito nada.');
      return 2;
    }

    await connection.beginTransaction();
    const [result] = await connection.execute(
      'UPDATE users SET `passwordHash` = ?, `refresh_token` = NULL, `updated_at` = CURRENT_TIMESTAMP WHERE id = ? AND role = ?',
      [hash, target.id, ADMIN_ROLE],
    );

    if (result.affectedRows !== 1) {
      await connection.rollback();
      throw new Error('La actualización no afectó exactamente a 1 fila; se ha hecho rollback');
    }
    await connection.commit();

    const [check] = await connection.execute(
      'SELECT id, email, role, created_at, updated_at, (refresh_token IS NULL) AS refresh_null FROM users WHERE id = ?',
      [target.id],
    );
    console.log('ACTUALIZADO:');
    printAdmins(check);
    return 0;
  } catch (error) {
    try {
      await connection.rollback();
    } catch {
      // Sin transacción abierta: nada que deshacer.
    }
    throw error;
  } finally {
    await connection.end();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const code = args.verify ? await verify(args) : await reset(args);
  process.exit(code);
}

if (require.main === module) {
  main().catch((error) => {
    // Nunca se imprime la contraseña ni el hash: solo el mensaje.
    console.error(`ERROR: ${error.message}`);
    process.exit(1);
  });
}

module.exports = {
  MIN_PASSWORD_LENGTH,
  BCRYPT_COST,
  validatePassword,
  hashPassword,
  verifyPassword,
  parseEnvFile,
};
