import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { EntityManager } from 'typeorm';
import { CreateCandidateDto } from '../candidates/candidates.dto';
import { Candidate } from '../candidates/candidate.entity';
export function candidateDto(value: object) {
  const dto = plainToInstance(CreateCandidateDto, value);
  const errors = validateSync(dto, { whitelist: true, forbidNonWhitelisted: true });
  if (errors.length)
    throw new BadRequestException(
      errors
        .map((e) => e.property + ': ' + Object.values(e.constraints ?? {}).join(', '))
        .join('; '),
    );
  return dto;
}
export async function intakeCandidate(m: EntityManager, dto: CreateCandidateDto) {
  await m.query("SELECT pg_advisory_xact_lock(hashtext('intake-candidates'))");
  const repo = m.getRepository(Candidate);
  const existing = await repo
    .createQueryBuilder('c')
    .where(
      '(c.email IS NOT NULL AND lower(c.email)=:email) OR (c.phone IS NOT NULL AND c.phone=:phone)',
      { email: dto.email ?? null, phone: dto.phone ?? null },
    )
    .orderBy('c.created_at', 'ASC')
    .addOrderBy('c.id', 'ASC')
    .getOne();
  if (existing) return { candidate: existing, created: false };
  const { tag_ids, consent_pd_at, ...fields } = dto;
  void tag_ids;
  const candidate = await repo.save(
    repo.create({
      ...fields,
      ...(consent_pd_at ? { consent_pd_at: new Date(consent_pd_at) } : {}),
    }),
  );
  return { candidate, created: true };
}
