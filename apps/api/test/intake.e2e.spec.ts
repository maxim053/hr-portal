import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, afterAll, expect, it, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { compiled, startTestDatabase } from './dictionaries-test-db';
const { Test } = compiled('@nestjs/testing') as typeof import('@nestjs/testing');
const { DataSource } = compiled('typeorm') as typeof import('typeorm');
const { JwtService } = compiled('@nestjs/jwt') as typeof import('@nestjs/jwt');
const { AppModule } = compiled('../dist/app.module.js');
const { User } = compiled('../dist/users/user.entity.js');
const { seedDictionaries } = compiled('../dist/database/seeds/dictionaries.seed.js');
const { seedCandidates } = compiled('../dist/database/seeds/candidates.seed.js');
const { seedVacancies, demoVacancyIds } = compiled('../dist/database/seeds/vacancies.seed.js');
const { seedApplications } = compiled('../dist/database/seeds/applications.seed.js');
const { HhAdapter } = compiled('../dist/integrations/hh-adapter.js');
const { IntegrationsService } = compiled('../dist/integrations/integrations.service.js');
const { env } = compiled('../dist/config/env.js');
let fixture: Awaited<ReturnType<typeof startTestDatabase>>;
let app: INestApplication;
let base: string;
let candidate: string;
const tokens: Record<string, string> = {};
const pdf = readFileSync(new URL('./fixtures/resume-complete.pdf', import.meta.url));
const docx = readFileSync(new URL('./fixtures/resume-partial.docx', import.meta.url));
beforeAll(async () => {
  Object.assign(env.hh, { clientId: '', clientSecret: '', accessToken: '' });
  fixture = await startTestDatabase();
  for (const role of ['admin', 'hr', 'manager', 'interviewer'])
    await fixture.database.getRepository(User).save({
      name: role,
      email: `${role}@example.test`,
      role,
      password_hash: 'not-used-in-token-tests',
    });
  await fixture.database.transaction(async (m) => {
    await seedDictionaries(m);
    await seedCandidates(m);
    await seedVacancies(m);
    await seedApplications(m);
  });
  candidate = (
    await fixture.database.query('SELECT id FROM candidates ORDER BY full_name LIMIT 1')
  )[0].id;
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(DataSource)
    .useValue(fixture.database)
    .compile();
  app = module.createNestApplication({ logger: false });
  app.setGlobalPrefix('api');
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  for (const role of ['admin', 'hr', 'manager', 'interviewer']) {
    const user = await fixture.database
      .getRepository(User)
      .findOneByOrFail({ email: `${role}@example.test` });
    tokens[role] = await app.get(JwtService).signAsync({ sub: user.id });
  }
});
beforeEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await app?.close();
  await fixture?.stop();
});
async function request(path: string, method = 'GET', body?: unknown, role = 'hr') {
  const r = await fetch(`${base}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens[role]}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
}
async function upload(
  path: string,
  data: Uint8Array | string,
  name: string,
  fields: Record<string, string> = {},
  role = 'hr',
) {
  const form = new FormData();
  form.append('file', new Blob([typeof data === 'string' ? data : new Uint8Array(data)]), name);
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  const r = await fetch(`${base}/api${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokens[role]}` },
    body: form,
  });
  return { status: r.status, body: await r.json() };
}
it('PDF and DOCX extract deterministic name/email/phone and needs_review', async () => {
  const p = await upload('/candidates/from-resume', pdf, 'resume.pdf');
  expect(p.status).toBe(201);
  expect(p.body).toMatchObject({
    applied: false,
    needs_review: false,
    parsed: {
      full_name: 'Jane Example',
      email: 'jane.resume@example.test',
      phone: '+79001112233',
      city: 'Moscow',
      salary_expectation: 150000,
      skills: ['JavaScript', 'SQL', 'Docker'],
    },
  });
  const d = await upload('/candidates/from-resume', docx, 'resume.docx');
  expect(d.status).toBe(201);
  expect(d.body).toMatchObject({
    needs_review: true,
    parsed: {
      full_name: 'Иванов Иван Иванович',
      email: 'ivan.resume@example.test',
      phone: '+79002223344',
    },
  });
  expect(d.body.missing_fields).toContain('salary_expectation');
  expect(
    (
      await fixture.database.query(
        "SELECT id FROM candidates WHERE email='jane.resume@example.test'",
      )
    ).length,
  ).toBe(0);
});
it('from-resume apply creates candidate and returns possible_duplicates; attach needs apply', async () => {
  const first = await upload('/candidates/from-resume', pdf, 'resume.pdf', { apply: 'true' });
  expect(first.status).toBe(201);
  expect(first.body.id).toBeTruthy();
  expect(first.body.possible_duplicates).toEqual([]);
  const second = await upload('/candidates/from-resume', pdf, 'resume.pdf', { apply: 'true' });
  expect(second.body.possible_duplicates[0]).toMatchObject({
    id: first.body.id,
    matched_by: 'email',
  });
  const before = (await request(`/candidates/${candidate}`)).body;
  const preview = await upload(`/candidates/${candidate}/resume`, docx, 'resume.docx');
  expect(preview.body.applied).toBe(false);
  expect((await request(`/candidates/${candidate}`)).body).toEqual(before);
  const saved = await upload(`/candidates/${candidate}/resume`, docx, 'resume.docx', {
    apply: 'true',
  });
  expect(saved.body.resume_text).toContain('Иванов');
  expect(saved.body.full_name).toBe('Иванов Иван Иванович');
});
it('rejects invalid files, oversized multipart and wrong apply without writes', async () => {
  expect((await upload('/candidates/from-resume', 'not pdf', 'resume.pdf')).status).toBe(400);
  expect((await upload('/candidates/from-resume', '%PDF-corrupt', 'resume.pdf')).status).toBe(422);
  expect((await upload('/candidates/from-resume', pdf, 'resume.exe')).status).toBe(400);
  expect(
    (await upload('/candidates/from-resume', Buffer.alloc(10 * 1024 * 1024 + 1), 'resume.pdf'))
      .status,
  ).toBe(413);
  expect(
    (await upload('/candidates/from-resume', pdf, 'resume.pdf', { apply: 'yes' })).status,
  ).toBe(400);
  expect((await upload(`/candidates/${randomUUID()}/resume`, pdf, 'resume.pdf')).status).toBe(404);
});
it('rejects a DOCX whose actual expanded size exceeds its directory metadata', async () => {
  const broken = Buffer.from(docx);
  const directory = broken.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  expect(directory).toBeGreaterThan(0);
  broken.writeUInt32LE(1, directory + 24);
  expect((await upload('/candidates/from-resume', broken, 'broken.docx')).status).toBe(400);
});
it('candidate CSV normalizes, skips contact duplicates and reports physical line numbers', async () => {
  const csv =
    'full_name,email,phone,city,source_code,work_format,salary_expectation,skills\n"CSV, Person", CSV.PERSON@example.test ,+7 (900) 888-99-00,Москва,hh,remote,120000,JS; SQL\nAnother,csv.person@example.test,,,,,,\nInvalid,broken-email,,,,,,\nOther,other@example.test,+79008889900,,,,,\nNo Contact,,,,,,,\n';
  const r = await upload('/import/candidates', csv, 'c.csv');
  expect(r.status).toBe(201);
  expect(r.body).toMatchObject({ created: 2, skipped: 2 });
  expect(r.body.errors[0].line).toBe(4);
  const row = (
    await fixture.database.query(
      "SELECT email,phone,skills FROM candidates WHERE email='csv.person@example.test'",
    )
  )[0];
  expect(row).toMatchObject({ phone: '+79008889900', skills: ['JS', 'SQL'] });
  const again = await upload('/import/candidates', csv, 'c.csv');
  expect(again.body).toMatchObject({ created: 0, skipped: 4 });
  expect(again.body.errors).toHaveLength(1);
});
it('CSV handles quoted newlines, bad references, ambiguous titles and malformed input', async () => {
  expect((await upload('/import/candidates', 'full_name,email\n"Bad', 'bad.csv')).status).toBe(400);
  const r = await upload(
    '/import/candidates',
    'full_name,email,source_code\n"Multi\nLine",bad,hh\nNext,n@example.test,missing\n',
    'q.csv',
  );
  expect(r.body.errors.map((e: { line: number }) => e.line)).toEqual([2, 4]);
  const title = 'Демо: офис-менеджер';
  const duplicate = await request(`/vacancies/${demoVacancyIds[0]}/copy`, 'POST');
  expect(duplicate.status).toBe(201);
  const ambiguous = await upload(
    '/import/view-stats',
    `vacancy_title,period_code,views\n${title},p1,5\n`,
    'v.csv',
  );
  expect(ambiguous.body.errors).toHaveLength(1);
  await fixture.database.query('DELETE FROM vacancies WHERE id=$1', [duplicate.body.id]);
});
it('view stats and hiring plan upsert changed values; expenses are idempotent including normalized amount', async () => {
  const v = demoVacancyIds[0];
  const view = `vacancy_id,period_code,source_code,views\n${v},p1,hh,100\n${v},p1,,200\n`;
  expect((await upload('/import/view-stats', view, 'v.csv')).body).toEqual({
    created: 2,
    skipped: 0,
    errors: [],
  });
  expect((await upload('/import/view-stats', view, 'v.csv')).body).toEqual({
    created: 0,
    skipped: 2,
    errors: [],
  });
  expect((await upload('/import/view-stats', view.replace(',100', ',150'), 'v.csv')).body).toEqual({
    created: 1,
    skipped: 1,
    errors: [],
  });
  const plan = `vacancy_id,period_code,planned_positions\n${v},p1,3\n`;
  expect((await upload('/import/hiring-plan', plan, 'p.csv')).body.created).toBe(1);
  expect((await upload('/import/hiring-plan', plan, 'p.csv')).body.skipped).toBe(1);
  expect(
    (await upload('/import/hiring-plan', plan.replace(',3', ',5'), 'p.csv')).body.created,
  ).toBe(1);
  const expense = `vacancy_title,period_code,source_code,category,amount,comment\nДемо: офис-менеджер,p1,hh,publication,100.00,"Listing, December"\n,p1,,other,50,General\n`;
  expect((await upload('/import/expenses', expense, 'e.csv')).body.created).toBe(2);
  expect(
    (await upload('/import/expenses', expense.replace('100.00', '100'), 'e.csv')).body.skipped,
  ).toBe(2);
  const bad = await upload(
    '/import/expenses',
    'period_code,category,amount\np1,other,-5\np1,other,1.001\n',
    'e.csv',
  );
  expect(bad.body.errors.map((e: { line: number }) => e.line)).toEqual([2, 3]);
});
it('concurrent imports do not duplicate candidates or expense receipts', async () => {
  const csv = 'full_name,email\nConcurrent CSV,concurrent.csv@example.test\n';
  const r = await Promise.all([
    upload('/import/candidates', csv, 'c.csv'),
    upload('/import/candidates', csv, 'c.csv'),
  ]);
  expect(r.map((x) => x.body.created).sort()).toEqual([0, 1]);
  const e = 'period_code,category,amount,comment\np1,other,999.99,Concurrency test\n';
  const rs = await Promise.all([
    upload('/import/expenses', e, 'e.csv'),
    upload('/import/expenses', e, 'e.csv'),
  ]);
  expect(rs.map((x) => x.body.created).sort()).toEqual([0, 1]);
});
it('manual application retains source detail/search type and returns existing_active', async () => {
  const [source] = await fixture.database.query("SELECT id FROM sources WHERE code='email'");
  const body = {
    candidate_id: candidate,
    vacancy_id: demoVacancyIds[0],
    source_id: source.id,
    source_detail: 'Manual inbox',
    search_type: 'cold',
  };
  const a = await request('/applications', 'POST', body);
  expect(a.status).toBe(201);
  expect(a.body).toMatchObject({
    source_id: source.id,
    source_detail: 'Manual inbox',
    search_type: 'cold',
  });
  const b = await request('/applications', 'POST', body);
  expect(b.body.existing_active.map((r: { id: string }) => r.id)).toContain(a.body.id);
});
it('HH mock supplies 2 vacancies/3 applications and sync creates mapped applications only once', async () => {
  const adapter = new HhAdapter();
  expect(adapter.mode).toBe('mock');
  expect(await adapter.fetchVacancies()).toHaveLength(2);
  expect(await adapter.fetchApplications()).toHaveLength(3);
  expect(await adapter.fetchApplications('2026-12-03T00:00:00Z')).toHaveLength(1);
  expect((await adapter.fetchResume('mock-r1')).email).toBe('hh.irina@example.test');
  const first = await request('/integrations/hh/sync', 'POST', {});
  expect(first.status).toBe(200);
  expect(first.body).toMatchObject({ status: 'success', mode: 'mock', summary: { created: 3 } });
  expect(first.body.created_items).toHaveLength(3);
  expect(first.body.created_items[0]).toMatchObject({
    candidate_id: expect.any(String),
    application_id: expect.any(String),
    full_name: expect.any(String),
  });
  const second = await request('/integrations/hh/sync', 'POST', {});
  expect(second.body.summary).toMatchObject({ created: 0, skipped: 3 });
  expect((await request('/integrations/hh/status')).body.last_success_at).toBeTruthy();
  expect((await request('/integrations')).body).toHaveLength(2);
  expect((await request('/integrations/avito/sync', 'POST', {})).body.status).toBe('pending');
  expect((await request('/integrations/unknown/status')).status).toBe(404);
});
it('sync records sanitized errors, releases lock and refuses concurrent sync', async () => {
  const service = app.get(IntegrationsService);
  const mock = new HhAdapter();
  vi.spyOn(service, 'adapter').mockReturnValue(mock);
  vi.spyOn(mock, 'fetchVacancies').mockRejectedValue(new Error('secret-token-must-not-leak'));
  const r = await request('/integrations/hh/sync', 'POST', {});
  expect(r.status).toBe(200);
  expect(r.body).toMatchObject({ status: 'error', last_error: 'SYNC_FAILED' });
  expect(JSON.stringify(r.body)).not.toContain('secret-token');
  const runner = fixture.database.createQueryRunner();
  await runner.connect();
  await runner.query("SELECT pg_advisory_lock(hashtext('integration:hh'))");
  try {
    expect((await request('/integrations/hh/sync', 'POST', {})).status).toBe(409);
  } finally {
    await runner.query("SELECT pg_advisory_unlock(hashtext('integration:hh'))");
    await runner.release();
  }
});
it('real HH protocol is exercised with stub transport, pagination and errors; no external traffic', async () => {
  const config = {
    clientId: 'id',
    clientSecret: 'secret',
    accessToken: 'token',
    userAgent: 'test/contact@example.test',
  };
  const seen: string[] = [];
  const transport = async (input: URL, init: RequestInit) => {
    const url = new URL(input);
    seen.push(url.pathname);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer token');
    const data =
      url.pathname === '/me'
        ? { employer: { id: 'e1' } }
        : url.pathname.includes('/vacancies/active')
          ? { pages: 1, items: [{ id: 'v1', name: 'Test' }] }
          : url.pathname === '/negotiations'
            ? { collections: [{ url: 'https://api.hh.ru/negotiations/response?vacancy_id=v1' }] }
            : url.pathname.includes('/negotiations/response')
              ? {
                  pages: 1,
                  items: [{ id: 'a1', resume: { id: 'r1' }, created_at: '2026-12-01T10:00:00Z' }],
                }
              : {
                  first_name: 'Jane',
                  last_name: 'Example',
                  contact: [{ type: { id: 'email' }, value: 'jane@example.test' }],
                };
    return new Response(JSON.stringify(data));
  };
  const adapter = new HhAdapter(config, transport);
  expect(adapter.mode).toBe('real');
  expect(await adapter.fetchVacancies()).toEqual([{ id: 'v1', title: 'Test' }]);
  expect(await adapter.fetchApplications()).toHaveLength(1);
  expect((await adapter.fetchResume('r1')).email).toBe('jane@example.test');
  expect(seen).toContain('/negotiations/response');
  const fail = new HhAdapter(
    config,
    async () => new Response('do not expose this', { status: 401 }),
  );
  await expect(fail.fetchVacancies()).rejects.toThrow('HH_HTTP_401');
});
it('manager/interviewer cannot upload/import/sync or read integration registry', async () => {
  for (const role of ['manager', 'interviewer']) {
    expect((await upload('/candidates/from-resume', pdf, 'r.pdf', {}, role)).status).toBe(403);
    expect((await upload(`/candidates/${candidate}/resume`, pdf, 'r.pdf', {}, role)).status).toBe(
      403,
    );
    for (const kind of ['candidates', 'view-stats', 'expenses', 'hiring-plan'])
      expect((await upload(`/import/${kind}`, 'full_name\nNo\n', 'c.csv', {}, role)).status).toBe(
        403,
      );
    expect((await request('/integrations', 'GET', undefined, role)).status).toBe(403);
    expect((await request('/integrations/hh/status', 'GET', undefined, role)).status).toBe(403);
    expect((await request('/integrations/hh/sync', 'POST', {}, role)).status).toBe(403);
  }
});
it('intake migration reverts/reapplies and existing demo seed still works', async () => {
  // Privacy/audit is newer than the migration checked below.
  await fixture.database.undoLastMigration();
  await fixture.database.undoLastMigration();
  expect(
    (
      await fixture.database.query(
        "SELECT to_regclass('integration_configs') AS i,to_regclass('applications') AS a",
      )
    )[0],
  ).toEqual({ i: null, a: 'applications' });
  await fixture.database.runMigrations();
  await fixture.database.transaction(async (m) => {
    await seedDictionaries(m);
    await seedCandidates(m);
    await seedVacancies(m);
    await seedApplications(m);
  });
  expect(
    (await fixture.database.query('SELECT count(*)::int AS n FROM integration_configs'))[0].n,
  ).toBe(2);
});

it('downloadable CSV templates import valid example rows', async () => {
  for (const kind of ['candidates', 'view-stats', 'expenses', 'hiring-plan']) {
    const csv = readFileSync(
      new URL(`../../web/public/templates/${kind}.csv`, import.meta.url),
      'utf8',
    );
    const result = await upload('/import/' + kind, csv, kind + '.csv');
    expect(result.status).toBe(201);
    expect(result.body.errors).toEqual([]);
    expect(result.body.created + result.body.skipped).toBe(1);
  }
});
