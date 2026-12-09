import { compareRefreshToken, hashRefreshToken, sha256Hex } from './users.service';

describe('hash de refresh tokens', () => {
  it('sha256 produce 64 caracteres hexadecimales y es determinista', () => {
    const hash = sha256Hex('token-de-prueba');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(sha256Hex('token-de-prueba')).toBe(hash);
    expect(sha256Hex('otro-token')).not.toBe(hash);
  });

  it('bcrypt valida el token correcto y rechaza otro con el mismo prefijo', async () => {
    // Dos JWT distintos comparten los primeros >72 bytes; bcrypt truncaría
    // ambos al mismo string. El SHA-256 previo evita esa colisión.
    const prefix = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOjEsImVtYWlsIjoiYSJ9';
    const tokenA = `${prefix}.firma-aaaa`;
    const tokenB = `${prefix}.firma-bbbb`;

    const hash = await hashRefreshToken(tokenA);
    await expect(compareRefreshToken(tokenA, hash)).resolves.toBe(true);
    await expect(compareRefreshToken(tokenB, hash)).resolves.toBe(false);
  });

  it('no guarda el token en claro en el hash', async () => {
    const token = 'eyJ.algo.firma';
    const hash = await hashRefreshToken(token);
    expect(hash).not.toContain(token);
    expect(hash).toMatch(/^\$2[aby]\$/);
  });
});
