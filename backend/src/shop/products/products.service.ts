import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Product } from './entities/product.entity';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';

@Injectable()
export class ProductsService {
  constructor(
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
  ) {}

  async findAll(options?: {
    categorySlug?: string;
    featured?: boolean;
    search?: string;
    page?: number;
    limit?: number;
    includeInactive?: boolean;
  }): Promise<{ products: Product[]; total: number; pages: number }> {
    const { categorySlug, featured, search, includeInactive } = options || {};
    // page/limit saneados: sin tope un ?limit=1000000 cargaría la tabla.
    const page = Math.max(1, Math.floor(Number(options?.page) || 1));
    const limit = Math.min(50, Math.max(1, Math.floor(Number(options?.limit) || 12)));

    const qb = this.productRepo.createQueryBuilder('p')
      .leftJoinAndSelect('p.category', 'cat');
    if (!includeInactive) {
      qb.where('p.isActive = :active', { active: true });
    }

    if (categorySlug) {
      qb.andWhere('cat.slug = :slug', { slug: categorySlug });
    }
    if (featured !== undefined) {
      qb.andWhere('p.isFeatured = :featured', { featured });
    }
    if (search) {
      // LIKE y JSON_CONTAINS con caracteres escapados: usamos ESCAPE '!' para
      // evitar ambigüedades de `\` en literales SQL de MariaDB/MySQL.
      const like = `%${search.replace(/[!%_]/g, m => `!${m}`)}%`;
      const tag = search.toLowerCase().replace(/[\\"]/g, m => `\\${m}`);
      qb.andWhere(
        "(p.name LIKE :s ESCAPE '!' OR p.description LIKE :s ESCAPE '!' OR JSON_CONTAINS(p.tags, :sTag, '$'))",
        { s: like, sTag: `"${tag}"` }
      );
    }

    const total = await qb.getCount();
    const products = await qb
      .orderBy('p.isFeatured', 'DESC')
      .addOrderBy('p.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getMany();

    return { products, total, pages: Math.ceil(total / limit) };
  }

  async findFeatured(limit = 4): Promise<Product[]> {
    return this.productRepo.find({
      where: { isActive: true, isFeatured: true },
      relations: { category: true },
      order: { createdAt: 'DESC' },
      take: limit,
    });
  }

  async findBySlug(slug: string): Promise<Product> {
    const product = await this.productRepo.findOne({
      where: { slug, isActive: true },
      relations: { category: true },
    });
    if (!product) throw new NotFoundException(`Producto "${slug}" no encontrado`);
    return product;
  }

  async findOne(id: number): Promise<Product> {
    const product = await this.productRepo.findOne({
      where: { id },
      relations: { category: true },
    });
    if (!product) throw new NotFoundException(`Producto #${id} no encontrado`);
    return product;
  }

  async create(dto: CreateProductDto): Promise<Product> {
    try {
      const product = this.productRepo.create(dto as any);
      const saved = await this.productRepo.save(product);
      return Array.isArray(saved) ? saved[0] : saved;
    } catch (e: any) {
      if (e?.errno === 1062 || e?.code === 'ER_DUP_ENTRY') {
        throw new ConflictException('Slug de producto duplicado');
      }
      throw e;
    }
  }

  async update(id: number, dto: UpdateProductDto): Promise<Product> {
    const product = await this.findOne(id);
    Object.assign(product, dto);
    try {
      const saved = await this.productRepo.save(product);
      return Array.isArray(saved) ? saved[0] : saved;
    } catch (e: any) {
      if (e?.errno === 1062 || e?.code === 'ER_DUP_ENTRY') {
        throw new ConflictException('Slug de producto duplicado');
      }
      throw e;
    }
  }

  async remove(id: number): Promise<void> {
    const product = await this.findOne(id);
    product.isActive = false;
    await this.productRepo.save(product);
  }
}
