import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { Product } from '../src/shop/products/entities/product.entity';
import { ProductCategory } from '../src/shop/product-categories/entities/product-category.entity';
import { Order } from '../src/shop/orders/entities/order.entity';
import { OrdersService } from '../src/shop/orders/orders.service';
import { UsersService } from '../src/users/users.service';
import { createTestApp, resetDatabase, uniqueEmail, type TestContext } from './utils/test-app';

describe('Tienda: carrito, pedidos, stock y Stripe (e2e)', () => {
  let ctx: TestContext;
  let app: INestApplication;
  let ds: DataSource;
  let orders: OrdersService;
  let users: UsersService;

  const password = 'Secreta123!';
  const sessionId = 'cart-e2e-0000000001';

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;
    ds = ctx.ds;
    orders = app.get(OrdersService);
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

  async function fixtureProduct(overrides: Partial<Product> = {}): Promise<Product> {
    const categoryRepo = ds.getRepository(ProductCategory);
    const productRepo = ds.getRepository(Product);
    const category = await categoryRepo.save(
      categoryRepo.create({ name: 'Ropa', slug: `ropa-${Math.random().toString(36).slice(2)}` }),
    );
    return productRepo.save(
      productRepo.create({
        categoryId: category.id,
        name: 'Camiseta',
        slug: `camiseta-${Math.random().toString(36).slice(2)}`,
        description: 'Camiseta oficial',
        price: 19.99,
        stock: 10,
        isActive: true,
        images: ['/images/camiseta.jpg'],
        sizes: ['S', 'M', 'L'],
        colors: [{ name: 'Azul', hex: '#0000ff' }],
        ...overrides,
      }),
    );
  }

  function orderPayload(items: { productId: number; quantity: number }[], overrides: Record<string, unknown> = {}) {
    return {
      items,
      shippingName: 'Cliente Test',
      shippingEmail: 'cliente@test.local',
      shippingAddress: 'Calle Mayor 1',
      shippingCity: 'Tomelloso',
      shippingPostalCode: '13700',
      ...overrides,
    };
  }

  it('gestiona el carrito y valida stock', async () => {
    const product = await fixtureProduct({ stock: 3 });

    const added = await request(ctx.http)
      .post(`/api/v1/shop/cart/${sessionId}`)
      .send({ productId: product.id, quantity: 2, size: 'M', color: 'Azul' })
      .expect(201);
    expect(added.body.quantity).toBe(2);

    const cart = await request(ctx.http).get(`/api/v1/shop/cart/${sessionId}`).expect(200);
    expect(cart.body).toHaveLength(1);
    expect(cart.body[0].product.id).toBe(product.id);

    await request(ctx.http)
      .post(`/api/v1/shop/cart/${sessionId}`)
      .send({ productId: product.id, quantity: 2, size: 'M', color: 'Azul' })
      .expect(400);

    const updated = await request(ctx.http)
      .patch(`/api/v1/shop/cart/${sessionId}/${added.body.id}`)
      .send({ quantity: 3 })
      .expect(200);
    expect(updated.body.quantity).toBe(3);

    await request(ctx.http)
      .patch(`/api/v1/shop/cart/${sessionId}/${added.body.id}`)
      .send({ quantity: 4 })
      .expect(400);

    await request(ctx.http)
      .delete(`/api/v1/shop/cart/${sessionId}/${added.body.id}`)
      .expect(200);

    const empty = await request(ctx.http).get(`/api/v1/shop/cart/${sessionId}`).expect(200);
    expect(empty.body).toEqual([]);
  });

  it('acepta tallas largas ("Talla única") en carrito y order_items', async () => {
    const product = await fixtureProduct({ stock: 5, sizes: ['Talla única'] });

    const added = await request(ctx.http)
      .post(`/api/v1/shop/cart/${sessionId}`)
      .send({ productId: product.id, quantity: 1, size: 'Talla única', color: 'Azul' })
      .expect(201);
    expect(added.body.size).toBe('Talla única');

    // El DTO corta en 50: 51 devuelve 400, no un 500 de MySQL.
    await request(ctx.http)
      .post(`/api/v1/shop/cart/${sessionId}`)
      .send({ productId: product.id, quantity: 1, size: 'x'.repeat(51) })
      .expect(400);

    const checkout = await request(ctx.http)
      .post('/api/v1/shop/payments/checkout')
      .send({
        shippingName: 'Cliente Test',
        shippingEmail: 'cliente@test.local',
        shippingAddress: 'Calle Mayor 1',
        shippingCity: 'Tomelloso',
        shippingPostalCode: '13700',
        sessionId,
      })
      .expect(201);

    const order = await ds.getRepository(Order).findOne({
      where: { id: checkout.body.orderId },
      relations: { items: true },
    });
    expect(order?.items?.[0]?.size).toBe('Talla única');
  });

  it('rechaza carritos con identificadores triviales', async () => {
    await request(ctx.http).get('/api/v1/shop/cart/abc').expect(400);
  });

  it('crea pedidos, calcula el total y rechaza stock insuficiente o producto inactivo', async () => {
    const product = await fixtureProduct({ stock: 2, price: 19.99 });

    const created = await request(ctx.http)
      .post('/api/v1/shop/orders')
      .send(orderPayload([{ productId: product.id, quantity: 2 }], { sessionId }))
      .expect(201);

    expect(created.body.status).toBe('pending');
    expect(Number(created.body.totalAmount)).toBe(39.98);
    expect(created.body.orderNumber).toMatch(/^CBT-\d{4}-\d{4}$/);
    expect(created.body.items).toHaveLength(1);

    await request(ctx.http)
      .post('/api/v1/shop/orders')
      .send(orderPayload([{ productId: product.id, quantity: 3 }]))
      .expect(400);

    const inactive = await fixtureProduct({ stock: 5, isActive: false });
    await request(ctx.http)
      .post('/api/v1/shop/orders')
      .send(orderPayload([{ productId: inactive.id, quantity: 1 }]))
      .expect(400);
  });

  it('confirma el pago, descuenta stock, vacía el carrito y es idempotente', async () => {
    const product = await fixtureProduct({ stock: 10 });
    await request(ctx.http)
      .post(`/api/v1/shop/cart/${sessionId}`)
      .send({ productId: product.id, quantity: 2 })
      .expect(201);

    const created = await request(ctx.http)
      .post('/api/v1/shop/orders')
      .send(orderPayload([{ productId: product.id, quantity: 2 }], { sessionId }))
      .expect(201);

    const orderId = created.body.id;
    await orders.confirmPayment(orderId, 'cs_test_unique_1', 'pi_test_1', 3998);

    const after = await ds.getRepository(Order).findOne({ where: { id: orderId }, relations: { items: true } });
    expect(after?.status).toBe('paid');
    expect(after?.paidAt).toBeInstanceOf(Date);
    expect(after?.stripeSessionId).toBe('cs_test_unique_1');

    const savedProduct = await ds.getRepository(Product).findOneByOrFail({ id: product.id });
    expect(savedProduct.stock).toBe(8);

    const cart = await request(ctx.http).get(`/api/v1/shop/cart/${sessionId}`).expect(200);
    expect(cart.body).toEqual([]);

    // El detalle por sesión de Stripe exige el email del comprador.
    await request(ctx.http).get('/api/v1/shop/orders/by-stripe-session/cs_test_unique_1').expect(404);
    await request(ctx.http)
      .get('/api/v1/shop/orders/by-stripe-session/cs_test_unique_1?email=otro@test.local')
      .expect(404);
    const bySession = await request(ctx.http)
      .get('/api/v1/shop/orders/by-stripe-session/cs_test_unique_1?email=CLIENTE@test.local')
      .expect(200);
    expect(bySession.body.orderNumber).toBe(after?.orderNumber);
    expect(bySession.body.shippingPhone).toBeUndefined();
    expect(bySession.body.stripeSessionId).toBeUndefined();

    // Segunda confirmación: no vuelve a descontar.
    await orders.confirmPayment(orderId, 'cs_test_unique_1', 'pi_test_1', 3998);
    const still = await ds.getRepository(Product).findOneByOrFail({ id: product.id });
    expect(still.stock).toBe(8);
  });

  it('dos confirmaciones concurrentes descuentan el stock una sola vez', async () => {
    const product = await fixtureProduct({ stock: 10 });
    const created = await request(ctx.http)
      .post('/api/v1/shop/orders')
      .send(orderPayload([{ productId: product.id, quantity: 3 }]))
      .expect(201);

    await Promise.all([
      orders.confirmPayment(created.body.id, 'cs_test_concurrent', 'pi_test_concurrent', 5997),
      orders.confirmPayment(created.body.id, 'cs_test_concurrent', 'pi_test_concurrent', 5997),
    ]);

    const saved = await ds.getRepository(Product).findOneByOrFail({ id: product.id });
    expect(saved.stock).toBe(7);

    const order = await ds.getRepository(Order).findOneByOrFail({ id: created.body.id });
    expect(order.status).toBe('paid');
  });

  it('si un artículo no tiene stock cancela el pedido sin descontar los demás', async () => {
    const productA = await fixtureProduct({ stock: 10, name: 'A' });
    const productB = await fixtureProduct({ stock: 1, name: 'B' });

    const created = await request(ctx.http)
      .post('/api/v1/shop/orders')
      .send(
        orderPayload([
          { productId: productA.id, quantity: 2 },
          { productId: productB.id, quantity: 1 },
        ]),
      )
      .expect(201);

    // Otra compra agota B antes de que llegue el webhook.
    await ds.getRepository(Product).update(productB.id, { stock: 0 });

    await orders.confirmPayment(created.body.id, 'cs_test_nostock', 'pi_test_nostock');

    const order = await ds.getRepository(Order).findOneByOrFail({ id: created.body.id });
    expect(order.status).toBe('cancelled');

    const savedA = await ds.getRepository(Product).findOneByOrFail({ id: productA.id });
    expect(savedA.stock).toBe(10); // no se descontó parcialmente
  });

  it('cancela si el importe capturado por Stripe no coincide con el pedido', async () => {
    const product = await fixtureProduct({ stock: 10 });
    const created = await request(ctx.http)
      .post('/api/v1/shop/orders')
      .send(orderPayload([{ productId: product.id, quantity: 1 }]))
      .expect(201);

    await orders.confirmPayment(created.body.id, 'cs_test_amount', 'pi_test_amount', 1);

    const order = await ds.getRepository(Order).findOneByOrFail({ id: created.body.id });
    expect(order.status).toBe('cancelled');
    const saved = await ds.getRepository(Product).findOneByOrFail({ id: product.id });
    expect(saved.stock).toBe(10);
  });

  it('webhook: rechaza firma inválida, confirma una vez y detecta duplicados', async () => {
    const product = await fixtureProduct({ stock: 10 });
    const created = await request(ctx.http)
      .post('/api/v1/shop/orders')
      .send(orderPayload([{ productId: product.id, quantity: 2 }]))
      .expect(201);

    const event = {
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_webhook_1',
          payment_intent: 'pi_webhook_1',
          amount_total: 3998,
          metadata: { orderId: String(created.body.id) },
        },
      },
    };

    ctx.stripeState.event = event;
    ctx.stripeState.validSignature = 'valid-sig';

    await request(ctx.http)
      .post('/api/v1/shop/payments/webhook')
      .set('stripe-signature', 'bad-sig')
      .send(event)
      .expect(400);

    const first = await request(ctx.http)
      .post('/api/v1/shop/payments/webhook')
      .set('stripe-signature', 'valid-sig')
      .send(event)
      .expect(201);
    expect(first.body).toEqual({ received: true });

    const afterFirst = await ds.getRepository(Product).findOneByOrFail({ id: product.id });
    expect(afterFirst.stock).toBe(8);

    const second = await request(ctx.http)
      .post('/api/v1/shop/payments/webhook')
      .set('stripe-signature', 'valid-sig')
      .send(event)
      .expect(201);
    expect(second.body).toMatchObject({ received: true, duplicate: true });

    const afterSecond = await ds.getRepository(Product).findOneByOrFail({ id: product.id });
    expect(afterSecond.stock).toBe(8);
  });

  it('protege los datos del pedido: requiere email y no expone campos internos', async () => {
    const product = await fixtureProduct({ stock: 10 });
    const created = await request(ctx.http)
      .post('/api/v1/shop/orders')
      .send(orderPayload([{ productId: product.id, quantity: 1 }], { notes: 'Nota privada', shippingPhone: '600000000' }))
      .expect(201);

    const orderNumber = created.body.orderNumber as string;

    await request(ctx.http).get(`/api/v1/shop/orders/${orderNumber}`).expect(404);
    await request(ctx.http).get(`/api/v1/shop/orders/${orderNumber}?email=otro@test.local`).expect(404);

    const res = await request(ctx.http)
      .get(`/api/v1/shop/orders/${orderNumber}?email=CLIENTE@test.local`)
      .expect(200);

    expect(res.body.orderNumber).toBe(orderNumber);
    expect(res.body.shippingPhone).toBeUndefined();
    expect(res.body.notes).toBeUndefined();
    expect(res.body.stripeSessionId).toBeUndefined();
    expect(res.body.stripePaymentIntent).toBeUndefined();
  });

  it('el listado de pedidos exige rol admin/editor', async () => {
    await request(ctx.http).get('/api/v1/shop/orders').expect(401);
  });

  it('marcar un pedido como pagado desde admin descuenta stock; transición inválida devuelve 400', async () => {
    const product = await fixtureProduct({ stock: 10 });
    const created = await request(ctx.http)
      .post('/api/v1/shop/orders')
      .send(orderPayload([{ productId: product.id, quantity: 2 }]))
      .expect(201);

    const admin = await users.create({
      email: uniqueEmail('admin'),
      password,
      name: 'Admin',
      role: 'admin',
      isActive: true,
    });
    const login = await request(ctx.http)
      .post('/api/v1/auth/login')
      .send({ email: admin.email, password })
      .expect(200);
    const auth = { Authorization: `Bearer ${login.body.accessToken}` };

    await request(ctx.http)
      .patch(`/api/v1/shop/orders/${created.body.id}/status`)
      .set(auth)
      .send({ status: 'shipped' })
      .expect(400);

    const paid = await request(ctx.http)
      .patch(`/api/v1/shop/orders/${created.body.id}/status`)
      .set(auth)
      .send({ status: 'paid' })
      .expect(200);
    expect(paid.body.status).toBe('paid');

    const saved = await ds.getRepository(Product).findOneByOrFail({ id: product.id });
    expect(saved.stock).toBe(8);
  });

  it('vacía el carrito completo con DELETE /shop/cart/:sessionId', async () => {
    const product = await fixtureProduct({ stock: 5 });
    await request(ctx.http)
      .post(`/api/v1/shop/cart/${sessionId}`)
      .send({ productId: product.id, quantity: 2 })
      .expect(201);

    await request(ctx.http).delete(`/api/v1/shop/cart/${sessionId}`).expect(200);
    const after = await request(ctx.http).get(`/api/v1/shop/cart/${sessionId}`).expect(200);
    expect(after.body).toEqual([]);
  });

  it('checkout rechaza carrito vacío y cancela pedido huérfano si Stripe falla', async () => {
    await request(ctx.http)
      .post('/api/v1/shop/payments/checkout')
      .send({
        shippingName: 'Cliente Test',
        shippingEmail: 'cliente@test.local',
        shippingAddress: 'Calle Mayor 1',
        shippingCity: 'Tomelloso',
        shippingPostalCode: '13700',
        sessionId,
      })
      .expect(400);

    const product = await fixtureProduct({ stock: 5 });
    await request(ctx.http)
      .post(`/api/v1/shop/cart/${sessionId}`)
      .send({ productId: product.id, quantity: 1 })
      .expect(201);

    ctx.stripe.createCheckoutSession.mockRejectedValueOnce(new Error('Stripe down'));
    await request(ctx.http)
      .post('/api/v1/shop/payments/checkout')
      .send({
        shippingName: 'Cliente Test',
        shippingEmail: 'cliente@test.local',
        shippingAddress: 'Calle Mayor 1',
        shippingCity: 'Tomelloso',
        shippingPostalCode: '13700',
        sessionId,
      })
      .expect(500);

    const allOrders = await ds.getRepository(Order).find();
    expect(allOrders).toHaveLength(1);
    expect(allOrders[0].status).toBe('cancelled');
    const saved = await ds.getRepository(Product).findOneByOrFail({ id: product.id });
    expect(saved.stock).toBe(5);
  });

  it('webhook rechaza peticiones sin firma y no altera pedidos en eventos no relevantes', async () => {
    await request(ctx.http).post('/api/v1/shop/payments/webhook').send({}).expect(400);

    const product = await fixtureProduct({ stock: 5 });
    const created = await request(ctx.http)
      .post('/api/v1/shop/orders')
      .send(orderPayload([{ productId: product.id, quantity: 2 }]))
      .expect(201);

    ctx.stripeState.event = {
      type: 'payment_intent.created',
      data: { object: { id: 'pi_1', metadata: { orderId: String(created.body.id) } } },
    };
    ctx.stripeState.validSignature = 'sig-ok';

    const res = await request(ctx.http)
      .post('/api/v1/shop/payments/webhook')
      .set('stripe-signature', 'sig-ok')
      .send(ctx.stripeState.event)
      .expect(201);
    expect(res.body).toEqual({ received: true });

    const order = await ds.getRepository(Order).findOneByOrFail({ id: created.body.id });
    expect(order.status).toBe('pending');
  });

  it('paginación cursor de pedidos, control de roles y restauración de stock en cancelación/reembolso', async () => {
    const product = await fixtureProduct({ stock: 10 });
    const orderA = await request(ctx.http)
      .post('/api/v1/shop/orders')
      .send(orderPayload([{ productId: product.id, quantity: 2 }]))
      .expect(201);
    const orderB = await request(ctx.http)
      .post('/api/v1/shop/orders')
      .send(orderPayload([{ productId: product.id, quantity: 3 }]))
      .expect(201);

    const admin = await users.create({
      email: uniqueEmail('admin'),
      password,
      name: 'Admin',
      role: 'admin',
      isActive: true,
    });
    const socio = await users.create({
      email: uniqueEmail('socio'),
      password,
      name: 'Socio',
      role: 'socio',
      isActive: true,
    });
    const adminLogin = await request(ctx.http)
      .post('/api/v1/auth/login')
      .send({ email: admin.email, password })
      .expect(200);
    const socioLogin = await request(ctx.http)
      .post('/api/v1/auth/login')
      .send({ email: socio.email, password })
      .expect(200);
    const adminAuth = { Authorization: `Bearer ${adminLogin.body.accessToken}` };
    const socioAuth = { Authorization: `Bearer ${socioLogin.body.accessToken}` };

    await request(ctx.http).get('/api/v1/shop/orders').set(socioAuth).expect(403);
    await request(ctx.http)
      .get(`/api/v1/shop/orders/admin/${orderA.body.orderNumber}`)
      .set(socioAuth)
      .expect(403);

    const page1 = await request(ctx.http)
      .get('/api/v1/shop/orders?limit=1')
      .set(adminAuth)
      .expect(200);
    expect(page1.body.orders).toHaveLength(1);
    expect(page1.body.nextCursor).toBeTruthy();

    // DTO rechaza estados inválidos y campos no permitidos.
    await request(ctx.http)
      .patch(`/api/v1/shop/orders/${orderA.body.id}/status`)
      .set(adminAuth)
      .send({ status: 'inventado' })
      .expect(400);
    await request(ctx.http)
      .patch(`/api/v1/shop/orders/${orderA.body.id}/status`)
      .set(adminAuth)
      .send({ status: 'cancelled', hacked: true })
      .expect(400);

    // Cancelar pedido pending no incrementa stock.
    await request(ctx.http)
      .patch(`/api/v1/shop/orders/${orderA.body.id}/status`)
      .set(adminAuth)
      .send({ status: 'cancelled' })
      .expect(200);
    expect((await ds.getRepository(Product).findOneByOrFail({ id: product.id })).stock).toBe(10);

    // Pagar B (descuenta 3 -> stock 7) -> processing -> cancelled (restaura 3 -> stock 10).
    await request(ctx.http)
      .patch(`/api/v1/shop/orders/${orderB.body.id}/status`)
      .set(adminAuth)
      .send({ status: 'paid' })
      .expect(200);
    expect((await ds.getRepository(Product).findOneByOrFail({ id: product.id })).stock).toBe(7);

    await request(ctx.http)
      .patch(`/api/v1/shop/orders/${orderB.body.id}/status`)
      .set(adminAuth)
      .send({ status: 'processing' })
      .expect(200);
    await request(ctx.http)
      .patch(`/api/v1/shop/orders/${orderB.body.id}/status`)
      .set(adminAuth)
      .send({ status: 'cancelled' })
      .expect(200);
    expect((await ds.getRepository(Product).findOneByOrFail({ id: product.id })).stock).toBe(10);

    // Enviar trackingNumber al marcar shipped reenvía el tracking a MailService.
    const orderC = await request(ctx.http)
      .post('/api/v1/shop/orders')
      .send(orderPayload([{ productId: product.id, quantity: 1 }]))
      .expect(201);
    await request(ctx.http)
      .patch(`/api/v1/shop/orders/${orderC.body.id}/status`)
      .set(adminAuth)
      .send({ status: 'paid' })
      .expect(200);
    await request(ctx.http)
      .patch(`/api/v1/shop/orders/${orderC.body.id}/status`)
      .set(adminAuth)
      .send({ status: 'processing' })
      .expect(200);
    await request(ctx.http)
      .patch(`/api/v1/shop/orders/${orderC.body.id}/status`)
      .set(adminAuth)
      .send({ status: 'shipped', trackingNumber: 'TRACK-999' })
      .expect(200);
    expect(ctx.mail.sendOrderShipped).toHaveBeenCalledWith(expect.anything(), 'TRACK-999');
  });

  it('catálogo público de productos y categorías: filtros, búsqueda segura, slug único y soft delete', async () => {
    const admin = await users.create({
      email: uniqueEmail('admin'),
      password,
      name: 'Admin',
      role: 'admin',
      isActive: true,
    });
    const login = await request(ctx.http)
      .post('/api/v1/auth/login')
      .send({ email: admin.email, password })
      .expect(200);
    const auth = { Authorization: `Bearer ${login.body.accessToken}` };

    const cat = await request(ctx.http)
      .post('/api/v1/shop/categories')
      .set(auth)
      .send({ name: 'Accesorios', slug: 'accesorios', isActive: true })
      .expect(201);

    const p1 = await request(ctx.http)
      .post('/api/v1/shop/products')
      .set(auth)
      .send({
        categoryId: cat.body.id,
        name: 'Bufanda 100% Oficial',
        slug: 'bufanda-oficial',
        description: 'Bufanda del club',
        price: 15,
        stock: 20,
        isFeatured: true,
        isActive: true,
        tags: ['bufanda', 'invierno'],
      })
      .expect(201);

    await request(ctx.http)
      .post('/api/v1/shop/products')
      .set(auth)
      .send({
        categoryId: cat.body.id,
        name: 'Duplicado',
        slug: 'bufanda-oficial',
        price: 10,
        stock: 1,
      })
      .expect(409);

    // Búsqueda con caracteres especiales (% y ") no rompe la SQL query.
    const search = await request(ctx.http)
      .get('/api/v1/shop/products?search=100%25&category=accesorios&featured=true')
      .expect(200);
    expect(search.body.total).toBe(1);
    expect(search.body.products[0].id).toBe(p1.body.id);

    const quoteSearch = await request(ctx.http)
      .get('/api/v1/shop/products?search=a%22b')
      .expect(200);
    expect(quoteSearch.body.products).toEqual([]);

    await request(ctx.http).delete(`/api/v1/shop/products/${p1.body.id}`).set(auth).expect(200);
    await request(ctx.http).get('/api/v1/shop/products/bufanda-oficial').expect(404);
  });

  it('includeInactive solo amplía el catálogo para admin/editor y permite reactivar', async () => {
    const active = await fixtureProduct({ name: 'Activo', isActive: true });
    const inactive = await fixtureProduct({ name: 'Inactivo', isActive: false });

    async function tokenFor(role: 'admin' | 'editor' | 'socio' | 'visitante') {
      const user = await users.create({
        email: uniqueEmail(role),
        password,
        name: `Usuario ${role}`,
        role,
        isActive: true,
      });
      const login = await request(ctx.http)
        .post('/api/v1/auth/login')
        .send({ email: user.email, password })
        .expect(200);
      return login.body.accessToken as string;
    }

    const sortedIds = (body: { products: Product[] }) =>
      body.products.map((p) => p.id).sort((a, b) => a - b);
    const activeIds = [active.id];

    // Sin token, visitante y socio: includeInactive no altera el catálogo público.
    const publicRes = await request(ctx.http)
      .get('/api/v1/shop/products?includeInactive=true&limit=50')
      .expect(200);
    expect(sortedIds(publicRes.body)).toEqual(activeIds);

    const visitorToken = await tokenFor('visitante');
    const visitorRes = await request(ctx.http)
      .get('/api/v1/shop/products?includeInactive=true&limit=50')
      .set('Authorization', `Bearer ${visitorToken}`)
      .expect(200);
    expect(sortedIds(visitorRes.body)).toEqual(activeIds);

    const socioToken = await tokenFor('socio');
    const socioRes = await request(ctx.http)
      .get('/api/v1/shop/products?includeInactive=true&limit=50')
      .set('Authorization', `Bearer ${socioToken}`)
      .expect(200);
    expect(sortedIds(socioRes.body)).toEqual(activeIds);

    // Admin y editor ven activos e inactivos.
    const bothIds = [active.id, inactive.id].sort((a, b) => a - b);
    const editorToken = await tokenFor('editor');
    const editorRes = await request(ctx.http)
      .get('/api/v1/shop/products?includeInactive=true&limit=50')
      .set('Authorization', `Bearer ${editorToken}`)
      .expect(200);
    expect(sortedIds(editorRes.body)).toEqual(bothIds);

    const adminToken = await tokenFor('admin');
    const adminRes = await request(ctx.http)
      .get('/api/v1/shop/products?includeInactive=true&limit=50')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(sortedIds(adminRes.body)).toEqual(bothIds);

    // Sin includeInactive, el admin también recibe solo activos.
    const adminPublic = await request(ctx.http)
      .get('/api/v1/shop/products?limit=50')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(sortedIds(adminPublic.body)).toEqual(activeIds);

    // Reactivación con el PATCH existente (admin/editor) y vuelta al catálogo público.
    const reactivated = await request(ctx.http)
      .patch(`/api/v1/shop/products/${inactive.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: true })
      .expect(200);
    expect(reactivated.body.isActive).toBe(true);
    const after = await request(ctx.http).get('/api/v1/shop/products?limit=50').expect(200);
    expect(sortedIds(after.body)).toEqual(bothIds);
  });

  it('includeInactive ignora tokens inválidos o caducados y devuelve solo activos', async () => {
    const active = await fixtureProduct({ name: 'Activo', isActive: true });
    await fixtureProduct({ name: 'Inactivo', isActive: false });

    const admin = await users.create({
      email: uniqueEmail('admin'),
      password,
      name: 'Admin',
      role: 'admin',
      isActive: true,
    });
    const jwt = new JwtService({ secret: app.get(ConfigService).get<string>('JWT_SECRET') });
    const expiredToken = jwt.sign(
      { sub: admin.id, email: admin.email, role: 'admin' },
      { expiresIn: '-10s' },
    );
    const wrongSecretToken = new JwtService({ secret: 'clave-incorrecta-solo-test' }).sign({
      sub: admin.id,
      email: admin.email,
      role: 'admin',
    });

    for (const token of ['token-malformado', wrongSecretToken, expiredToken]) {
      const res = await request(ctx.http)
        .get('/api/v1/shop/products?includeInactive=true&limit=50')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(res.body.products.map((p: Product) => p.id)).toEqual([active.id]);
      expect(res.body.total).toBe(1);
    }
  });

  it('un token válido de una cuenta inactiva no obtiene privilegios', async () => {
    const active = await fixtureProduct({ name: 'Activo', isActive: true });
    const inactive = await fixtureProduct({ name: 'Inactivo', isActive: false });

    const admin = await users.create({
      email: uniqueEmail('admin'),
      password,
      name: 'Admin',
      role: 'admin',
      isActive: true,
    });
    const login = await request(ctx.http)
      .post('/api/v1/auth/login')
      .send({ email: admin.email, password })
      .expect(200);
    const auth = { Authorization: `Bearer ${login.body.accessToken}` };

    await users.update(admin.id, { isActive: false });

    // La guarda opcional lo trata como anónimo: no amplía el catálogo.
    const list = await request(ctx.http)
      .get('/api/v1/shop/products?includeInactive=true&limit=50')
      .set(auth)
      .expect(200);
    expect(list.body.products.map((p: Product) => p.id)).toEqual([active.id]);
    expect(list.body.total).toBe(1);

    // Tampoco conserva privilegios en rutas protegidas.
    await request(ctx.http)
      .patch(`/api/v1/shop/products/${inactive.id}`)
      .set(auth)
      .send({ isActive: true })
      .expect(401);
    const saved = await ds.getRepository(Product).findOneByOrFail({ id: inactive.id });
    expect(saved.isActive).toBe(false);
  });

  it('añade Vary siempre y Cache-Control privado solo al incluir inactivos', async () => {
    const active = await fixtureProduct({ name: 'Activo', isActive: true });
    await fixtureProduct({ name: 'Inactivo', isActive: false });

    const admin = await users.create({
      email: uniqueEmail('admin'),
      password,
      name: 'Admin',
      role: 'admin',
      isActive: true,
    });
    const login = await request(ctx.http)
      .post('/api/v1/auth/login')
      .send({ email: admin.email, password })
      .expect(200);
    const adminAuth = { Authorization: `Bearer ${login.body.accessToken}` };

    const adminInactive = await request(ctx.http)
      .get('/api/v1/shop/products?includeInactive=true&limit=50')
      .set(adminAuth)
      .expect(200);
    expect(adminInactive.body.products).toHaveLength(2);
    expect(adminInactive.headers.vary).toBe('Authorization');
    expect(adminInactive.headers['cache-control']).toBe('private, no-store');

    const publicInactive = await request(ctx.http)
      .get('/api/v1/shop/products?includeInactive=true&limit=50')
      .expect(200);
    expect(publicInactive.body.products.map((p: Product) => p.id)).toEqual([active.id]);
    expect(publicInactive.headers.vary).toBe('Authorization');
    expect(publicInactive.headers['cache-control']).toBeUndefined();

    const adminPublic = await request(ctx.http)
      .get('/api/v1/shop/products?limit=50')
      .set(adminAuth)
      .expect(200);
    expect(adminPublic.headers.vary).toBe('Authorization');
    expect(adminPublic.headers['cache-control']).toBeUndefined();
  });

  it('includeInactive mantiene los filtros category y search', async () => {
    const categoryRepo = ds.getRepository(ProductCategory);
    const productRepo = ds.getRepository(Product);
    const ropa = await categoryRepo.save(
      categoryRepo.create({ name: 'Ropa filtro', slug: 'ropa-filtro', isActive: true }),
    );
    const calzado = await categoryRepo.save(
      categoryRepo.create({ name: 'Calzado filtro', slug: 'calzado-filtro', isActive: true }),
    );
    const makeProduct = (data: Partial<Product>) =>
      productRepo.save(
        productRepo.create({
          categoryId: ropa.id,
          name: 'Producto',
          slug: 'producto',
          price: 10,
          stock: 3,
          isActive: true,
          ...data,
        }),
      );

    const camisetaActiva = await makeProduct({
      name: 'Camiseta activa',
      slug: 'camiseta-filtro-activa',
      isActive: true,
    });
    const camisetaInactiva = await makeProduct({
      name: 'Camiseta inactiva',
      slug: 'camiseta-filtro-inactiva',
      isActive: false,
    });
    const pantalonInactivo = await makeProduct({
      name: 'Pantalón inactivo',
      slug: 'pantalon-filtro-inactivo',
      isActive: false,
    });
    const camisetaCalzado = await makeProduct({
      categoryId: calzado.id,
      name: 'Camiseta de calzado',
      slug: 'camiseta-filtro-calzado',
      isActive: true,
    });

    const admin = await users.create({
      email: uniqueEmail('admin'),
      password,
      name: 'Admin',
      role: 'admin',
      isActive: true,
    });
    const login = await request(ctx.http)
      .post('/api/v1/auth/login')
      .send({ email: admin.email, password })
      .expect(200);
    const adminAuth = { Authorization: `Bearer ${login.body.accessToken}` };
    const sortedIds = (body: { products: Product[] }) =>
      body.products.map((p) => p.id).sort((a, b) => a - b);

    const byCategory = await request(ctx.http)
      .get('/api/v1/shop/products?includeInactive=true&category=ropa-filtro&limit=50')
      .set(adminAuth)
      .expect(200);
    expect(sortedIds(byCategory.body)).toEqual(
      [camisetaActiva.id, camisetaInactiva.id, pantalonInactivo.id].sort((a, b) => a - b),
    );
    expect(byCategory.body.total).toBe(3);

    const bySearch = await request(ctx.http)
      .get('/api/v1/shop/products?includeInactive=true&search=camiseta&limit=50')
      .set(adminAuth)
      .expect(200);
    expect(sortedIds(bySearch.body)).toEqual(
      [camisetaActiva.id, camisetaInactiva.id, camisetaCalzado.id].sort((a, b) => a - b),
    );
    expect(bySearch.body.total).toBe(3);

    const byCategoryAndSearch = await request(ctx.http)
      .get('/api/v1/shop/products?includeInactive=true&category=ropa-filtro&search=camiseta&limit=50')
      .set(adminAuth)
      .expect(200);
    expect(sortedIds(byCategoryAndSearch.body)).toEqual(
      [camisetaActiva.id, camisetaInactiva.id].sort((a, b) => a - b),
    );
    expect(byCategoryAndSearch.body.total).toBe(2);
  });
});
