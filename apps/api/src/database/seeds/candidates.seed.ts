import { EntityManager } from 'typeorm';
import { Candidate, WorkFormat } from '../../candidates/candidate.entity';
import {
  normalizeCandidateEmail,
  normalizeCandidatePhone,
  normalizeCandidateSkills,
} from '../../candidates/candidate-normalization';
import { Source } from '../../dictionaries/entities/source.entity';
import { Tag } from '../../dictionaries/entities/tag.entity';

// Fictional records for local development; not real applicant data.
export const candidateSeeds = [
  {
    full_name: 'Анна Демо',
    email: 'demo.anna@example.test',
    phone: '+7 (000) 000-00-01',
    city: 'Москва',
    work_format: WorkFormat.Remote,
    source: 'hh',
    tags: ['JavaScript'],
    salary: 180000,
    consent: true,
  },
  {
    full_name: 'Борис Демо',
    email: 'demo.boris@example.test',
    phone: '+7 (000) 000-00-02',
    city: 'Санкт-Петербург',
    work_format: WorkFormat.Office,
    source: 'avito',
    tags: ['Python'],
    salary: 150000,
    consent: true,
  },
  {
    full_name: 'Вера Демо',
    email: 'demo.vera@example.test',
    phone: '+7 (000) 000-00-03',
    city: 'Казань',
    work_format: WorkFormat.Hybrid,
    source: 'habr',
    tags: ['JavaScript', 'Python'],
    salary: 170000,
    consent: true,
  },
  {
    full_name: 'Глеб Демо',
    email: null,
    phone: '+7 (000) 000-00-04',
    city: 'Новосибирск',
    work_format: WorkFormat.Remote,
    source: 'telegram',
    tags: ['Управление'],
    salary: 200000,
    consent: true,
  },
  {
    full_name: 'Дарья Демо',
    email: 'demo.daria@example.test',
    phone: '+7 (000) 000-00-05',
    city: 'Екатеринбург',
    work_format: WorkFormat.Hybrid,
    source: 'referral',
    tags: ['Python', 'Управление'],
    salary: null,
    consent: false,
  },
  {
    full_name: 'Елена Демо',
    email: 'demo.elena@example.test',
    phone: '+7 (000) 000-00-06',
    city: 'Москва',
    work_format: WorkFormat.Office,
    source: 'hh',
    tags: ['Управление'],
    salary: 120000,
    consent: true,
  },
  {
    full_name: 'Фёдор Демо',
    email: 'demo.fedor@example.test',
    phone: '+7 (000) 000-00-07',
    city: 'Тула',
    work_format: WorkFormat.Office,
    source: 'avito',
    tags: ['Управление'],
    salary: 90000,
    consent: true,
  },
];

export async function seedCandidates(manager: EntityManager): Promise<void> {
  await manager.query('SELECT pg_advisory_xact_lock(1798130, 1)');
  const repository = manager.getRepository(Candidate);
  for (const demo of candidateSeeds) {
    const email = demo.email === null ? null : normalizeCandidateEmail(demo.email);
    const full_name = demo.full_name.trim();
    const existing = await repository
      .createQueryBuilder('candidate')
      .where('lower(candidate.email) IS NOT DISTINCT FROM :email AND candidate.full_name = :name', {
        email,
        name: full_name,
      })
      .getOne();
    if (existing) continue;
    const tags: Tag[] = [];
    for (const name of demo.tags) {
      await manager
        .getRepository(Tag)
        .createQueryBuilder()
        .insert()
        .values({ name })
        .orIgnore()
        .execute();
      tags.push(await manager.getRepository(Tag).findOneByOrFail({ name }));
    }
    const source = await manager.getRepository(Source).findOneByOrFail({ code: demo.source });
    await repository.save(
      repository.create({
        full_name,
        email,
        phone: normalizeCandidatePhone(demo.phone),
        city: demo.city,
        work_format: demo.work_format,
        source_id: source.id,
        source_detail: 'Демонстрационные данные',
        skills: normalizeCandidateSkills(demo.tags),
        tags,
        salary_expectation: demo.salary,
        experience_summary: 'Вымышленный кандидат для проверки интерфейса.',
        consent_pd: demo.consent,
        consent_pd_at: demo.consent ? new Date('2026-01-01T10:00:00Z') : null,
        consent_source: demo.consent ? 'Демонстрационный пример согласия' : null,
        pd_retention_until: '2027-12-31',
      }),
    );
  }
}
