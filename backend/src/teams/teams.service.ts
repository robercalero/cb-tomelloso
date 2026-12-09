import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Team } from './entities/team.entity';
import { CreateTeamDto } from './dto/create-team.dto';
import { UpdateTeamDto } from './dto/update-team.dto';

@Injectable()
export class TeamsService {
  constructor(
    @InjectRepository(Team)
    private readonly teamRepo: Repository<Team>,
  ) {}

  /** Los endpoints públicos solo deben exponer jugadores activos. */
  private withActivePlayers(team: Team): Team {
    team.players = (team.players || []).filter((player) => player.isActive);
    return team;
  }

  async findAll(): Promise<Team[]> {
    const teams = await this.teamRepo.find({
      where: { isActive: true },
      relations: { players: true },
      order: { name: 'ASC' },
    });
    return teams.map((team) => this.withActivePlayers(team));
  }

  async findOne(id: number): Promise<Team> {
    const team = await this.teamRepo.findOne({
      where: { id },
      relations: { players: true },
    });
    if (!team) throw new NotFoundException(`Equipo con id ${id} no encontrado`);
    return team;
  }

  async findOnePublic(id: number): Promise<Team> {
    const team = await this.findOne(id);
    if (!team.isActive) throw new NotFoundException(`Equipo con id ${id} no encontrado`);
    return this.withActivePlayers(team);
  }

  async create(dto: CreateTeamDto): Promise<Team> {
    const team = this.teamRepo.create(dto);
    return this.teamRepo.save(team);
  }

  async update(id: number, dto: UpdateTeamDto): Promise<Team> {
    await this.findOne(id);
    await this.teamRepo.update(id, dto);
    return this.findOne(id);
  }

  async remove(id: number): Promise<void> {
    await this.findOne(id);
    await this.teamRepo.update(id, { isActive: false });
  }
}
