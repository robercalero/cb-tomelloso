import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PaymentsService } from './payments.service';

describe('PaymentsService', () => {
  it('rechaza crear checkout cuando STRIPE_SECRET_KEY es placeholder o falta', async () => {
    const config = {
      get: (k: string) => (k === 'STRIPE_SECRET_KEY' ? 'sk_test_placeholder' : undefined),
    } as unknown as ConfigService;
    const service = new PaymentsService(config);

    await expect(
      service.createCheckoutSession({
        items: [{ name: 'Camiseta', price: 20, quantity: 1 }],
        sessionId: 'sess-1',
        orderId: 1,
        successUrl: 'http://localhost:4200/ok',
        cancelUrl: 'http://localhost:4200/cancel',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('construye la sesión de checkout con importe en céntimos cuando hay clave configurada', async () => {
    const config = {
      get: (k: string) => (k === 'STRIPE_SECRET_KEY' ? 'sk_test_real_mock' : 'whsec_test'),
    } as unknown as ConfigService;
    const service = new PaymentsService(config);

    const createSpy = jest
      .spyOn((service as any).stripe.checkout.sessions, 'create')
      .mockResolvedValue({ id: 'cs_123', url: 'https://stripe.test/cs_123' });

    const res = await service.createCheckoutSession({
      items: [{ name: 'Camiseta', price: 19.99, quantity: 2 }],
      sessionId: 'sess-2',
      orderId: 42,
      successUrl: 'http://localhost:4200/ok',
      cancelUrl: 'http://localhost:4200/cancel',
    });

    expect(res).toEqual({
      url: 'https://stripe.test/cs_123',
      sessionId: 'cs_123',
      orderId: 42,
    });
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'payment',
        locale: 'es',
        metadata: { cartSessionId: 'sess-2', orderId: '42' },
        line_items: [
          expect.objectContaining({
            quantity: 2,
            price_data: expect.objectContaining({ unit_amount: 1999, currency: 'eur' }),
          }),
        ],
      }),
    );
  });
});
