import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Product } from '../src/shop/products/entities/product.entity';
import { ProductCategory } from '../src/shop/product-categories/entities/product-category.entity';
import { Order } from '../src/shop/orders/entities/order.entity';
import { createTestApp, resetDatabase, type TestContext } from './utils/test-app';

describe('Webhook de Stripe: cuerpo en bruto y firma (e2e)', () => {
  let ctx: TestContext;
  let app: INestApplication;
  let ds: DataSource;

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;
    ds = ctx.ds;
  });

  afterAll(async () => {
    if (ctx?.app) await ctx.app.close();
  });

  beforeEach(async () => {
    await resetDatabase(ds);
    ctx.stripeState.event = undefined;
    ctx.stripeState.validSignature = undefined;
    jest.clearAllMocks();
  });

  it('valida la firma con el Buffer del cuerpo en bruto, no con el JSON reserializado', async () => {
    const payload = {
      id: 'evt_raw_body',
      type: 'payment_intent.created',
      data: { object: { id: 'pi_raw_body', metadata: { orderId: '999999' } } },
    };
    ctx.stripeState.validSignature = 'firma-valida';
    ctx.stripeState.event = payload;

    await request(ctx.http)
      .post('/api/v1/shop/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', 'firma-valida')
      .send(payload)
      .expect(201);

    expect(ctx.stripe.constructEvent).toHaveBeenCalledTimes(1);
    const [rawPayload, signature] = ctx.stripe.constructEvent.mock.calls[0];
    expect(Buffer.isBuffer(rawPayload)).toBe(true);
    expect(JSON.parse(rawPayload.toString('utf8'))).toEqual(payload);
    expect(signature).toBe('firma-valida');
  });

  it('una firma inválida devuelve 400 y no altera el pedido ni el stock', async () => {
    const category = await ds.getRepository(ProductCategory).save(
      ds.getRepository(ProductCategory).create({
        name: 'Ropa',
        slug: `ropa-${Math.random().toString(36).slice(2)}`,
      }),
    );
    const product = await ds.getRepository(Product).save(
      ds.getRepository(Product).create({
        categoryId: category.id,
        name: 'Camiseta',
        slug: `camiseta-${Math.random().toString(36).slice(2)}`,
        description: 'Camiseta oficial',
        price: 20,
        stock: 10,
        isActive: true,
        images: [],
        sizes: [],
        colors: [],
      }),
    );

    const created = await request(ctx.http)
      .post('/api/v1/shop/orders')
      .send({
        items: [{ productId: product.id, quantity: 2 }],
        shippingName: 'Cliente Test',
        shippingEmail: 'cliente@test.local',
        shippingAddress: 'Calle Mayor 1',
        shippingCity: 'Tomelloso',
        shippingPostalCode: '13700',
      })
      .expect(201);

    ctx.stripeState.event = {
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_invalid_signature',
          payment_intent: 'pi_invalid_signature',
          amount_total: 4000,
          metadata: { orderId: String(created.body.id) },
        },
      },
    };
    ctx.stripeState.validSignature = 'firma-valida';

    await request(ctx.http)
      .post('/api/v1/shop/payments/webhook')
      .set('stripe-signature', 'firma-invalida')
      .send(ctx.stripeState.event)
      .expect(400);

    const order = await ds.getRepository(Order).findOneByOrFail({ id: created.body.id });
    expect(order.status).toBe('pending');
    const saved = await ds.getRepository(Product).findOneByOrFail({ id: product.id });
    expect(saved.stock).toBe(10);
  });

  it('sin firma o sin cuerpo devuelve 400 antes de llamar a Stripe', async () => {
    await request(ctx.http).post('/api/v1/shop/payments/webhook').send({}).expect(400);
    expect(ctx.stripe.constructEvent).not.toHaveBeenCalled();
  });
});
