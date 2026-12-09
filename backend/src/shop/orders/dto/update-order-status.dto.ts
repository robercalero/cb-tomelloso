import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import type { OrderStatus } from '../entities/order.entity';

const ORDER_STATUSES: OrderStatus[] = [
  'pending',
  'paid',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
  'refunded',
];

export class UpdateOrderStatusDto {
  @IsIn(ORDER_STATUSES, { message: 'Estado de pedido no válido' })
  status: OrderStatus;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  trackingNumber?: string;
}
