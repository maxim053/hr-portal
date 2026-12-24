import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { access, readFile } from 'node:fs/promises';
import type { INestApplication } from '@nestjs/common';
import { compiled, startTestDatabase } from './dictionaries-test-db';
const { Test } = compiled('@nestjs/testing') as typeof import('@nestjs/testing');
const { DataSource } = compiled('typeorm') as typeof import('typeorm');
const { JwtService } = compiled('@nestjs/jwt') as typeof import('@nestjs/jwt');
const { AppModule } = compiled('../dist/app.module.js');
const { User } = compiled('../dist/users/user.entity.js');
const { PasswordService } = compiled('../dist/auth/password.service.js');
const { AuditService } = compiled('../dist/audit/audit.service.js');
const { RetentionService } = compiled('../dist/privacy/retention.service.js');
const { env } = compiled('../dist/config/env.js');
let fixture: Awaited<ReturnType<typeof startTestDatabase>>, app: INestApplication, base: string;
const tokens: Record<string, string> = {},
  users: Record<string, string> = {};
const period = randomUUID(),
  department = randomUUID(),
  source = randomUUID(),
  reason = randomUUID();
const password = 'Privacy-test-password-2026!';
beforeAll(async () => {
  fixture = await startTestDatabase();
  const hash = await new PasswordService().hash(password);
  for (const role of ['admin', 'hr', 'manager', 'interviewer']) {
    const u = await fixture.database
      .getRepository(User)
      .save({ name: role, email: `${role}@example.test`, role, password_hash: hash });
    users[role] = u.id;
  }
  await fixture.database.query("INSERT INTO departments(id,name) VALUES($1,'Privacy department')", [
    department,
  ]);
  await fixture.database.query('UPDATE users SET department_id=$1 WHERE id=$2', [
    department,
    users.manager,
  ]);
  await fixture.database.query(
    "INSERT INTO sources(id,code,name) VALUES($1,'privacy','Privacy source')",
    [source],
  );
  await fixture.database.query(
    "INSERT INTO reject_reasons(id,code,name,side) VALUES($1,'privacy','Requirements','company')",
    [reason],
  );
  await fixture.database.query(
    "INSERT INTO reporting_periods(id,code,name,type,start_date,end_date) VALUES($1,'privacy','January','month','2026-01-01','2026-02-01')",
    [period],
  );
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(DataSource)
    .useValue(fixture.database)
    .compile();
  app = module.createNestApplication({ logger: false });
  app.setGlobalPrefix('api');
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  for (const role of Object.keys(users))
    tokens[role] = await app.get(JwtService).signAsync({ sub: users[role] });
});
afterAll(async () => {
  await app?.close();
  await fixture?.stop();
});
async function call(path: string, method = 'GET', body?: unknown, role = 'hr') {
  const r = await fetch(base + '/api' + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(tokens[role] ? { Authorization: `Bearer ${tokens[role]}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: await r.json(), headers: r.headers };
}
async function create(extra: Record<string, unknown> = {}) {
  const r = await call('/candidates', 'POST', { full_name: 'Privacy ' + randomUUID(), ...extra });
  expect(r.status).toBe(201);
  return r.body;
}
async function related() {
  const suffix = randomUUID();
  const pii = {
    full_name: 'Private ' + suffix,
    email: suffix + '@example.test',
    phone: '+7' + String(parseInt(suffix.slice(0, 8), 16)).padStart(10, '0'),
  };
  const c = await create({
    ...pii,
    city: pii.full_name,
    resume_url: 'https://example.test/' + suffix,
    resume_text: pii.email,
    portfolio_url: 'https://example.test/' + suffix,
    experience_summary: pii.full_name,
    skills: [pii.email],
    source_detail: pii.email,
    consent_pd: true,
    consent_pd_at: '2026-01-01T00:00:00Z',
    consent_source: pii.email,
  });
  const vacancy = randomUUID(),
    response = randomUUID(),
    hiredStage = randomUUID();
  await fixture.database.query(
    `INSERT INTO vacancies(id,title,department_id,hr_owner_id,hiring_manager_id,opened_at,positions_count) VALUES($1,'Privacy vacancy',$2,$3,$4,'2026-01-01',1)`,
    [vacancy, department, users.hr, users.manager],
  );
  await fixture.database.query(
    `INSERT INTO vacancy_stages(id,vacancy_id,code,name,"order",maps_to_analytic_stage) VALUES($1,$3,'response','Response',1,'RESPONSES'),($2,$3,'hired','Hired',2,'HIRED')`,
    [response, hiredStage, vacancy],
  );
  const appIds = [randomUUID(), randomUUID()];
  for (const [index, id] of appIds.entries()) {
    await fixture.database.query(
      `INSERT INTO applications(id,candidate_id,vacancy_id,source_id,source_detail,search_type,current_stage_id,status,applied_at,closed_at,exit_date,is_result,is_completed_at,rejection_side,rejection_reason_id,rejection_comment,offer_declined_reason,no_show_count)
   VALUES($1,$2,$3,$4,$5::text,'inbound',$6,$7,'2026-01-02','2026-01-10',$8,$9,$8,$10,$11,$5::text,$5::text,2)`,
      [
        id,
        c.id,
        vacancy,
        source,
        pii.email,
        index ? hiredStage : response,
        index ? 'hired' : 'rejected',
        index ? '2026-01-10' : null,
        index ? 'passed' : null,
        index ? null : 'company',
        index ? null : reason,
      ],
    );
    await fixture.database.query(
      `INSERT INTO stage_events(application_id,event_type,to_stage_id,occurred_at,comment,meta,user_id) VALUES($1,'enter',$2,'2026-01-02',$3,$4,$5)`,
      [id, response, pii.email, { email: pii.email, access_token: 'never-export-this' }, users.hr],
    );
    await fixture.database.query(
      `INSERT INTO stage_events(application_id,event_type,from_stage_id,to_stage_id,occurred_at,duration_on_prev_stage_seconds,reason_id,comment,meta,user_id) VALUES($1,$2,$3,$4,'2026-01-10',100,$5,$6,$7,$8)`,
      [
        id,
        index ? 'hire' : 'reject',
        response,
        index ? hiredStage : null,
        index ? null : reason,
        pii.full_name,
        { phone: pii.phone },
        users.hr,
      ],
    );
    await fixture.database.query(
      "INSERT INTO comments(entity_type,entity_id,author_id,text) VALUES('application',$1,$2,$3)",
      [id, users.hr, pii.phone],
    );
  }
  await fixture.database.query(
    "INSERT INTO comments(entity_type,entity_id,author_id,text) VALUES('candidate',$1,$2,$3),('vacancy',$4,$2,'Preserve vacancy comment')",
    [c.id, users.hr, pii.email, vacancy],
  );
  await fixture.database.query(
    "INSERT INTO integration_items(channel,kind,external_id,payload,local_id) VALUES('hh','application',$1,$2,$3),('hh','application',$4,$2,NULL)",
    [suffix, { resume: pii }, appIds[0], suffix + '-unmapped'],
  );
  await fixture.database.query(
    'INSERT INTO vacancy_view_stats(vacancy_id,period_id,source_id,views) VALUES($1,$2,$3,100)',
    [vacancy, period, source],
  );
  await fixture.database.query(
    'INSERT INTO hiring_plan(vacancy_id,period_id,planned_positions,updated_by) VALUES($1,$2,2,$3)',
    [vacancy, period, users.hr],
  );
  await fixture.database.query(
    "INSERT INTO expenses(vacancy_id,period_id,source_id,category,amount,created_by) VALUES($1,$2,$3,'other',123,$4)",
    [vacancy, period, source, users.hr],
  );
  return { c, pii, vacancy, appIds, suffix };
}
it('privacy migration rolls back and reapplies on a clean PostgreSQL DB', async () => {
  await fixture.database.undoLastMigration();
  expect(
    (
      await fixture.database.query(
        "SELECT to_regclass('audit_log') AS a,to_regclass('candidates') AS c",
      )
    )[0],
  ).toEqual({ a: null, c: 'candidates' });
  await fixture.database.runMigrations();
  expect((await fixture.database.query("SELECT to_regclass('audit_log') AS a"))[0].a).toBe(
    'audit_log',
  );
});
it('export is complete, excludes secrets, disables caching, and audits without PD values', async () => {
  const { c, pii } = await related();
  const r = await call(`/candidates/${c.id}/export-pd`);
  expect(r.status).toBe(200);
  expect(r.headers.get('cache-control')).toBe('no-store');
  expect(r.body.candidate).toMatchObject({ email: pii.email, phone: pii.phone, consent_pd: true });
  expect(r.body.applications).toHaveLength(2);
  expect(r.body.stage_events).toHaveLength(4);
  expect(r.body.comments).toHaveLength(3);
  expect(JSON.stringify(r.body)).not.toMatch(/password_hash|never-export-this|access_token/);
  const audit = (await call(`/audit?entity_id=${c.id}`, 'GET', undefined, 'admin')).body;
  expect(audit.items.some((a: { action: string }) => a.action === 'candidate_pd_exported')).toBe(
    true,
  );
  expect(JSON.stringify(audit)).not.toContain(pii.email);
  expect(JSON.stringify(audit)).not.toContain(pii.full_name);
});
it('anonymization clears all related PD atomically and preserves every analytical value and row', async () => {
  const { c, pii, vacancy, appIds, suffix } = await related();
  const endpoints = ['overview', 'funnel', 'rejections', 'sources'];
  const analytics = async () =>
    Promise.all(
      endpoints.map(
        async (e) => (await call(`/analytics/${e}?period_id=${period}&vacancy_id=${vacancy}`)).body,
      ),
    );
  const before = await analytics();
  const oldApps = await fixture.database.query(
    'SELECT * FROM applications WHERE candidate_id=$1 ORDER BY id',
    [c.id],
  );
  const oldEvents = await fixture.database.query(
    'SELECT e.* FROM stage_events e JOIN applications a ON a.id=e.application_id WHERE a.candidate_id=$1 ORDER BY e.id',
    [c.id],
  );
  const oldComments = await fixture.database.query(
    'SELECT id,entity_id,author_id,created_at,is_internal FROM comments WHERE entity_id=$1 OR entity_id=ANY($2::uuid[]) ORDER BY id',
    [c.id, appIds],
  );
  const r = await call(`/candidates/${c.id}/anonymize`, 'POST', {});
  expect(r.status).toBe(200);
  expect(r.body.candidate).toMatchObject({
    full_name: `Обезличенный кандидат #${c.id}`,
    email: null,
    phone: null,
    skills: [],
    is_anonymized: true,
    consent_source: null,
  });
  expect(r.body.candidate.anonymized_at).toBeTruthy();
  expect(r.body.audit_log).toMatchObject({
    action: 'candidate_anonymized',
    user_id: users.hr,
    after: { counts: { applications: 2, comments: 3, stage_events: 4, integration_items: 2 } },
  });
  expect(await analytics()).toEqual(before);
  const exported = (await call(`/candidates/${c.id}/export-pd`)).body;
  for (const field of Object.values(pii)) expect(JSON.stringify(exported)).not.toContain(field);
  const clean = (rows: Record<string, unknown>[], fields: string[]) =>
    rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !fields.includes(k))));
  const newApps = await fixture.database.query(
    'SELECT * FROM applications WHERE candidate_id=$1 ORDER BY id',
    [c.id],
  );
  const newEvents = await fixture.database.query(
    'SELECT e.* FROM stage_events e JOIN applications a ON a.id=e.application_id WHERE a.candidate_id=$1 ORDER BY e.id',
    [c.id],
  );
  expect(clean(newApps, ['rejection_comment', 'offer_declined_reason', 'source_detail'])).toEqual(
    clean(oldApps, ['rejection_comment', 'offer_declined_reason', 'source_detail']),
  );
  expect(clean(newEvents, ['comment', 'meta'])).toEqual(clean(oldEvents, ['comment', 'meta']));
  expect(
    await fixture.database.query(
      'SELECT id,entity_id,author_id,created_at,is_internal FROM comments WHERE entity_id=$1 OR entity_id=ANY($2::uuid[]) ORDER BY id',
      [c.id, appIds],
    ),
  ).toEqual(oldComments);
  expect(
    (
      await fixture.database.query(
        'SELECT payload FROM integration_items WHERE external_id=$1 OR external_id=$2',
        [suffix, suffix + '-unmapped'],
      )
    ).every((r: { payload: object }) => Object.keys(r.payload).length === 0),
  ).toBe(true);
  expect(
    (
      await fixture.database.query(
        "SELECT text FROM comments WHERE entity_type='vacancy' AND entity_id=$1",
        [vacancy],
      )
    )[0].text,
  ).toBe('Preserve vacancy comment');
  expect((await call(`/candidates/${c.id}/anonymize`, 'POST', {})).status).toBe(409);
  expect((await call(`/candidates/${c.id}`, 'PATCH', { email: pii.email })).status).toBe(409);
  for (const value of Object.values(pii))
    expect((await call('/candidates?search=' + encodeURIComponent(value))).body.total).toBe(0);
});
it('failure writing final audit rolls back candidate, texts, events and payloads', async () => {
  const { c, appIds, suffix } = await related();
  const snapshot = async () => ({
    c: await fixture.database.query('SELECT * FROM candidates WHERE id=$1', [c.id]),
    a: await fixture.database.query(
      'SELECT * FROM applications WHERE candidate_id=$1 ORDER BY id',
      [c.id],
    ),
    e: await fixture.database.query(
      'SELECT * FROM stage_events WHERE application_id=ANY($1::uuid[]) ORDER BY id',
      [appIds],
    ),
    comments: await fixture.database.query(
      'SELECT * FROM comments WHERE entity_id=$1 OR entity_id=ANY($2::uuid[]) ORDER BY id',
      [c.id, appIds],
    ),
    payload: await fixture.database.query('SELECT * FROM integration_items WHERE external_id=$1', [
      suffix,
    ]),
  });
  const before = await snapshot();
  const spy = vi
    .spyOn(app.get(AuditService), 'log')
    .mockRejectedValueOnce(new Error('Injected audit failure'));
  try {
    expect((await call(`/candidates/${c.id}/anonymize`, 'POST', {})).status).toBe(500);
  } finally {
    spy.mockRestore();
  }
  expect(await snapshot()).toEqual(before);
  expect(
    (
      await fixture.database.query(
        "SELECT count(*)::int AS n FROM audit_log WHERE entity_id=$1 AND action='candidate_anonymized'",
        [c.id],
      )
    )[0].n,
  ).toBe(0);
});
it('role guards protect export/anonymize/audit/retention and interviewer cannot read candidate', async () => {
  const c = await create();
  for (const role of ['manager', 'interviewer']) {
    expect((await call(`/candidates/${c.id}/export-pd`, 'GET', undefined, role)).status).toBe(403);
    expect((await call(`/candidates/${c.id}/anonymize`, 'POST', {}, role)).status).toBe(403);
  }
  expect((await call(`/candidates/${c.id}`, 'GET', undefined, 'manager')).status).toBe(200);
  expect((await call(`/candidates/${c.id}`, 'GET', undefined, 'interviewer')).status).toBe(403);
  for (const role of ['hr', 'manager', 'interviewer']) {
    expect((await call('/audit', 'GET', undefined, role)).status).toBe(403);
    expect((await call('/admin/retention/run', 'POST', {}, role)).status).toBe(403);
  }
  expect((await call(`/candidates/${randomUUID()}/anonymize`, 'POST', {})).status).toBe(404);
});
it('retention expires only past UTC dates, supports env default, and uses the same procedure', async () => {
  const old = env.pdRetentionDays;
  env.pdRetentionDays = 30;
  let fresh;
  try {
    fresh = await create();
  } finally {
    env.pdRetentionDays = old;
  }
  const [expected] = await fixture.database.query(
    "SELECT ((CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date+30)::text AS date",
  );
  expect(fresh.pd_retention_until).toBe(expected.date);
  const expired = await create({ pd_retention_until: '2000-01-01' }),
    empty = await create({ pd_retention_until: null });
  const [today] = await fixture.database.query(
    "SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date::text AS date",
  );
  const boundary = await create({ pd_retention_until: today.date });
  const run = await call('/admin/retention/run', 'POST', {}, 'admin');
  expect(run.status).toBe(200);
  expect(run.body).toMatchObject({ errors: 0 });
  expect(run.body.anonymized).toBeGreaterThanOrEqual(1);
  expect((await call(`/candidates/${expired.id}`)).body.is_anonymized).toBe(true);
  for (const c of [fresh, empty, boundary])
    expect((await call(`/candidates/${c.id}`)).body.is_anonymized).toBe(false);
  expect((await call('/admin/retention/run', 'POST', {}, 'admin')).body.anonymized).toBe(0);
  const log = (
    await call(`/audit?entity_id=${expired.id}`, 'GET', undefined, 'admin')
  ).body.items.find((a: { action: string }) => a.action === 'candidate_anonymized');
  expect(log.user_id).toBe(users.admin);
});
it('cron is disabled in tests and releases its interval when stopped', async () => {
  expect(env.cronEnabled).toBe(false);
  const timer = vi.spyOn(globalThis, 'setInterval');
  const service = app.get(RetentionService);
  service.onModuleInit();
  expect(timer).not.toHaveBeenCalled();
  env.cronEnabled = true;
  try {
    service.onModuleInit();
    expect(timer).toHaveBeenCalledWith(expect.any(Function), 86400000);
  } finally {
    env.cronEnabled = false;
    service.onModuleDestroy();
    timer.mockRestore();
  }
});
it('audit covers creation/update, reject, vacancy status, users, auth, import and sync without values', async () => {
  const { c, vacancy } = await related();
  await call(`/candidates/${c.id}`, 'PATCH', { city: 'Secret City' });
  const application = await call('/applications', 'POST', {
    candidate_id: c.id,
    vacancy_id: vacancy,
    search_type: 'cold',
  });
  expect(application.status).toBe(201);
  expect(
    (
      await call(`/applications/${application.body.id}/reject`, 'POST', {
        rejection_side: 'company',
        rejection_reason_id: reason,
        comment: 'Private reject text',
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call(`/vacancies/${vacancy}/status`, 'POST', {
        status: 'paused',
        reason: 'Private vacancy reason',
      })
    ).status,
  ).toBe(200);
  await fixture.database.query('UPDATE users SET name=$1 WHERE id=$2', [
    'Private username',
    users.manager,
  ]);
  expect(
    (await call('/auth/login', 'POST', { email: 'hr@example.test', password }, 'anonymous')).status,
  ).toBe(200);
  expect((await call('/auth/logout', 'POST', {})).status).toBe(200);
  const form = new FormData();
  form.append(
    'file',
    new Blob(['full_name,email\nImport Person,privacy-import@example.test\n']),
    'people.csv',
  );
  expect(
    (
      await fetch(base + '/api/import/candidates', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokens.hr}` },
        body: form,
      })
    ).status,
  ).toBe(201);
  expect((await call('/integrations/avito/sync', 'POST', {})).status).toBe(200);
  const audit = (await call('/audit?limit=100', 'GET', undefined, 'admin')).body;
  for (const action of [
    'candidate_created',
    'candidate_updated',
    'application_reject',
    'vacancy_status_changed',
    'user_updated',
    'login',
    'logout',
    'import_started',
    'sync_started',
  ])
    expect(audit.items.some((a: { action: string }) => a.action === action)).toBe(true);
  const created = audit.items.find(
    (a: { entity_id: string; action: string }) =>
      a.entity_id === c.id && a.action === 'candidate_created',
  );
  expect(created).toMatchObject({ user_id: users.hr, ip: '127.0.0.1' });
  for (const secret of [
    'Secret City',
    'Private reject text',
    'Private vacancy reason',
    'Private username',
    password,
    c.full_name,
    c.email,
  ])
    if (secret) expect(JSON.stringify(audit)).not.toContain(secret);
  expect(
    (
      await call(
        `/audit?entity_type=candidate&entity_id=${c.id}&user_id=${users.hr}&page=1&limit=1&from=2000-01-01&to=2099-01-01`,
        'GET',
        undefined,
        'admin',
      )
    ).body,
  ).toMatchObject({ page: 1, limit: 1, items: expect.any(Array) });
  expect((await call('/audit?limit=101', 'GET', undefined, 'admin')).status).toBe(400);
  expect(
    (await call('/audit?from=2026-02-01&to=2026-01-01', 'GET', undefined, 'admin')).status,
  ).toBe(400);
});
it('backup script is executable; uploads have no disk storage or resume_file_id', async () => {
  await access('scripts/backup-db.sh', constants.X_OK);
  expect(await readFile('scripts/backup-db.sh', 'utf8')).toContain('pg_dump');
  expect(
    await fixture.database.query(
      "SELECT column_name FROM information_schema.columns WHERE table_name='candidates' AND column_name='resume_file_id'",
    ),
  ).toHaveLength(0);
  const multer = compiled('multer');
  const storage = multer().storage;
  expect(storage.constructor.name).toBe('MemoryStorage');
  const upload = await readFile('apps/api/src/resume/upload.ts', 'utf8');
  expect(upload).not.toMatch(/diskStorage|dest:/);
});

it('concurrent anonymization commits once, and audit actor never leaks between requests', async () => {
  const c = await create();
  const results = await Promise.all([
    call(`/candidates/${c.id}/anonymize`, 'POST', {}, 'admin'),
    call(`/candidates/${c.id}/anonymize`, 'POST', {}, 'hr'),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  const rows = await fixture.database.query(
    "SELECT user_id FROM audit_log WHERE entity_id=$1 AND action='candidate_anonymized'",
    [c.id],
  );
  expect(rows).toHaveLength(1);
  const id = randomUUID();
  await fixture.database.query(
    "INSERT INTO candidates(id,full_name) VALUES($1,'Background operation')",
    [id],
  );
  const [record] = await fixture.database.query(
    "SELECT user_id,ip FROM audit_log WHERE entity_id=$1 AND action='candidate_created'",
    [id],
  );
  expect(record).toEqual({ user_id: null, ip: null });
});
