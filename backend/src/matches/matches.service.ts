import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, MoreThanOrEqual } from 'typeorm';
import { Match } from './entities/match.entity';
import { CreateMatchDto } from './dto/create-match.dto';
import { UpdateMatchDto } from './dto/update-match.dto';

@Injectable()
export class MatchesService {
  constructor(
    @InjectRepository(Match)
    private readonly matchRepo: Repository<Match>,
  ) {}

  async findAll(teamId?: number, status?: string): Promise<Match[]> {
    const where: any = {};
    if (teamId) where.teamId = teamId;
    if (status && status !== 'all') where.status = status;
    return this.matchRepo.find({
       where: { ...where, isActive: true },
      relations: { team: true },
      order: { matchDate: 'DESC' },
    });
  }

  async findUpcoming(limit = 4): Promise<Match[]> {
    // Fecha local (no UTC): con toISOString() a las 00:30 aparecían
    // los partidos de "ayer" como próximos (off-by-one).
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    return this.matchRepo.find({
      where: { status: 'scheduled', matchDate: MoreThanOrEqual(today), isActive: true },
      relations: { team: true },
      order: { matchDate: 'ASC', matchTime: 'ASC' },
      take: limit,
    });
  }

  async findResults(limit = 5): Promise<Match[]> {
    return this.matchRepo.find({
      where: { status: 'finished', isActive: true },
      relations: { team: true },
      order: { matchDate: 'DESC' },
      take: limit,
    });
  }

  async findOne(id: number): Promise<Match> {
    const match = await this.matchRepo.findOne({
      where: { id },
      relations: { team: true },
    });
    if (!match) throw new NotFoundException(`Partido con id ${id} no encontrado`);
    return match;
  }

  async findOnePublic(id: number): Promise<Match> {
    const match = await this.findOne(id);
    if (!match.isActive) throw new NotFoundException(`Partido con id ${id} no encontrado`);
    return match;
  }

  async create(dto: CreateMatchDto): Promise<Match> {
    const match = this.matchRepo.create(dto);
    return this.matchRepo.save(match);
  }

  async update(id: number, dto: UpdateMatchDto): Promise<Match> {
    await this.findOne(id);
    await this.matchRepo.update(id, dto);
    return this.findOne(id);
  }

  async remove(id: number): Promise<void> {
    await this.findOne(id);
    await this.matchRepo.update(id, { isActive: false });
  }
}
