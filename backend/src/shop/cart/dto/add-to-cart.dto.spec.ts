import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AddToCartDto } from './add-to-cart.dto';

async function validateDto(payload: Record<string, unknown>) {
  const dto = plainToInstance(AddToCartDto, payload);
  return validate(dto, { whitelist: true, forbidNonWhitelisted: true });
}

describe('AddToCartDto', () => {
  it('acepta etiquetas de talla y color de hasta 50 caracteres', async () => {
    const tallaUnica = await validateDto({
      productId: 18,
      quantity: 1,
      size: 'Talla única',
      color: 'Azul',
    });
    expect(tallaUnica).toHaveLength(0);

    const limite = await validateDto({
      productId: 18,
      quantity: 1,
      size: 'x'.repeat(50),
      color: 'x'.repeat(50),
    });
    expect(limite).toHaveLength(0);
  });

  it('rechaza tallas o colores de más de 50 caracteres (400, no 500)', async () => {
    const talla = await validateDto({ productId: 18, quantity: 1, size: 'x'.repeat(51) });
    expect(talla).toHaveLength(1);
    expect(talla[0].property).toBe('size');

    const color = await validateDto({ productId: 18, quantity: 1, color: 'x'.repeat(51) });
    expect(color).toHaveLength(1);
    expect(color[0].property).toBe('color');
  });
});
