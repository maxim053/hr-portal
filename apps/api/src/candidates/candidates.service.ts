import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Brackets, DataSource, DeepPartial, EntityManager, In } from 'typeorm';
import { Candidate } from './candidate.entity';
import { CreateCandidateDto, ListCandidatesDto, UpdateCandidateDto } from './candidates.dto';
import {
  normalizeCandidateEmail,
  normalizeCandidatePhone,
  normalizeCandidateSkills,
} from './candidate-normalization';
import { Source } from '../dictionaries/entities/source.entity';
import { Tag } from '../dictionaries/entities/tag.entity';
import { UserRole } from '../users/user-role.enum';

const escapeLike = (value: string) => value.replace(/[\\%_]/g, '\\$&');

@Injectable()
export class CandidatesService {
  constructor(private readonly dataSource: DataSource) {}

  private query(manager = this.dataSource.manager) {
    return manager
      .getRepository(Candidate)
      .createQueryBuilder('candidate')
      .leftJoinAndSelect('candidate.source', 'source')
      .leftJoinAndSelect('candidate.tags', 'tag');
  }

  private async find(id: string, manager = this.dataSource.manager): Promise<Candidate> {
    const candidate = await this.query(manager).where('candidate.id = :id', { id }).getOne();
    if (!candidate) throw new NotFoundException('Кандидат не найден.');
    return candidate;
  }

