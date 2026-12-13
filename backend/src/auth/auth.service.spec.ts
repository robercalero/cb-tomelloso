import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { hashRefreshToken } from '../users/users.service';

describe('AuthService', () => {
  const jwtService = new JwtService({});
  const config = {
    get: (key: string) => {
      if (key === 'JWT_SECRET') return 'unit-jwt-secret';
      if (key === 'JWT_REFRESH_SECRET') return 'unit-refresh-secret';
      if (key === 'JWT_EXPIRES_IN') return '15m';
      if (key === 'JWT_REFRESH_EXPIRES_IN') return '7d';
      return undefined;
    },
  } as unknown as ConfigService;

  function makeUsersMock(user: Record<string, any> | null) {
    return {
      findOne: jest.fn().mockResolvedValue(user),
      findByEmail: jest.fn().mockResolvedValue(user),
      updateRefreshToken: jest.fn().mockImplementation(async (_id: number, token: string | null) => {
        if (user) {
          user.refreshToken = token ? await hashRefreshToken(token) : null;
        }
      }),
    };
  }

  it('genera tokens distintos con jti único en renovaciones consecutivas dentro del mismo segundo', async () => {
    const user: any = {
      id: 7,
      email: 'socio@test.local',
      role: 'socio',
      name: 'Socio',
      isActive: true,
      refreshToken: null,
    };
    const users = makeUsersMock(user);
    const service = new AuthService(users as any, jwtService, config);

    const initialRefresh = await jwtService.signAsync(
      { sub: 7, email: user.email, role: user.role, jti: 'initial-jti' },
      { secret: 'unit-refresh-secret', expiresIn: '7d' },
    );
    await users.updateRefreshToken(7, initialRefresh);

    const r1 = await service.refresh(initialRefresh);
    const r2 = await service.refresh(r1.refreshToken);

    expect(r1.refreshToken).not.toBe(initialRefresh);
    expect(r2.refreshToken).not.toBe(r1.refreshToken);

    const p1 = jwtService.decode(r1.refreshToken) as { jti?: string };
    const p2 = jwtService.decode(r2.refreshToken) as { jti?: string };
    expect(p1.jti).toBeTruthy();
    expect(p2.jti).toBeTruthy();
    expect(p1.jti).not.toBe(p2.jti);

    await expect(service.refresh(initialRefresh)).rejects.toThrow(UnauthorizedException);
    await expect(service.refresh(r1.refreshToken)).rejects.toThrow(UnauthorizedException);
  });

  it('rechaza refresh si el usuario está inactivo o no existe', async () => {
    const user: any = {
      id: 8,
      email: 'inactivo@test.local',
      role: 'visitante',
      isActive: false,
      refreshToken: null,
    };
    const users = makeUsersMock(user);
    const service = new AuthService(users as any, jwtService, config);

    const token = await jwtService.signAsync(
      { sub: 8, email: user.email, role: user.role, jti: 'jti-x' },
      { secret: 'unit-refresh-secret', expiresIn: '7d' },
    );
    await users.updateRefreshToken(8, token);

    await expect(service.refresh(token)).rejects.toThrow(UnauthorizedException);
  });

  it('logout limpia el refreshToken almacenado', async () => {
    const user: any = { id: 9, refreshToken: 'hash' };
    const users = makeUsersMock(user);
    const service = new AuthService(users as any, jwtService, config);

    await service.logout(9);
    expect(users.updateRefreshToken).toHaveBeenCalledWith(9, null);
    expect(user.refreshToken).toBeNull();
  });
});
