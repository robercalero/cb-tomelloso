import { Controller, Post, Get, Body, Req, Headers, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { ApiTags } from '@nestjs/swagger';
import { PaymentsService } from './payments.service';
import { OrdersService } from '../orders/orders.service';
import { CartService } from '../cart/cart.service';
import { CheckoutDto } from './dto/checkout.dto';

@ApiTags('shop / payments')
@Controller('shop/payments')
export class PaymentsController {
  constructor(
    private readonly paymentsService: PaymentsService,
    private readonly ordersService: OrdersService,
    private readonly cartService: CartService,
    private readonly config: ConfigService,
  ) {}

  @Post('checkout')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  async createCheckout(@Body() dto: CheckoutDto) {
    const cart = await this.cartService.getCart(dto.sessionId);
    if (cart.length === 0) {
      throw new BadRequestException('El carrito está vacío');
    }

    const orderItems = cart.map(item => ({
      productId: item.product.id,
      quantity: item.quantity,
      size: item.size || undefined,
      color: item.color || undefined,
    }));

    const order = await this.ordersService.create({
      ...dto,
      items: orderItems,
      sessionId: dto.sessionId,
    } as any);

    const stripeItems = cart.map(item => ({
      name: item.product.name,
      price: Number(item.product.price),
      quantity: item.quantity,
      image: (item.product.images as string[])?.[0] || undefined,
    }));

    const baseUrl = this.config.get<string>('FRONTEND_URL', 'http://localhost:4200');

    try {
      const result = await this.paymentsService.createCheckoutSession({
        items: stripeItems,
        sessionId: dto.sessionId,
        orderId: order.id,
        successUrl: `${baseUrl}/tienda/pedido/${order.orderNumber}?email=${encodeURIComponent(dto.shippingEmail)}`,
        cancelUrl: `${baseUrl}/tienda/checkout`,
      });

      return result;
    } catch (e) {
      // Evita pedidos huérfanos: si Stripe falla, cancela el pedido recién creado
      await this.ordersService.updateStatus(order.id, 'cancelled').catch(() => {});
      throw e;
    }
  }

  @Post('webhook')
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  async handleWebhook(
    @Req() req: { rawBody?: Buffer },
    @Headers('stripe-signature') signature: string,
  ) {
    const payload = req.rawBody;
    if (!payload || !signature) {
      throw new BadRequestException('Missing webhook payload or signature');
    }

    let event;
    try {
      event = this.paymentsService.constructEvent(payload, signature);
    } catch {
      throw new BadRequestException('Invalid webhook signature');
    }

    if (event.type === 'checkout.session.completed') {
      const session = event.data.object as Record<string, unknown>;
      const metadata = (session.metadata as Record<string, string> | undefined) || {};
      const orderId = metadata.orderId;
      if (orderId) {
        const existing = await this.ordersService.findByStripeSessionId(session.id as string);
        if (existing && existing.status !== 'pending') {
          return { received: true, duplicate: true };
        }
        await this.ordersService.confirmPayment(
          Number(orderId),
          session.id as string,
          session.payment_intent as string,
          typeof session.amount_total === 'number' ? session.amount_total : undefined,
        );
      }
    }

    return { received: true };
  }

  @Get('status')
  status() {
    return {
      configured: !!process.env.STRIPE_SECRET_KEY
        && process.env.STRIPE_SECRET_KEY !== 'sk_test_placeholder',
    };
  }
}
