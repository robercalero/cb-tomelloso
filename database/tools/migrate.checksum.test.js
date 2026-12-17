'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const migrate = require('../migrate.js');

const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations');

// Checksums registrados en schema_migrations (Aiven, solo lectura).
// No son secretos: son SHA-256 de los archivos SQL.
const REGISTERED = [
  {
    version: '002',
    file: '002_add_junior_u19_category.sql',
    checksum: '937221783e3a8b23dac07b04026f4860910f311e0b02a7360ce17214a3169748',
  },
  {
    version: '003',
    file: '003_add_soft_delete_and_media.sql',
    checksum: 'fe5683e6ae877c1b760266b4c4ca2caf337c98c76620a6b9c7fc2fac3a362897',
  },
  {
    version: '004',
    file: '004_add_member_types.sql',
    checksum: '6effcbc7a55c0701f9ad942dc8c827b2b82ec8ae56306cb906d561ae5478f30c',
  },
  {
    version: '006',
    file: '006_widen_cart_size.sql',
    checksum: '23e2fb35a72b9dcc4ea8e18be88ccda558d723b041103cbf040c40d6fae66214',
  },
];

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

function readSql(file) {
  return fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
}

// Cálculo independiente del runner para no repetir su implementación.
function independentVariants(sql) {
  const noBom = sql.charCodeAt(0) === 0xfeff ? sql.slice(1) : sql;
  const lf = noBom.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const crlf = lf.replace(/\n/g, '\r\n');
  return { raw: sha256(sql), lf: sha256(lf), crlf: sha256(crlf) };
}

test('cada migración registrada coincide con su checksum en las tres variantes', () => {
  for (const { version, file, checksum } of REGISTERED) {
    const sql = readSql(file);
    const expected = independentVariants(sql);
    assert.deepEqual(migrate.checksumVariants(sql), expected, `variantes de ${version}`);

    // El checksum guardado en Aiven es una de las tres variantes del archivo actual.
    assert.ok(
      Object.values(expected).includes(checksum),
      `${version}: el checksum registrado debe ser una de las tres variantes`,
    );

    for (const [name, variant] of Object.entries(expected)) {
      const comparison = migrate.compareChecksum(sql, variant);
      assert.notEqual(comparison, 'contenido-distinto', `${version} variante ${name}`);
      assert.ok(
        comparison === 'exacto' || comparison === 'saltos-de-linea',
        `${version} variante ${name}: ${comparison}`,
      );
      assert.equal(migrate.checksumLabel(comparison).includes('DISTINTO'), false);
    }
  }
});

test('el checksum canónico para migraciones nuevas es el normalizado a LF sin BOM', () => {
  for (const { file } of REGISTERED) {
    const sql = readSql(file);
    assert.equal(migrate.canonicalChecksum(sql), independentVariants(sql).lf);
  }
  assert.equal(migrate.canonicalChecksum('\uFEFFSELECT 1;\r\n'), sha256('SELECT 1;\n'));
  assert.equal(migrate.canonicalChecksum('SELECT 1;\r\n'), sha256('SELECT 1;\n'));
  assert.equal(migrate.canonicalChecksum('SELECT 1;\n'), sha256('SELECT 1;\n'));
});

test('solo cambiar los saltos de línea no avisa', () => {
  for (const { version, file, checksum } of REGISTERED) {
    const sql = readSql(file);
    const noBom = sql.charCodeAt(0) === 0xfeff ? sql.slice(1) : sql;
    const asLf = noBom.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const asCrlf = asLf.replace(/\n/g, '\r\n');

    for (const [eol, text] of [['LF', asLf], ['CRLF', asCrlf]]) {
      const comparison = migrate.compareChecksum(text, checksum);
      assert.notEqual(comparison, 'contenido-distinto', `${version} en ${eol}`);
      assert.equal(migrate.checksumLabel(comparison).includes('DISTINTO'), false, `${version} en ${eol}`);
    }
  }
});

test('el BOM no cuenta como cambio de contenido', () => {
  const entry = REGISTERED[0];
  const sql = readSql(entry.file);
  assert.notEqual(migrate.compareChecksum('\uFEFF' + sql, entry.checksum), 'contenido-distinto');
});

test('un cambio real de contenido provoca contenido-distinto en las tres variantes', () => {
  for (const { version, file, checksum } of REGISTERED) {
    const sql = readSql(file);
    const mid = Math.floor(sql.length / 2);
    const changed = sql.slice(0, mid) + ' ' + sql.slice(mid);
    const changedVariants = independentVariants(changed);

    assert.deepEqual(
      Object.values(changedVariants).includes(checksum),
      false,
      `${version}: el contenido modificado no debe coincidir con el registrado`,
    );
    assert.equal(migrate.compareChecksum(changed, changedVariants.raw), 'exacto');
    for (const variant of Object.values(changedVariants)) {
      assert.notEqual(migrate.compareChecksum(changed, variant), 'contenido-distinto');
    }
    assert.equal(migrate.compareChecksum(changed, checksum), 'contenido-distinto');

    const appended = sql + '\n-- cambio real de contenido\n';
    assert.equal(migrate.compareChecksum(appended, checksum), 'contenido-distinto');
    assert.equal(migrate.compareChecksum(sql.slice(0, -1), checksum), 'contenido-distinto');
  }
});

test('checksumLabel distingue contenido distinto de solo saltos de línea', () => {
  assert.equal(migrate.checksumLabel('exacto'), 'checksum OK');
  assert.equal(migrate.checksumLabel('saltos-de-linea'), 'checksum OK (solo saltos de línea)');
  assert.equal(migrate.checksumLabel('contenido-distinto'), 'CHECKSUM DISTINTO (contenido distinto)');
});

test('loadMigrations carga las migraciones conocidas con el checksum canónico', () => {
  const byVersion = new Map(migrate.loadMigrations().map((migration) => [migration.version, migration]));
  for (const { version, file } of REGISTERED) {
    const migration = byVersion.get(version);
    assert.ok(migration, `falta la migración ${version}`);
    assert.equal(migration.name, file);
    assert.equal(migration.checksum, migrate.canonicalChecksum(migration.sql));
  }
});
