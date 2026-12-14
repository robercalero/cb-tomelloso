import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateOrderDto } from './create-order.dto';

const base = {
  items: [{ productId: 18, quantity: 1, size: 'Talla única', color: 'Azul' }],
  shippingName: 'Cliente Test',
  shippingEmail: 'cliente@test.local',
  shippingAddress: 'Calle Mayor 1',
  shippingCity: 'Tomelloso',
  shippingPostalCode: '13700',
};

async function validateDto(payload: Record<string, unknown>) {
  const dto = plainToInstance(CreateOrderDto, payload);
  return validate(dto, { whitelist: true, forbidNonWhitelisted: true });
}

describe('CreateOrderDto', () => {
  it('acepta "Talla única" en las líneas del pedido', async () => {
    expect(await validateDto(base)).toHaveLength(0);
  });

  it('rechaza una talla de más de 50 caracteres', async () => {
    const errors = await validateDto({
      ...base,
      items: [{ productId: 18, quantity: 1, size: 'x'.repeat(51) }],
    });
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('items');
  });
});
