import { Controller, Get, Post, Patch, Delete, Param, Body, Query, ParseIntPipe, UseGuards, Res } from '@nestjs/common';
import { ApiTags, ApiQuery, ApiBearerAuth } from '@nestjs/swagger';
import type { Response } from 'express';
import { ProductsService } from './products.service';
import { Product } from './entities/product.entity';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../auth/guards/optional-jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';

@ApiTags('shop / products')
@Controller('shop/products')
export class ProductsController {
  constructor(private readonly service: ProductsService) {}

  @Get()
  @UseGuards(OptionalJwtAuthGuard)
  @ApiQuery({ name: 'category', required: false })
  @ApiQuery({ name: 'featured', required: false })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'includeInactive', required: false })
  findAll(
    @Res({ passthrough: true }) res: Response,
    @Query('category') categorySlug?: string,
    @Query('featured') featured?: string,
    @Query('search') search?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('includeInactive') includeInactive?: string,
    @CurrentUser() user?: { role?: string },
  ): Promise<{ products: Product[]; total: number; pages: number }> {
    const canIncludeInactive =
      includeInactive === 'true' && (user?.role === 'admin' || user?.role === 'editor');
    res.setHeader('Vary', 'Authorization');
    if (canIncludeInactive) {
      res.setHeader('Cache-Control', 'private, no-store');
    }
    return this.service.findAll({
      categorySlug,
      featured: featured === 'true' ? true : featured === 'false' ? false : undefined,
      search,
      page: page || 1,
      limit: limit || 12,
      includeInactive: canIncludeInactive,
    });
  }

  @Get('featured')
  findFeatured(): Promise<Product[]> {
    return this.service.findFeatured(4);
  }

  @Get(':slug')
  findBySlug(@Param('slug') slug: string): Promise<Product> {
    return this.service.findBySlug(slug);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'editor')
  @ApiBearerAuth()
  create(@Body() dto: CreateProductDto): Promise<Product> {
    return this.service.create(dto);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'editor')
  @ApiBearerAuth()
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateProductDto): Promise<Product> {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @ApiBearerAuth()
  remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
    return this.service.remove(id);
  }
}
