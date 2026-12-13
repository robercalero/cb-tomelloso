import { Injectable, NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Player } from './entities/player.entity';
import { CreatePlayerDto } from './dto/create-player.dto';
import { UpdatePlayerDto } from './dto/update-player.dto';

@Injectable()
export class PlayersService {
  constructor(
    @InjectRepository(Player)
    private readonly playerRepo: Repository<Player>,
  ) {}

  async findAll(teamId?: number): Promise<Player[]> {
    const where = teamId ? { teamId, isActive: true } : { isActive: true };
    return this.playerRepo.find({
      where,
      relations: { team: true },
      order: { dorsal: 'ASC', name: 'ASC' },
    });
  }

  async findOne(id: number): Promise<Player> {
    const player = await this.playerRepo.findOne({
      where: { id },
      relations: { team: true },
    });
    if (!player) throw new NotFoundException(`Jugador con id ${id} no encontrado`);
    return player;
  }

  async findOnePublic(id: number): Promise<Player> {
    const player = await this.findOne(id);
    if (!player.isActive) throw new NotFoundException(`Jugador con id ${id} no encontrado`);
    return player;
  }

  async create(dto: CreatePlayerDto): Promise<Player> {
    try {
      const player = this.playerRepo.create(dto);
      return await this.playerRepo.save(player);
    } catch (e: any) {
      throw this.mapDbError(e);
    }
  }

  async update(id: number, dto: UpdatePlayerDto): Promise<Player> {
    await this.findOne(id);
    try {
      await this.playerRepo.update(id, dto);
    } catch (e: any) {
      throw this.mapDbError(e);
    }
    return this.findOne(id);
  }

  private mapDbError(e: any): Error {
    if (e?.errno === 1062 || e?.code === 'ER_DUP_ENTRY') {
      return new ConflictException('Dorsal duplicado en este equipo');
    }
    if (e?.errno === 1452 || e?.code === 'ER_NO_REFERENCED_ROW_2') {
      return new BadRequestException('El equipo indicado no existe');
    }
    if (e instanceof NotFoundException || e instanceof ConflictException || e instanceof BadRequestException) return e;
    return new BadRequestException('No se pudo guardar el jugador');
  }

  async remove(id: number): Promise<void> {
    await this.findOne(id);
    await this.playerRepo.update(id, { isActive: false });
  }
}
