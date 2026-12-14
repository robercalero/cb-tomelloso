import { IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';

// Los límites coinciden con cart_items.size/color (VARCHAR(50)). Sin ellos,
// una etiqueta más larga llegaba a MySQL y devolvía un 500 en vez de un 400.
export class AddToCartDto {
  @IsNumber() @Type(() => Number) productId: number;

  @IsNumber() @Min(1) @Type(() => Number) quantity: number;

  @IsOptional() @IsString() @MaxLength(50) size?: string;

  @IsOptional() @IsString() @MaxLength(50) color?: string;
}
