import { Injectable, NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import * as bcrypt from 'bcrypt';
import { createHash } from 'crypto';

/**
 * bcrypt trunca a 72 bytes: los JWT (~200 chars) de un mismo usuario
 * comparten prefijo y cualquier refresh validaría contra cualquier hash.
 * Se hashea el SHA-256 (64 hex chars) en su lugar.
 */
export function sha256Hex(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function hashRefreshToken(token: string): Promise<string> {
  return bcrypt.hash(sha256Hex(token), 10);
}

export function compareRefreshToken(token: string, hash: string): Promise<boolean> {
  return bcrypt.compare(sha256Hex(token), hash);
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
  ) {}

  async findAll(): Promise<User[]> {
    return this.userRepo.find({ order: { name: 'ASC' } });
  }

  async findOne(id: number): Promise<User> {
    const user = await this.userRepo.findOne({ where: { id } });
    if (!user) throw new NotFoundException(`Usuario con id ${id} no encontrado`);
    return user;
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.userRepo.findOne({ where: { email } });
  }

  async create(dto: CreateUserDto): Promise<User> {
    const existing = await this.findByEmail(dto.email);
    if (existing) throw new ConflictException('El email ya está registrado');
    const passwordHash = await bcrypt.hash(dto.password, 12);
    const user = this.userRepo.create({ ...dto, passwordHash });
    try {
      return await this.userRepo.save(user);
    } catch (e: any) {
      if (e?.errno === 1062 || e?.code === 'ER_DUP_ENTRY') {
        throw new ConflictException('El email ya está registrado');
      }
      throw e;
    }
  }

  async update(id: number, dto: UpdateUserDto): Promise<User> {
    await this.findOne(id);
    if (dto.email) {
      const taken = await this.findByEmail(dto.email);
      if (taken && taken.id !== id) throw new ConflictException('El email ya está registrado');
    }
    const updateData: Record<string, any> = { ...dto };
    if (dto.password) {
      updateData['passwordHash'] = await bcrypt.hash(dto.password, 12);
      delete updateData['password'];
    }
    try {
      await this.userRepo.update(id, updateData);
    } catch (e: any) {
      if (e?.errno === 1062 || e?.code === 'ER_DUP_ENTRY') {
        throw new ConflictException('El email ya está registrado');
      }
      throw new BadRequestException('No se pudo actualizar el usuario');
    }
    return this.findOne(id);
  }

  async updateRefreshToken(id: number, refreshToken: string | null): Promise<void> {
    const hashedToken = refreshToken ? await hashRefreshToken(refreshToken) : null;
    await this.userRepo.update(id, { refreshToken: hashedToken });
  }

  async remove(id: number): Promise<void> {
    await this.findOne(id);
    await this.userRepo.update(id, { isActive: false });
  }
}
