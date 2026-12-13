import { RequestMethod, type INestApplication } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import { ROLES_KEY } from '../../src/auth/decorators/roles.decorator';

export interface AdminRoute {
  method: string;
  path: string;
  controller: string;
  handler: string;
  roles: string[];
  guards: string[];
}

function asArray(value: string | string[] | undefined): string[] {
  if (!value) return [''];
  return Array.isArray(value) ? value : [value];
}

function joinPath(controllerPath: string, methodPath: string): string {
  const base = controllerPath.replace(/^\/+|\/+$/g, '');
  const suffix = methodPath.replace(/^\/+|\/+$/g, '');
  return `/api/v1/${[base, suffix].filter(Boolean).join('/')}`;
}

/**
 * Inventario de rutas administrativas construido desde los metadatos de los
 * controladores ya registrados en Nest. No hay lista escrita a mano.
 */
export function collectAdminRoutes(app: INestApplication): AdminRoute[] {
  const modules = app.get(ModulesContainer);
  const routes: AdminRoute[] = [];

  for (const moduleRef of modules.values()) {
    for (const wrapper of moduleRef.controllers.values()) {
      const controller = wrapper.metatype as (new (...args: never[]) => unknown) | undefined;
      if (!controller) continue;

      const controllerName = controller.name;
      const classRoles = (Reflect.getMetadata(ROLES_KEY, controller) as string[] | undefined) ?? [];
      const classGuards =
        (Reflect.getMetadata(GUARDS_METADATA, controller) as (new () => unknown)[] | undefined) ?? [];
      const controllerPaths = asArray(
        Reflect.getMetadata(PATH_METADATA, controller) as string | string[] | undefined,
      );

      for (const propertyName of Object.getOwnPropertyNames(controller.prototype)) {
        if (propertyName === 'constructor') continue;
        const handler = (controller.prototype as Record<string, unknown>)[propertyName];
        if (typeof handler !== 'function') continue;

        const requestMethod = Reflect.getMetadata(METHOD_METADATA, handler) as
          | RequestMethod
          | undefined;
        if (requestMethod === undefined) continue;

        const methodRoles =
          (Reflect.getMetadata(ROLES_KEY, handler) as string[] | undefined) ?? classRoles;
        if (!methodRoles.includes('admin')) continue;

        const methodGuards =
          (Reflect.getMetadata(GUARDS_METADATA, handler) as (new () => unknown)[] | undefined) ?? [];
        const methodPaths = asArray(
          Reflect.getMetadata(PATH_METADATA, handler) as string | string[] | undefined,
        );

        for (const controllerPath of controllerPaths) {
          for (const methodPath of methodPaths) {
            routes.push({
              method: RequestMethod[requestMethod],
              path: joinPath(controllerPath, methodPath),
              controller: controllerName,
              handler: propertyName,
              roles: methodRoles,
              guards: [...classGuards, ...methodGuards].map((guard) => guard.name),
            });
          }
        }
      }
    }
  }

  return routes.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
}

/** Sustituye parámetros de ruta por valores inofensivos para las pruebas. */
export function concretePath(path: string): string {
  return path.replace(/:[^/]+/g, '999999');
}