  private serialize(candidate: Candidate, role: UserRole) {
    return {
      id: candidate.id,
      full_name: candidate.full_name,
      email: candidate.email,
      phone: candidate.phone,
      city: candidate.city,
      resume_url: candidate.resume_url,
      resume_text: candidate.resume_text,
      portfolio_url: candidate.portfolio_url,
      experience_summary: candidate.experience_summary,
      skills: candidate.skills,
      ...(role !== UserRole.Manager ? { salary_expectation: candidate.salary_expectation } : {}),
      work_format: candidate.work_format,
      source_id: candidate.source_id,
      source_detail: candidate.source_detail,
      source: candidate.source
        ? { id: candidate.source.id, code: candidate.source.code, name: candidate.source.name }
        : null,
      tags: (candidate.tags ?? [])
        .map((tag) => ({ id: tag.id, name: tag.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      consent_pd: candidate.consent_pd,
      consent_pd_at: candidate.consent_pd_at,
      consent_source: candidate.consent_source,
      pd_retention_until: candidate.pd_retention_until,
      is_anonymized: candidate.is_anonymized,
      anonymized_at: candidate.anonymized_at,
      created_at: candidate.created_at,
      updated_at: candidate.updated_at,
    };
  }

  async list(filter: ListCandidatesDto, role: UserRole) {
    if (
      filter.salary_min !== undefined &&
      filter.salary_max !== undefined &&
      filter.salary_min > filter.salary_max
    ) {
      throw new BadRequestException('salary_min не может быть больше salary_max.');
    }
    const query = this.query();
    if (filter.search) {
      const phoneSearch = /^[+\d\s().-]+$/.test(filter.search)
        ? normalizeCandidatePhone(filter.search)
        : filter.search;
      query.andWhere(
        '(candidate.full_name ILIKE :search OR candidate.email ILIKE :search OR candidate.phone ILIKE :phoneSearch)',
        {
          search: `%${escapeLike(filter.search)}%`,
          phoneSearch: `%${escapeLike(phoneSearch || filter.search)}%`,
        },
      );
    }
    if (filter.source_id)
      query.andWhere('candidate.source_id = :source', { source: filter.source_id });
    if (filter.tag_id)
      query.andWhere(
        'EXISTS (SELECT 1 FROM candidate_tags ct WHERE ct.candidate_id = candidate.id AND ct.tag_id = :tagId)',
        { tagId: filter.tag_id },
      );
    if (filter.city)
      query.andWhere('candidate.city ILIKE :city', { city: escapeLike(filter.city) });
    if (filter.work_format)
      query.andWhere('candidate.work_format = :format', { format: filter.work_format });
    if (filter.salary_min !== undefined)
      query.andWhere('candidate.salary_expectation >= :min', { min: filter.salary_min });
    if (filter.salary_max !== undefined)
      query.andWhere('candidate.salary_expectation <= :max', { max: filter.salary_max });
    query
      .orderBy('candidate.created_at', 'DESC')
      .addOrderBy('candidate.id', 'ASC')
      .skip((filter.page - 1) * filter.limit)
      .take(filter.limit);
    const [items, total] = await query.getManyAndCount();
    return {
      items: items.map((item) => this.serialize(item, role)),
      total,
      page: filter.page,
      limit: filter.limit,
    };
  }

  private async findDuplicates(candidate: Candidate, manager = this.dataSource.manager) {
    if (!candidate.email && !candidate.phone) return [];
    const query = manager
      .getRepository(Candidate)
      .createQueryBuilder('other')
      .select(['other.id', 'other.full_name', 'other.email', 'other.phone'])
      .where('other.id <> :id', { id: candidate.id })
      .andWhere(
        new Brackets((where) => {
          if (candidate.email)
            where.orWhere('lower(other.email) = :email', { email: candidate.email });
          if (candidate.phone) where.orWhere('other.phone = :phone', { phone: candidate.phone });
        }),
      )
      .orderBy('other.created_at', 'DESC')
      .addOrderBy('other.id', 'ASC');
    return (await query.getMany()).map((other) => ({
      id: other.id,
      full_name: other.full_name,
      email: other.email,
      phone: other.phone,
      matched_by:
        candidate.email && other.email && normalizeCandidateEmail(other.email) === candidate.email
          ? ('email' as const)
          : ('phone' as const),
    }));
  }

  async get(id: string, role: UserRole) {
    const candidate = await this.find(id);
    return {
      ...this.serialize(candidate, role),
      possible_duplicates: await this.findDuplicates(candidate),
    };
  }

  async duplicates(id: string) {
    return this.findDuplicates(await this.find(id));
  }

  private async normalize(
    body: CreateCandidateDto | UpdateCandidateDto,
    manager: EntityManager,
  ): Promise<DeepPartial<Candidate>> {
    const { tag_ids, consent_pd_at, ...fields } = body;
    const normalized: DeepPartial<Candidate> = { ...fields };
    if (body.full_name !== undefined) normalized.full_name = body.full_name.trim();
    if (body.email !== undefined)
      normalized.email = body.email === null ? null : normalizeCandidateEmail(body.email);
    if (body.phone !== undefined)
      normalized.phone = body.phone === null ? null : normalizeCandidatePhone(body.phone);
    if (body.skills !== undefined) normalized.skills = normalizeCandidateSkills(body.skills);
    if (consent_pd_at !== undefined)
      normalized.consent_pd_at = consent_pd_at === null ? null : new Date(consent_pd_at);
    if (body.source_id && !(await manager.getRepository(Source).existsBy({ id: body.source_id })))
      throw new BadRequestException('Указанный источник не существует.');
    if (tag_ids !== undefined) {
      const ids = [...new Set(tag_ids.map((id) => id.toLowerCase()))];
      const tags = ids.length ? await manager.getRepository(Tag).findBy({ id: In(ids) }) : [];
      if (tags.length !== ids.length)
        throw new BadRequestException('Один или несколько тегов не существуют.');
      normalized.tags = tags;
    }
    return normalized;
  }

  private async write(body: CreateCandidateDto | UpdateCandidateDto, role: UserRole, id?: string) {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const repository = manager.getRepository(Candidate);
        let candidate: Candidate;
        if (id) {
          candidate = await repository
            .createQueryBuilder('candidate')
            .where('candidate.id = :id', { id })
            .setLock('pessimistic_write')
            .getOneOrFail()
            .catch((error) => {
              if (error.name === 'EntityNotFoundError')
                throw new NotFoundException('Кандидат не найден.');
              throw error;
            });
        } else candidate = repository.create();
        if (candidate.is_anonymized)
          throw new ConflictException('Обезличенного кандидата нельзя изменять.');
        repository.merge(candidate, await this.normalize(body, manager));
        const saved = await repository.save(candidate);
        const complete = await this.find(saved.id, manager);
        return {
          ...this.serialize(complete, role),
          possible_duplicates: await this.findDuplicates(complete, manager),
        };
      });
    } catch (error) {
      const code = (error as { driverError?: { code?: string } }).driverError?.code;
      if (code === '23503')
        throw new BadRequestException('Указанный источник или тег не существует.');
      if (['23514', '23502', '22007', '22008'].includes(code ?? ''))
        throw new BadRequestException('Некорректные данные кандидата.');
      throw error;
    }
  }

  create(body: CreateCandidateDto, role: UserRole) {
    return this.write(body, role);
  }
  update(id: string, body: UpdateCandidateDto, role: UserRole) {
    return this.write(body, role, id);
  }
}
