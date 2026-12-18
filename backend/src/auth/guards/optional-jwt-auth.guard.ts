import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/**
 * Autenticación opcional para endpoints públicos con comportamiento extra
 * cuando hay una sesión válida: si no hay token (o no es válido) deja pasar
 * la petición sin usuario, pero nunca devuelve 401 por sí solo.
 */
@Injectable()
export class OptionalJwtAuthGuard extends AuthGuard('jwt') {
  handleRequest<TUser = any>(_err: unknown, user: TUser): TUser {
    return user || (undefined as unknown as TUser);
  }
}
