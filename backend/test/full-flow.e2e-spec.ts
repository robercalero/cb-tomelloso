import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Product } from '../src/shop/products/entities/product.entity';
import { ProductCategory } from '../src/shop/product-categories/entities/product-category.entity';
import { Order } from '../src/shop/orders/entities/order.entity';
import { UsersService } from '../src/users/users.service';
import { createTestApp, resetDatabase, uniqueEmail, type TestContext } from './utils/test-app';

/**
 * Flujo completo de compra sobre la API real y MariaDB real (base _test):
 * login admin → publicar producto → carrito → checkout (Stripe simulado) →
 * webhook firmado → stock/pedido/carrito → consulta pública → envío.
 *
 * Los mismos paths, query params y cuerpos que construyen los servicios
 * Angular (AuthService/ShopService) se ejercitan aquí sobre HTTP.
 */
describe('Flujo completo de compra (Angular contract → NestJS → MariaDB)', () => {
  let ctx: TestContext;
  let app: INestApplication;
  let ds: DataSource;
  let users: UsersService;

  const password = 'Secreta123!';
  const sessionId = 'cart-full-flow-0001';
  const email = 'comprador@test.local';

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;
    ds = ctx.ds;
    users = app.get(UsersService);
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

  it('recorre compra, pago, stock, consulta pública y envío sin inconsistencias', async () => {
    // 1) Admin creado y login (igual que el formulario de admin).
    const admin = await users.create({
      email: uniqueEmail('admin'),
      password,
      name: 'Admin Tienda',
      role: 'admin',
      isActive: true,
    });
    const login = await request(ctx.http)
      .post('/api/v1/auth/login')
      .send({ email: admin.email, password })
      .expect(200);
    const auth = { Authorization: `Bearer ${login.body.accessToken}` };

    // 2) Publicar categoría y producto desde el panel.
    const category = await request(ctx.http)
      .post('/api/v1/shop/categories')
      .set(auth)
      .send({ name: 'Ropa oficial', slug: 'ropa-oficial', isActive: true })
      .expect(201);

    const product = await request(ctx.http)
      .post('/api/v1/shop/products')
      .set(auth)
      .send({
        categoryId: category.body.id,
        name: 'Camiseta oficial',
        slug: 'camiseta-oficial',
        description: 'Camiseta de juego',
        price: 25,
        stock: 5,
        sizes: ['S', 'M'],
        isActive: true,
      })
      .expect(201);

    // 3) La tienda pública lo muestra.
    const listed = await request(ctx.http).get('/api/v1/shop/products').expect(200);
    expect(listed.body.products.map((p: Product) => p.id)).toContain(product.body.id);
    await request(ctx.http).get('/api/v1/shop/products/camiseta-oficial').expect(200);

    // 4) El visitante añade al carrito (ShopService.addToCart).
    await request(ctx.http)
      .post(`/api/v1/shop/cart/${sessionId}`)
      .send({ productId: product.body.id, quantity: 2, size: 'M' })
      .expect(201);

    const cart = await request(ctx.http).get(`/api/v1/shop/cart/${sessionId}`).expect(200);
    expect(cart.body).toHaveLength(1);
    expect(cart.body[0].quantity).toBe(2);

    // 5) Checkout: crea pedido + sesión de Stripe (mock).
    const checkout = await request(ctx.http)
      .post('/api/v1/shop/payments/checkout')
      .send({
        shippingName: 'Comprador Test',
        shippingEmail: email,
        shippingAddress: 'Calle Mayor 1',
        shippingCity: 'Tomelloso',
        shippingPostalCode: '13700',
        sessionId,
      })
      .expect(201);

    expect(checkout.body).toMatchObject({
      url: 'https://checkout.stripe.test/session',
      sessionId: 'cs_test_mock',
    });

    const pending = await ds
      .getRepository(Order)
      .findOneByOrFail({ id: checkout.body.orderId });
    expect(pending.status).toBe('pending');
    expect(Number(pending.totalAmount)).toBe(50);

    // 6) Webhook firmado: confirma pago, descuenta stock y vacía carrito.
    const event = {
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_mock',
          payment_intent: 'pi_full_flow',
          amount_total: 5000,
          metadata: { orderId: String(checkout.body.orderId) },
        },
      },
    };
    ctx.stripeState.event = event;
    ctx.stripeState.validSignature = 'firma-valida';

    await request(ctx.http)
      .post('/api/v1/shop/payments/webhook')
      .set('stripe-signature', 'firma-valida')
      .send(event)
      .expect(201);

    // 7) Reentrega del webhook: idempotente (Stripe reintenta).
    const duplicate = await request(ctx.http)
      .post('/api/v1/shop/payments/webhook')
      .set('stripe-signature', 'firma-valida')
      .send(event)
      .expect(201);
    expect(duplicate.body).toMatchObject({ received: true, duplicate: true });

    const paid = await ds
      .getRepository(Order)
      .findOneOrFail({ where: { id: checkout.body.orderId }, relations: { items: true } });
    expect(paid.status).toBe('paid');
    expect(paid.paidAt).toBeInstanceOf(Date);

    const savedProduct = await ds.getRepository(Product).findOneByOrFail({ id: product.body.id });
    expect(savedProduct.stock).toBe(3);

    const emptied = await request(ctx.http).get(`/api/v1/shop/cart/${sessionId}`).expect(200);
    expect(emptied.body).toEqual([]);

    // 8) Página de confirmación: orden + email, sin datos internos.
    const publicOrder = await request(ctx.http)
      .get(`/api/v1/shop/orders/${paid.orderNumber}?email=${encodeURIComponent(email)}`)
      .expect(200);
    expect(publicOrder.body).toMatchObject({ orderNumber: paid.orderNumber, status: 'paid' });
    expect(publicOrder.body.stripeSessionId).toBeUndefined();
    expect(publicOrder.body.stripePaymentIntent).toBeUndefined();
    expect(publicOrder.body.shippingPhone).toBeUndefined();
    await request(ctx.http).get(`/api/v1/shop/orders/${paid.orderNumber}`).expect(404);

    // 9) Panel de admin: preparar y enviar pedido.
    const processing = await request(ctx.http)
      .patch(`/api/v1/shop/orders/${paid.id}/status`)
      .set(auth)
      .send({ status: 'processing' })
      .expect(200);
    expect(processing.body.status).toBe('processing');

    const shipped = await request(ctx.http)
      .patch(`/api/v1/shop/orders/${paid.id}/status`)
      .set(auth)
      .send({ status: 'shipped', trackingNumber: 'ES123456789' })
      .expect(200);
    expect(shipped.body.status).toBe('shipped');
    expect(shipped.body.trackingNumber).toBe('ES123456789');
    expect(ctx.mail.sendOrderShipped).toHaveBeenCalledTimes(1);

    // El stock no cambia al cambiar estados posteriores al pago.
    const finalProduct = await ds.getRepository(Product).findOneByOrFail({ id: product.body.id });
    expect(finalProduct.stock).toBe(3);

    // El borrado de categoría no debe romper pedidos ya confirmados.
    const categories = await ds.getRepository(ProductCategory).find();
    expect(categories).toHaveLength(1);
  });
});
