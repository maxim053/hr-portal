import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, afterAll, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { compiled, startTestDatabase } from './dictionaries-test-db';

const { Test } = compiled('@nestjs/testing') as typeof import('@nestjs/testing');
const { DataSource } = compiled('typeorm') as typeof import('typeorm');
const { JwtService } = compiled('@nestjs/jwt') as typeof import('@nestjs/jwt');
const { AppModule } = compiled('../dist/app.module.js');
const { User } = compiled('../dist/users/user.entity.js');
const { Source } = compiled('../dist/dictionaries/entities/source.entity.js');
const { Tag } = compiled('../dist/dictionaries/entities/tag.entity.js');
const { PasswordService } = compiled('../dist/auth/password.service.js');
const { seedDictionaries } = compiled('../dist/database/seeds/dictionaries.seed.js');
const { seedCandidates } = compiled('../dist/database/seeds/candidates.seed.js') as {
  seedCandidates: (manager: EntityManager) => Promise<void>;
};
let fixture: Awaited<ReturnType<typeof startTestDatabase>>;
let app: INestApplication;
let base: string;
let sourceId: string;
let otherSourceId: string;
let tagIds: string[];
const tokens: Record<string, string> = {};

beforeAll(async () => {
  fixture = await startTestDatabase();
  await fixture.database.transaction((manager) => seedDictionaries(manager));
  sourceId = (await fixture.database.getRepository(Source).findOneByOrFail({ code: 'hh' })).id;
  otherSourceId = (await fixture.database.getRepository(Source).findOneByOrFail({ code: 'avito' }))
    .id;
  tagIds = (
    await fixture.database.getRepository(Tag).save([{ name: 'Test A' }, { name: 'Test B' }])
  ).map((tag: { id: string }) => tag.id);
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(DataSource)
    .useValue(fixture.database)
    .compile();
  app = module.createNestApplication({ logger: false });
  app.setGlobalPrefix('api');
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  const password_hash = await new PasswordService().hash('Test-password-for-candidates');
  for (const role of ['admin', 'hr', 'manager', 'interviewer']) {
    const user = await fixture.database
      .getRepository(User)
      .save({ name: role, email: `${role}@example.test`, role, password_hash });
    tokens[role] = await app.get(JwtService).signAsync({ sub: user.id });
  }
});
beforeEach(async () => {
  await fixture.database.query('TRUNCATE candidates CASCADE');
});
afterAll(async () => {
  await app?.close();
  await fixture?.stop();
});

