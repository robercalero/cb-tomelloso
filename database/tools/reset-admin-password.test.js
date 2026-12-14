'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const tool = require('./reset-admin-password.js');
const appBcrypt = require(path.join(__dirname, '..', '..', 'backend', 'node_modules', 'bcrypt'));

// Contraseñas de prueba: nunca son credenciales reales.
const SAMPLE = 'prueba-local-2026';
const OTHER = 'prueba-local-2026-x';

test('el coste de bcrypt coincide con el de la aplicación (12)', () => {
  assert.equal(tool.BCRYPT_COST, 12);
});

test('el hash usa bcrypt con coste 12', async () => {
  const hash = await tool.hashPassword(SAMPLE);
  assert.match(hash, /^\$2[aby]\$12\$/);
  assert.equal(hash.length, 60);
});

test('verifica la contraseña correcta y rechaza la incorrecta', async () => {
  const hash = await tool.hashPassword(SAMPLE);
  assert.equal(await tool.verifyPassword(SAMPLE, hash), true);
  assert.equal(await tool.verifyPassword(OTHER, hash), false);
});

test('dos hashes de la misma contraseña son distintos (sal)', async () => {
  const [a, b] = await Promise.all([tool.hashPassword(SAMPLE), tool.hashPassword(SAMPLE)]);
  assert.notEqual(a, b);
  assert.equal(await tool.verifyPassword(SAMPLE, a), true);
  assert.equal(await tool.verifyPassword(SAMPLE, b), true);
});

test('el hash generado es compatible con el bcrypt que usa el backend', async () => {
  const hash = await tool.hashPassword(SAMPLE);
  assert.equal(await appBcrypt.compare(SAMPLE, hash), true);

  const backendHash = await appBcrypt.hash(SAMPLE, 12);
  assert.equal(await tool.verifyPassword(SAMPLE, backendHash), true);
});

test('valida la longitud mínima y el límite de 72 bytes de bcrypt', () => {
  assert.equal(tool.validatePassword('a'.repeat(11)).ok, false);
  assert.equal(tool.validatePassword('a'.repeat(12)).ok, true);
  assert.equal(tool.validatePassword('a'.repeat(72)).ok, true);
  assert.equal(tool.validatePassword('a'.repeat(73)).ok, false);
  // 19 emojis = 76 bytes en UTF-8 aunque sean 38 unidades UTF-16.
  assert.equal(tool.validatePassword('😀'.repeat(19)).ok, false);
});

test('no acepta valores que no sean texto', () => {
  assert.equal(tool.validatePassword(undefined).ok, false);
  assert.equal(tool.validatePassword(null).ok, false);
  assert.equal(tool.validatePassword(123456789012).ok, false);
});
