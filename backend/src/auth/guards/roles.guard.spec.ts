import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';

function contextWithRole(role?: string): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({ user: role ? { role } : undefined }),
    }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  function guardWith(requiredRoles: string[] | undefined) {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue(requiredRoles),
    } as unknown as Reflector;
    return new RolesGuard(reflector);
  }

  it('permite el acceso si el handler no declara roles', () => {
    expect(guardWith(undefined).canActivate(contextWithRole('visitante'))).toBe(true);
  });

  it('permite el acceso cuando el rol del usuario está autorizado', () => {
    expect(guardWith(['admin', 'editor']).canActivate(contextWithRole('editor'))).toBe(true);
  });

  it('deniega cuando el rol no está autorizado', () => {
    expect(guardWith(['admin']).canActivate(contextWithRole('visitante'))).toBe(false);
  });

  it('deniega si no hay usuario autenticado', () => {
    expect(guardWith(['admin']).canActivate(contextWithRole())).toBe(false);
  });

  it('deniega aunque el rol venga manipulado en otra propiedad', () => {
    const ctx = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({ getRequest: () => ({ user: { role: 'visitante' }, headers: { 'x-role': 'admin' } }) }),
    } as unknown as ExecutionContext;
    expect(guardWith(['admin']).canActivate(ctx)).toBe(false);
  });
});
