import { Controller, Get, Post, Patch, Delete, Body, Param, Query, ParseIntPipe, UseGuards, HttpCode, HttpStatus, Req, ForbiddenException } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { NewsService } from './news.service';
import { CreateNewsDto } from './dto/create-news.dto';
import { UpdateNewsDto } from './dto/update-news.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';

@ApiTags('news')
@Controller('news')
export class NewsController {
  constructor(
    private readonly newsService: NewsService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Obtener noticias publicadas (paginadas)' })
  @ApiQuery({ name: 'category', required: false, type: String })
  @ApiQuery({ name: 'source', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'isPublished', required: false, type: String, description: 'Filtrar por estado: true | false | all (todas)' })
  findAll(
    @Query('category') category?: string,
    @Query('source') source?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('isPublished') isPublished?: string,
    @Req() req?: Request,
  ) {
    // Los borradores (isPublished=false/all) exigen rol admin/editor;
    // la lista pública por defecto solo muestra publicadas.
    if (isPublished && isPublished !== 'true') {
      const token = (req?.headers.authorization || '').replace(/^Bearer\s+/i, '');
      let role: string | undefined;
      try {
        role = this.jwtService.verify(token, {
          secret: this.config.get<string>('JWT_SECRET'),
        })?.role;
      } catch {
        role = undefined;
      }
      if (role !== 'admin' && role !== 'editor') {
        throw new ForbiddenException('Se requiere rol de editor para ver borradores');
      }
    }
    const safePage = Math.max(1, Math.floor(Number(page)) || 1);
    const safeLimit = Math.min(50, Math.max(1, Math.floor(Number(limit)) || 10));
    return this.newsService.findAll(category, safePage, safeLimit, source, isPublished);
  }

  @Get('hero')
  @ApiOperation({ summary: 'Obtener noticias para hero slider' })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  findHeroSlides(@Query('limit') limit?: string) {
    const safeLimit = Math.min(20, Math.max(1, Math.floor(Number(limit)) || 6));
    return this.newsService.findForHeroSlider(safeLimit);
  }

  @Get(':slug')
  @ApiOperation({ summary: 'Obtener noticia por slug' })
  findBySlug(@Param('slug') slug: string) {
    return this.newsService.findBySlug(slug);
  }

  @Post(':slug/view')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Registrar una visita a la noticia' })
  async registerView(@Param('slug') slug: string): Promise<void> {
    await this.newsService.registerView(slug);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'editor')
  @ApiBearerAuth()
  @ApiOperation({ summary: '[Admin/Editor] Crear noticia' })
  create(@Body() dto: CreateNewsDto) {
    return this.newsService.create(dto);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'editor')
  @ApiBearerAuth()
  @ApiOperation({ summary: '[Admin/Editor] Actualizar noticia' })
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateNewsDto) {
    return this.newsService.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @ApiBearerAuth()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: '[Admin] Eliminar noticia' })
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.newsService.remove(id);
  }
}
