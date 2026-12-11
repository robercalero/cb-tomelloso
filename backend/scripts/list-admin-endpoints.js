/**
 * Lista los endpoints administrativos leyendo los metadatos de los
 * controladores. No hay una lista escrita a mano.
 *
 * Uso: npm run routes:admin
 */
require('reflect-metadata');
require('ts-node/register/transpile-only');

const fs = require('node:fs');
const path = require('node:path');
const { RequestMethod } = require('@nestjs/common');
const { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } = require('@nestjs/common/constants');
const { ROLES_KEY } = require('../src/auth/decorators/roles.decorator');

const srcRoot = path.join(__dirname, '..', 'src');

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.name.endsWith('.controller.ts')) out.push(full);
  }
  return out;
}

function asArray(value) {
  if (!value) return [''];
  return Array.isArray(value) ? value : [value];
}

function joinPath(controllerPath, methodPath) {
  const base = String(controllerPath).replace(/^\/+|\/+$/g, '');
  const suffix = String(methodPath).replace(/^\/+|\/+$/g, '');
  return `/api/v1/${[base, suffix].filter(Boolean).join('/')}`;
}

const routes = [];

for (const file of walk(srcRoot)) {
  delete require.cache[require.resolve(file)];
  const moduleExports = require(file);
  for (const exported of Object.values(moduleExports)) {
    if (typeof exported !== 'function' || !exported.prototype) continue;
    const controllerPaths = asArray(Reflect.getMetadata(PATH_METADATA, exported));
    if (!Reflect.getMetadata(PATH_METADATA, exported)) continue;

    const classRoles = Reflect.getMetadata(ROLES_KEY, exported) ?? [];
    const classGuards = Reflect.getMetadata(GUARDS_METADATA, exported) ?? [];

    for (const name of Object.getOwnPropertyNames(exported.prototype)) {
      if (name === 'constructor') continue;
      const handler = exported.prototype[name];
      if (typeof handler !== 'function') continue;
      const verb = Reflect.getMetadata(METHOD_METADATA, handler);
      if (verb === undefined) continue;

      const roles = Reflect.getMetadata(ROLES_KEY, handler) ?? classRoles;
      if (!roles.includes('admin')) continue;

      const methodGuards = Reflect.getMetadata(GUARDS_METADATA, handler) ?? [];
      const guards = [...classGuards, ...methodGuards].map((guard) => guard.name);
      if (!guards.includes('JwtAuthGuard') || !guards.includes('RolesGuard')) continue;

      for (const controllerPath of controllerPaths) {
        for (const methodPath of asArray(Reflect.getMetadata(PATH_METADATA, handler))) {
          routes.push({
            method: RequestMethod[verb],
            path: joinPath(controllerPath, methodPath),
            controller: exported.name,
            handler: name,
            roles: roles.join(','),
          });
        }
      }
    }
  }
}

routes.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
console.log(`Endpoints administrativos: ${routes.length}`);
for (const route of routes) {
  console.log(`${route.method.padEnd(6)} ${route.path.padEnd(42)} ${route.roles.padEnd(12)} ${route.controller}.${route.handler}`);
}
