import { IsString, IsEmail, IsEnum, IsOptional, IsBoolean, IsDateString, IsNumber, Length } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { MemberType } from '../entities/member.entity';

export class CreateMemberDto {
  @ApiPropertyOptional({ example: 1, description: 'Solo admin (PATCH): la solicitud pública lo ignora' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  userId?: number;

  @ApiProperty({ example: 'María García' })
  @IsString()
  @Length(1, 100)
  name: string;

  @ApiProperty({ example: 'maria@example.com' })
  @IsEmail()
  email: string;

  @ApiPropertyOptional({ example: '+34 600 000 000' })
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiPropertyOptional({ enum: ['adulto', 'juvenil', 'familia', 'honorario', 'infantil', 'protector'] })
  @IsOptional()
  @IsEnum(['adulto', 'juvenil', 'familia', 'honorario', 'infantil', 'protector'])
  memberType?: MemberType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  memberNumber?: string;

  @ApiPropertyOptional({ example: '2025-09-01' })
  @IsOptional()
  @IsDateString()
  joinedAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
