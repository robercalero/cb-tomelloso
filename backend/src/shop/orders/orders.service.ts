import { Injectable, NotFoundException, BadRequestException, Logger } from '@nestjs/common';
import { InjectRepository, InjectDataSource } from '@nestjs/typeorm';
import { Repository, DataSource, LessThan } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { Order, OrderStatus } from './entities/order.entity';
import { OrderItem } from './entities/order-item.entity';
import { Product } from '../products/entities/product.entity';
import { CartItem } from '../cart/entities/cart-item.entity';
import { CreateOrderDto } from './dto/create-order.dto';
import { MailService } from '../../mail/mail.service';

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly mailService: MailService,
    private readonly config: ConfigService,
  ) {}

  async create(dto: CreateOrderDto): Promise<Order> {
    // El número se genera por conteo: ante checkout concurrente dos
    // transacciones pueden colisionar en el UNIQUE → se reintenta.
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.createOnce(dto);
      } catch (e: any) {
        const isDup = e?.errno === 1062 || e?.code === 'ER_DUP_ENTRY';
        if (!isDup || attempt >= 3) throw e;
        this.logger.warn(`Colisión de número de pedido, reintento ${attempt}/3`);
      }
    }
  }

  private async createOnce(dto: CreateOrderDto): Promise<Order> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      const productIds = dto.items.map(i => i.productId);
      const products: Product[] = [];
      for (const id of productIds) {
        // `pessimistic_read` genera `FOR SHARE` (solo MySQL 8); MariaDB no lo
        // acepta y rompía la creación de pedidos. `FOR UPDATE` funciona en
        // ambos motores.
        const p = await queryRunner.manager
          .createQueryBuilder(Product, 'product')
          .setLock('pessimistic_write')
          .where('product.id = :id', { id })
          .getOne();
        if (!p) throw new NotFoundException(`Producto #${id} no encontrado`);
        products.push(p);
      }
      const productMap = new Map<number, Product>(products.map(p => [p.id, p]));

      const orderItems: Partial<OrderItem>[] = [];
      let totalAmount = 0;

      for (const item of dto.items) {
        const product = productMap.get(item.productId)!;
        if (!product.isActive) throw new BadRequestException(`"${product.name}" no está disponible`);
        if (product.stock < item.quantity) {
          throw new BadRequestException(`Stock insuficiente para "${product.name}"`);
        }

        const unitPrice = Number(product.price);
        const subtotal = Math.round(unitPrice * item.quantity * 100) / 100;
        totalAmount = Math.round((totalAmount + subtotal) * 100) / 100;

        if (item.size && product.sizes?.length && !product.sizes.includes(item.size)) {
          throw new BadRequestException(`Talla "${item.size}" no válida para "${product.name}"`);
        }
        if (item.color && product.colors?.length && !product.colors.some(c => c.name === item.color)) {
          throw new BadRequestException(`Color "${item.color}" no válido para "${product.name}"`);
        }

        orderItems.push({
          productId: product.id,
          productName: product.name,
          productSku: product.sku,
          size: item.size || null,
          color: item.color || null,
          quantity: item.quantity,
          unitPrice,
          subtotal,
          imageUrl: (product.images as string[])?.[0] || null,
        });
      }

      const orderNumber = await this.generateOrderNumber(queryRunner);

      const order = queryRunner.manager.create(Order, {
        orderNumber,
        sessionId: dto.sessionId || null,
        totalAmount,
        shippingName: dto.shippingName,
        shippingEmail: dto.shippingEmail,
        shippingPhone: dto.shippingPhone || null,
        shippingAddress: dto.shippingAddress,
        shippingCity: dto.shippingCity,
        shippingPostalCode: dto.shippingPostalCode,
        shippingCountry: dto.shippingCountry || 'España',
        notes: dto.notes || null,
        status: 'pending',
      });

      const saved = await queryRunner.manager.save(order);

      for (const item of orderItems) {
        await queryRunner.manager.save(OrderItem, { ...item, orderId: saved.id });
      }
      saved.items = orderItems as OrderItem[];

      await queryRunner.commitTransaction();
      return saved;
    } catch (e) {
      await queryRunner.rollbackTransaction();
      throw e;
    } finally {
      await queryRunner.release();
    }
  }

  async confirmPayment(orderId: number, stripeSessionId?: string, stripePaymentIntent?: string, expectedAmountCents?: number): Promise<void> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    let confirmedOrder: Order | null = null;

    try {
      // Bloquear la fila del pedido DENTRO de la transacción. Sin este lock,
      // dos entregas simultáneas del mismo webhook (Stripe reintenta) podían
      // leer ambas el estado `pending` y descontar el stock dos veces.
      const order = await queryRunner.manager
        .createQueryBuilder(Order, 'order')
        .setLock('pessimistic_write')
        .leftJoinAndSelect('order.items', 'item')
        .where('order.id = :id', { id: orderId })
        .getOne();

      if (!order) throw new NotFoundException(`Pedido #${orderId} no encontrado`);

      // Idempotencia: si ya se procesó, no se vuelve a descontar stock.
      if (order.status !== 'pending') {
        await queryRunner.rollbackTransaction();
        return;
      }

      if (expectedAmountCents != null && Math.abs(Math.round(Number(order.totalAmount) * 100) - expectedAmountCents) > 1) {
        // Dinero capturado con importe distinto: no confirmar en silencio.
        // Se cancela para revisión manual (no hay reembolso automático).
        this.logger.error(`Pedido #${order.orderNumber}: importe Stripe (${expectedAmountCents}) != pedido (${order.totalAmount}) — cancelado para revisión`);
        order.status = 'cancelled';
        await queryRunner.manager.save(order);
        await queryRunner.commitTransaction();
        return;
      }

      // Primera pasada: bloquear y validar TODO el stock antes de descontar
      // nada. Si se descontara en la misma pasada, un artículo posterior sin
      // stock cancelaría el pedido dejando descontados los anteriores (la
      // transacción se commitea para persistir el estado cancelled).
      const validatedItems: { product: Product; quantity: number }[] = [];
      for (const item of order.items) {
        const product = await queryRunner.manager
          .createQueryBuilder(Product, 'product')
          .setLock('pessimistic_write')
          .where('product.id = :id', { id: item.productId })
          .getOne();

        if (!product) continue;
        if (product.stock < item.quantity) {
          order.status = 'cancelled';
          await queryRunner.manager.save(order);
          await queryRunner.commitTransaction();
          // OJO: return (no throw): la tx ya está commiteada; lanzar aquí
          // provocaría un rollback sobre una transacción cerrada que
          // enmascararía el error original.
          this.logger.warn(`Pedido #${order.orderNumber} cancelado — stock insuficiente para "${item.productName}"`);
          return;
        }
        validatedItems.push({ product, quantity: item.quantity });
      }

      // Segunda pasada: descontar stock de todos los artículos validados.
      for (const { product, quantity } of validatedItems) {
        product.stock -= quantity;
        await queryRunner.manager.save(product);
      }

      order.status = 'paid';
      order.paidAt = new Date();
      if (stripeSessionId) order.stripeSessionId = stripeSessionId;
      if (stripePaymentIntent) order.stripePaymentIntent = stripePaymentIntent;
      await queryRunner.manager.save(order);

      if (order.sessionId) {
        await queryRunner.manager.delete(CartItem, { sessionId: order.sessionId });
      }

      await queryRunner.commitTransaction();
      confirmedOrder = order;
      this.logger.log(`Pedido #${order.id} (${order.orderNumber}) confirmado — stock deducido, estado: paid`);
    } catch (e) {
      if (queryRunner.isTransactionActive) {
        await queryRunner.rollbackTransaction();
      }
      this.logger.error(`Error confirmando pago del pedido #${orderId}: ${(e as Error).message}`);
      throw e;
    } finally {
      await queryRunner.release();
    }

    // Mails en segundo plano: sin SMTP local tardarían ~15-30s en reintentos.
    // Solo se envían si la transacción confirmó el pedido.
    if (confirmedOrder) {
      const emailData = this.toEmailData(confirmedOrder);
      this.mailService.sendOrderConfirmation(emailData).catch(() => {});
      const adminEmail = this.config.get<string>('ADMIN_EMAIL', 'admin@cbtomelloso.es');
      this.mailService.notifyAdminNewOrder(emailData, adminEmail).catch(() => {});
    }
  }

  async findByOrderNumber(orderNumber: string): Promise<Order> {
    const order = await this.orderRepo.findOne({ where: { orderNumber }, relations: { items: true } });
    if (!order) throw new NotFoundException(`Pedido ${orderNumber} no encontrado`);
    return order;
  }

  async findBySessionId(sessionId: string): Promise<Order | null> {
    return this.orderRepo.findOne({ where: { sessionId }, relations: { items: true } });
  }

  async findByStripeSessionId(stripeSessionId: string): Promise<Order | null> {
    return this.orderRepo.findOne({ where: { stripeSessionId }, relations: { items: true } });
  }

  async findAll(cursor?: string, limit = 20): Promise<{ orders: Order[]; nextCursor: string | null }> {
    const safeLimit = Math.min(100, Math.max(1, Math.floor(Number(limit)) || 20));
    const where: any = {};
    if (cursor) {
      const date = new Date(cursor);
      if (isNaN(date.getTime())) throw new BadRequestException('Cursor no válido');
      where.createdAt = LessThan(date);
    }
    const orders = await this.orderRepo.find({
      where,
      relations: { items: true },
      order: { createdAt: 'DESC' },
      take: safeLimit + 1,
    });
    const hasMore = orders.length > safeLimit;
    if (hasMore) orders.pop();
    const nextCursor = hasMore ? orders[orders.length - 1].createdAt.toISOString() : null;
    return { orders, nextCursor };
  }

  private readonly validTransitions: Record<OrderStatus, OrderStatus[]> = {
    pending: ['paid', 'cancelled'],
    paid: ['processing', 'refunded'],
    processing: ['shipped', 'cancelled'],
    shipped: ['delivered'],
    delivered: [],
    cancelled: [],
    refunded: [],
  };

  async updateStatus(id: number, status: OrderStatus, trackingNumber?: string): Promise<Order> {
    const order = await this.orderRepo.findOne({ where: { id }, relations: { items: true } });
    if (!order) throw new NotFoundException(`Pedido #${id} no encontrado`);
    const prevStatus = order.status;
    if (status === prevStatus) {
      if (trackingNumber && trackingNumber !== order.trackingNumber) {
        order.trackingNumber = trackingNumber;
        return this.orderRepo.save(order);
      }
      return order;
    }
    // Marcar como pagado desde el panel debe seguir el mismo camino que el
    // webhook: validar y descontar stock dentro de una transacción. Si no,
    // un pedido podía quedar `paid` sin actualizar el inventario.
    if (status === 'paid' && prevStatus === 'pending') {
      await this.confirmPayment(id);
      const updated = await this.orderRepo.findOne({ where: { id }, relations: { items: true } });
      if (!updated) throw new NotFoundException(`Pedido #${id} no encontrado`);
      if (updated.status === 'paid' && trackingNumber) {
        updated.trackingNumber = trackingNumber;
        return this.orderRepo.save(updated);
      }
      return updated;
    }
    const allowed = this.validTransitions[prevStatus];
    if (!allowed.includes(status)) {
      throw new BadRequestException(
        `No se puede cambiar de "${prevStatus}" a "${status}". Transiciones válidas: ${allowed.join(', ') || 'ninguna'}`
      );
    }

    let saved: Order;
    const shouldRestoreStock =
      (prevStatus === 'paid' || prevStatus === 'processing') &&
      (status === 'cancelled' || status === 'refunded');

    if (shouldRestoreStock) {
      saved = await this.cancelOrRefundPaidOrder(id, status, trackingNumber);
    } else {
      order.status = status;
      if (trackingNumber) order.trackingNumber = trackingNumber;
      if (status === 'paid') order.paidAt = new Date();
      if (status === 'shipped') order.shippedAt = new Date();
      saved = await this.orderRepo.save(order);
    }

    if (status === 'paid' && prevStatus !== 'paid') {
      const emailData = this.toEmailData(saved);
      this.mailService.sendOrderConfirmation(emailData).catch(() => {});
      const adminEmail = this.config.get<string>('ADMIN_EMAIL', 'admin@cbtomelloso.es');
      this.mailService.notifyAdminNewOrder(emailData, adminEmail).catch(() => {});
    }
    if (status === 'shipped' && prevStatus !== 'shipped') {
      const emailData = this.toEmailData(saved);
      this.mailService.sendOrderShipped(emailData, saved.trackingNumber ?? undefined).catch(() => {});
    }

    return saved;
  }

  /** Restaura stock de forma atómica al cancelar o reembolsar un pedido ya pagado. */
  private async cancelOrRefundPaidOrder(
    orderId: number,
    status: OrderStatus,
    trackingNumber?: string,
  ): Promise<Order> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      const locked = await queryRunner.manager
        .createQueryBuilder(Order, 'order')
        .setLock('pessimistic_write')
        .leftJoinAndSelect('order.items', 'item')
        .where('order.id = :id', { id: orderId })
        .getOne();

      if (!locked) throw new NotFoundException(`Pedido #${orderId} no encontrado`);
      const allowed = this.validTransitions[locked.status];
      if (!allowed.includes(status)) {
        throw new BadRequestException(
          `No se puede cambiar de "${locked.status}" a "${status}". Transiciones válidas: ${allowed.join(', ') || 'ninguna'}`,
        );
      }

      for (const item of locked.items || []) {
        const product = await queryRunner.manager
          .createQueryBuilder(Product, 'product')
          .setLock('pessimistic_write')
          .where('product.id = :id', { id: item.productId })
          .getOne();
        if (product) {
          product.stock += item.quantity;
          await queryRunner.manager.save(product);
        }
      }

      locked.status = status;
      if (trackingNumber) locked.trackingNumber = trackingNumber;
      const saved = await queryRunner.manager.save(locked);
      await queryRunner.commitTransaction();
      return saved;
    } catch (e) {
      if (queryRunner.isTransactionActive) {
        await queryRunner.rollbackTransaction();
      }
      throw e;
    } finally {
      await queryRunner.release();
    }
  }

  async updateStripeInfo(id: number, data: { stripeSessionId?: string; stripePaymentIntent?: string; status?: OrderStatus }): Promise<Order> {
    const order = await this.orderRepo.findOne({ where: { id }, relations: { items: true } });
    if (!order) throw new NotFoundException(`Pedido #${id} no encontrado`);
    if (data.stripeSessionId) order.stripeSessionId = data.stripeSessionId;
    if (data.stripePaymentIntent) order.stripePaymentIntent = data.stripePaymentIntent;
    if (data.status && data.status !== order.status) {
      // Los cambios de estado pasan por la máquina de updateStatus
      // (valida transiciones y dispara los mails correspondientes).
      await this.orderRepo.save(order);
      return this.updateStatus(id, data.status);
    }
    return this.orderRepo.save(order);
  }

  private toEmailData(order: Order) {
    return {
      orderNumber: order.orderNumber,
      shippingName: order.shippingName,
      shippingEmail: order.shippingEmail,
      shippingAddress: order.shippingAddress,
      shippingCity: order.shippingCity,
      totalAmount: order.totalAmount.toString(),
      items: (order.items || []).map(i => ({
        productName: i.productName,
        size: i.size,
        quantity: i.quantity,
        subtotal: i.subtotal,
      })),
    };
  }

  private async generateOrderNumber(existingRunner?: import('typeorm').QueryRunner): Promise<string> {
    const year = new Date().getFullYear();
    const startOfYear = new Date(year, 0, 1);
    const startOfNextYear = new Date(year + 1, 0, 1);

    const runQuery = async (runner: import('typeorm').QueryRunner) => {
      return runner.manager
        .createQueryBuilder(Order, 'order')
        .setLock('pessimistic_write')
        .where('order.createdAt >= :start', { start: startOfYear })
        .andWhere('order.createdAt < :end', { end: startOfNextYear })
        .getCount();
    };

    if (existingRunner) {
      const count = await runQuery(existingRunner);
      return `CBT-${year}-${String(count + 1).padStart(4, '0')}`;
    }
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      const count = await runQuery(queryRunner);
      await queryRunner.commitTransaction();
      return `CBT-${year}-${String(count + 1).padStart(4, '0')}`;
    } catch (e) {
      await queryRunner.rollbackTransaction();
      throw e;
    } finally {
      await queryRunner.release();
    }
  }
}
