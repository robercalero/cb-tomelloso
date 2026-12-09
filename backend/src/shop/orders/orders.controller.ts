import { Controller, Get, Post, Patch, Param, Body, Query, ParseIntPipe, UseGuards, NotFoundException } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { OrdersService } from './orders.service';
import { Order } from './entities/order.entity';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';

@ApiTags('shop / orders')
@Controller('shop/orders')
export class OrdersController {
  constructor(private readonly service: OrdersService) {}

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  create(@Body() dto: CreateOrderDto): Promise<Order> {
    return this.service.create(dto);
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'editor')
  @ApiBearerAuth()
  findAll(@Query('cursor') cursor?: string, @Query('limit') limit?: number): Promise<{ orders: Order[]; nextCursor: string | null }> {
    return this.service.findAll(cursor, limit || 20);
  }

  @Get('by-stripe-session/:stripeSessionId')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async findByStripeSession(
    @Param('stripeSessionId') stripeSessionId: string,
    @Query('email') email?: string,
  ) {
    const order = await this.service.findByStripeSessionId(stripeSessionId);
    // Igual que por número de pedido: el email del comprador es la prueba de
    // acceso. Sin él, el ID de sesión de Stripe (que aparece en URLs/historial)
    // bastaría para leer nombre, email y dirección de envío de un tercero.
    if (!order || !email || order.shippingEmail.toLowerCase() !== email.toLowerCase()) {
      throw new NotFoundException('Pedido no encontrado');
    }
    const { shippingPhone, notes, userId, stripeSessionId: _sid, stripePaymentIntent: _spi, ...publicOrder } = order;
    return publicOrder;
  }

  @Get('admin/:orderNumber')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'editor')
  @ApiBearerAuth()
  async findForAdmin(@Param('orderNumber') orderNumber: string): Promise<Order> {
    return this.service.findByOrderNumber(orderNumber);
  }

  @Get(':orderNumber')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async findByOrderNumber(
    @Param('orderNumber') orderNumber: string,
    @Query('email') email?: string,
  ) {
    const order = await this.service.findByOrderNumber(orderNumber);
    if (!order) return null;
    // El número es secuencial y enumerable: se exige el email del comprador.
    // Mismo error que "no existe" para no revelar qué números son válidos.
    if (!email || order.shippingEmail.toLowerCase() !== email.toLowerCase()) {
      throw new NotFoundException(`Pedido ${orderNumber} no encontrado`);
    }
    const { shippingPhone, notes, userId, stripeSessionId: _sid, stripePaymentIntent: _spi, ...publicOrder } = order;
    return publicOrder;
  }

  @Patch(':id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'editor')
  @ApiBearerAuth()
  updateStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateOrderStatusDto,
  ): Promise<Order> {
    return this.service.updateStatus(id, dto.status, dto.trackingNumber);
  }
}