async function call(path = '', method = 'GET', body?: unknown, role = 'hr') {
  const response = await fetch(`${base}/api/candidates${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(tokens[role] ? { Authorization: `Bearer ${tokens[role]}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}
const create = (body: Record<string, unknown> = {}) =>
  call('', 'POST', { full_name: 'Тестовый кандидат', ...body });

it('create → get → patch → list with normalized fields, tags and consent data', async () => {
  const created = await create({
    full_name: '  Анна Тест  ',
    email: '  ANNA@Example.Test ',
    phone: '+7 (999) 123-45-67',
    city: 'Москва',
    skills: [' JS ', '', '  ', ' SQL '],
    source_id: sourceId,
    tag_ids: [tagIds[0], tagIds[1], tagIds[0].toUpperCase()],
    salary_expectation: 150000,
    work_format: 'remote',
    consent_pd: true,
    consent_pd_at: '2026-02-01T10:00:00Z',
    consent_source: 'Форма',
    pd_retention_until: '2027-02-01',
  });
  expect(created.status).toBe(201);
  expect(created.body).toMatchObject({
    full_name: 'Анна Тест',
    email: 'anna@example.test',
    phone: '+79991234567',
    skills: ['JS', 'SQL'],
    consent_pd: true,
    is_anonymized: false,
    anonymized_at: null,
    pd_retention_until: '2027-02-01',
    possible_duplicates: [],
  });
  expect(created.body.tags).toHaveLength(2);
  const id = created.body.id;
  expect((await call(`/${id}`)).body).toEqual(created.body);
  const updated = await call(`/${id}`, 'PATCH', {
    email: ' UPDATED@Example.Test ',
    tag_ids: [tagIds[1]],
    full_name: 'Изменённый кандидат',
    skills: [' New ', ''],
    consent_pd: false,
  });
  expect(updated.status).toBe(200);
  expect(updated.body.email).toBe('updated@example.test');
  expect(updated.body.tags.map((tag: { id: string }) => tag.id)).toEqual([tagIds[1]]);
  expect(updated.body.salary_expectation).toBe(150000);
  expect(updated.body.source_id).toBe(sourceId);
  expect(updated.body.skills).toEqual(['New']);
  expect((await call()).body).toMatchObject({ total: 1, page: 1, limit: 20 });
  expect(Object.keys((await call()).body).sort()).toEqual(
    ['items', 'total', 'page', 'limit'].sort(),
  );
  const cleared = await call(`/${id}`, 'PATCH', {
    email: null,
    phone: null,
    source_id: null,
    consent_pd_at: null,
    pd_retention_until: null,
    salary_expectation: null,
    skills: [],
    tag_ids: [],
  });
  expect(cleared.status).toBe(200);
  expect(cleared.body).toMatchObject({
    email: null,
    phone: null,
    source_id: null,
    source: null,
    tags: [],
    skills: [],
    consent_pd_at: null,
    salary_expectation: null,
  });
});

it('filters by search/source/tag/city/work format/salary with accurate pagination and all tags', async () => {
  const a = (
    await create({
      full_name: 'Ирина Тест',
      email: 'irina@example.test',
      phone: '+7 900 000 11 22',
      source_id: sourceId,
      tag_ids: tagIds,
      city: 'Москва',
      work_format: 'remote',
      salary_expectation: 180000,
    })
  ).body;
  await create({
    full_name: 'Другой кандидат',
    source_id: otherSourceId,
    city: 'Казань',
    work_format: 'office',
    salary_expectation: 90000,
  });
  for (const filter of [
    'search=ирина',
    'search=IRINA%40EXAMPLE.TEST',
    'search=%2B7%20(900)%20000-11-22',
    `source_id=${sourceId}`,
    `tag_id=${tagIds[0]}`,
    'city=москва',
    'work_format=remote',
    'salary_min=150000&salary_max=200000',
  ]) {
    const list = await call(`?${filter}`);
    expect(list.status).toBe(200);
    expect(list.body.total).toBe(1);
    expect(list.body.items[0].id).toBe(a.id);
    expect(list.body.items[0].tags).toHaveLength(2);
  }
  const paged = await call('?page=2&limit=1');
  expect(paged.body).toMatchObject({ total: 2, page: 2, limit: 1 });
  expect(paged.body.items).toHaveLength(1);
  expect((await call('?search=%25')).body.total).toBe(0);
});

it('returns 400 for invalid name/email/phone/salary/skills/dates/refs and rejects writable anonymization fields', async () => {
  for (const invalid of [
    { full_name: '' },
    { full_name: '  ' },
    { full_name: null },
    { email: 'wrong' },
    { phone: '12-34' },
    { salary_expectation: -1 },
    { salary_expectation: 1.5 },
    { work_format: 'anywhere' },
    { skills: null },
    { skills: [1] },
    { consent_pd: null },
    { pd_retention_until: '2026-02-30' },
    { consent_pd_at: 'invalid' },
    { source_id: randomUUID() },
    { tag_ids: [randomUUID()] },
    { tag_ids: null },
    { resume_url: 'javascript:alert(1)' },
    { is_anonymized: true },
    { anonymized_at: '2026-01-01T00:00:00Z' },
  ]) {
    expect((await create(invalid)).status).toBe(400);
  }
  expect((await call('?limit=101')).status).toBe(400);
  expect((await call('?salary_min=200&salary_max=100')).status).toBe(400);
  expect((await call('/invalid-id')).status).toBe(400);
  expect((await call(`/${randomUUID()}`)).status).toBe(404);
  const candidate = (await create()).body;
  expect((await call(`/${candidate.id}`, 'PATCH', { full_name: null })).status).toBe(400);
  expect((await call(`/${candidate.id}`, 'PATCH', { email: 'bad' })).status).toBe(400);
});

it('finds duplicates by normalized email OR phone, never blocks creation and excludes self', async () => {
  const first = (
    await create({ full_name: 'Первый', email: ' SAME@Example.Test ', phone: '+7 (999) 111-22-33' })
  ).body;
  const email = await create({ full_name: 'Второй', email: 'same@example.test', phone: '12345' });
  expect(email.status).toBe(201);
  expect(email.body.possible_duplicates).toEqual([
    {
      id: first.id,
      full_name: 'Первый',
      email: 'same@example.test',
      phone: '+79991112233',
      matched_by: 'email',
    },
  ]);
  const phone = (await create({ full_name: 'Третий', phone: '+79991112233' })).body;
  expect(phone.possible_duplicates[0].matched_by).toBe('phone');
  const both = (
    await create({ full_name: 'Оба', email: 'same@example.test', phone: '+79991112233' })
  ).body;
  expect(
    both.possible_duplicates.find((duplicate: { id: string }) => duplicate.id === first.id)
      .matched_by,
  ).toBe('email');
  const result = await call(`/${first.id}/duplicates`);
  expect(result.status).toBe(200);
  expect(result.body).toHaveLength(3);
  expect(result.body.some((duplicate: { id: string }) => duplicate.id === first.id)).toBe(false);
  expect(
    result.body.find((duplicate: { id: string }) => duplicate.id === phone.id).matched_by,
  ).toBe('phone');
  const patched = await call(`/${phone.id}`, 'PATCH', { email: 'same@example.test' });
  expect(patched.body.possible_duplicates).toHaveLength(3);
  expect(
    patched.body.possible_duplicates.find((duplicate: { id: string }) => duplicate.id === first.id)
      .matched_by,
  ).toBe('email');
});

it('does not match missing contacts or partial contacts', async () => {
  await create();
  const blank = (await create()).body;
  expect(blank.possible_duplicates).toEqual([]);
  expect((await call(`/${blank.id}/duplicates`)).body).toEqual([]);
  await create({ email: 'a@example.test', phone: '123456' });
  expect(
    (await create({ email: 'ab@example.test', phone: '12345' })).body.possible_duplicates,
  ).toEqual([]);
});

it('manager reads without salary keys, interviewer is forbidden, hr/admin can write; DELETE is absent', async () => {
  const candidate = (await create({ salary_expectation: 190000, email: 'same@example.test' })).body;
  await create({ salary_expectation: 200000, email: 'same@example.test' });
  for (const path of ['', `/${candidate.id}`, `/${candidate.id}/duplicates`]) {
    const response = await call(path, 'GET', undefined, 'manager');
    expect(response.status).toBe(200);
    expect(JSON.stringify(response.body)).not.toContain('salary_expectation');
    expect((await call(path, 'GET', undefined, 'interviewer')).status).toBe(403);
    expect((await call(path, 'GET', undefined, 'hr')).status).toBe(200);
  }
  for (const role of ['manager', 'interviewer']) {
    expect((await call('', 'POST', { full_name: 'Denied' }, role)).status).toBe(403);
    expect((await call(`/${candidate.id}`, 'PATCH', { full_name: 'Denied' }, role)).status).toBe(
      403,
    );
  }
  expect((await call('', 'POST', { full_name: 'Admin' }, 'admin')).status).toBe(201);
  expect((await call('', 'GET', undefined, 'anonymous')).status).toBe(401);
  expect((await call(`/${candidate.id}`, 'DELETE')).status).toBe(404);
});

it('seed is idempotent including null email and preserves edited data', async () => {
  const seed = () => fixture.database.transaction((manager) => seedCandidates(manager));
  await seed();
  const before = await fixture.database.query(
    'SELECT id, email, full_name FROM candidates ORDER BY full_name',
  );
  expect(before).toHaveLength(5);
  expect(before.filter((row: { email: string | null }) => row.email === null)).toHaveLength(1);
  await fixture.database.query(
    "UPDATE candidates SET city='Изменён', salary_expectation=42, consent_pd=false WHERE id=$1",
    [before[0].id],
  );
  const expected = await fixture.database.query('SELECT * FROM candidates ORDER BY id');
  const tags = await fixture.database.query(
    'SELECT * FROM candidate_tags ORDER BY candidate_id,tag_id',
  );
  await seed();
  expect(await fixture.database.query('SELECT * FROM candidates ORDER BY id')).toEqual(expected);
  expect(
    await fixture.database.query('SELECT * FROM candidate_tags ORDER BY candidate_id,tag_id'),
  ).toEqual(tags);
});
