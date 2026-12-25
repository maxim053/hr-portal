import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { compiled, startTestDatabase } from './dictionaries-test-db';
const { Test } = compiled('@nestjs/testing') as typeof import('@nestjs/testing');
const { DataSource } = compiled('typeorm') as typeof import('typeorm');
const { JwtService } = compiled('@nestjs/jwt') as typeof import('@nestjs/jwt');
const { AppModule } = compiled('../dist/app.module.js');
const { User } = compiled('../dist/users/user.entity.js');
const { seedVacancies } = compiled('../dist/database/seeds/vacancies.seed.js');
const { seedDictionaries } = compiled('../dist/database/seeds/dictionaries.seed.js');
let fixture: Awaited<ReturnType<typeof startTestDatabase>>;
let app: INestApplication;
let base: string;
let office: string;
let warehouse: string;
const tokens: Record<string, string> = {};
const users: Record<string, string> = {};
beforeAll(async () => {
  fixture = await startTestDatabase();
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(DataSource)
    .useValue(fixture.database)
    .compile();
  app = module.createNestApplication({ logger: false });
  app.setGlobalPrefix('api');
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  for (const role of ['admin', 'hr', 'manager', 'interviewer']) {
    const user = await fixture.database.getRepository(User).save({
      name: role,
      email: `${role}@example.test`,
      role,
      password_hash: 'not-used-in-token-tests',
    });
    users[role] = user.id;
    tokens[role] = await app.get(JwtService).signAsync({ sub: user.id });
  }
  await fixture.database.transaction(seedDictionaries);
  await fixture.database.transaction(seedVacancies);
  office = (await fixture.database.query("SELECT id FROM departments WHERE name='Офис'"))[0].id;
  warehouse = (await fixture.database.query("SELECT id FROM departments WHERE name='Склад'"))[0].id;
});
beforeEach(async () => {
  await fixture.database.query('TRUNCATE vacancies CASCADE');
});
afterAll(async () => {
  await app?.close();
  await fixture?.stop();
});
async function call(path: string, method = 'GET', body?: unknown, role = 'hr') {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(tokens[role] ? { Authorization: `Bearer ${tokens[role]}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}
function create(overrides: Record<string, unknown> = {}) {
  return call('/vacancies', 'POST', {
    title: 'Тестовая вакансия',
    department_id: office,
    hr_owner_id: users.hr,
    hiring_manager_id: users.manager,
    positions_count: 2,
    template_code: 'inbound',
    salary_min: 100000,
    salary_max: 200000,
    ...overrides,
  });
}
it('creates inbound stages, initial history, edits fields and validates salary against stored values', async () => {
  const result = await create();
  expect(result.status).toBe(201);
  const v = result.body;
  expect(v.stages).toHaveLength(12);
  expect(new Set(v.stages.map((s: { order: number }) => s.order)).size).toBe(12);
  expect(v.status_history).toHaveLength(1);
  expect(v.status_history[0]).toMatchObject({
    from_status: null,
    to_status: 'open',
    changed_by: users.hr,
  });
  expect(v.hiring_plan).toHaveLength(1);
  expect(v.hiring_plan[0].planned_positions).toBe(2);
  expect(v.hr_owner_name).toBe('hr');
  expect(v.hiring_manager_name).toBe('manager');
  expect((await call(`/vacancies/${v.id}`)).body).toMatchObject({
    id: v.id,
    title: 'Тестовая вакансия',
  });
  expect(
    (await call(`/vacancies/${v.id}`, 'PATCH', { title: 'Изменено', positions_count: 3 })).body,
  ).toMatchObject({ title: 'Изменено', positions_count: 3 });
  expect((await call(`/vacancies/${v.id}`, 'PATCH', { salary_min: 300000 })).status).toBe(400);
  expect((await call(`/vacancies/${v.id}`, 'PATCH', { status: 'closed' })).status).toBe(400);
  expect((await call(`/vacancies/${v.id}`, 'PATCH', { stages: [] })).status).toBe(400);
});
it('records open → active_search → closed; requires reasons and reopens into linked vacancy', async () => {
  const { body: v } = await create();
  expect(
    (await call(`/vacancies/${v.id}/status`, 'POST', { status: 'active_search' })).status,
  ).toBe(200);
  for (const status of ['closed', 'paused'])
    for (const reason of [undefined, '', '   ']) {
      expect((await call(`/vacancies/${v.id}/status`, 'POST', { status, reason })).status).toBe(
        400,
      );
    }
  const closed = await call(`/vacancies/${v.id}/status`, 'POST', {
    status: 'closed',
    reason: ' Нанят сотрудник ',
  });
  expect(closed.body.status_history.map((h: { to_status: string }) => h.to_status)).toEqual([
    'open',
    'active_search',
    'closed',
  ]);
  expect(closed.body.closing_reason).toBe('Нанят сотрудник');
  expect(closed.body.actual_close_at).toBeTruthy();
  const reopened = await call(`/vacancies/${v.id}/status`, 'POST', {
    status: 'open',
    reason: 'Повторная потребность',
  });
  expect(reopened.body).toMatchObject({
    status: 'open',
    is_reopen: true,
    reopened_from_vacancy_id: v.id,
    actual_close_at: null,
    closing_reason: null,
  });
  expect(reopened.body.id).not.toBe(v.id);
  expect(reopened.body.stages).toHaveLength(12);
  expect((await call(`/vacancies/${v.id}`)).body.status).toBe('closed');
});
it('copies fields and stages into open vacancy with its own automatic plan', async () => {
  const { body: v } = await create({ template_code: 'cold' });
  await call(`/vacancies/${v.id}/status`, 'POST', { status: 'paused', reason: 'Бюджет' });
  const result = await call(`/vacancies/${v.id}/copy`, 'POST');
  expect(result.status).toBe(201);
  expect(result.body).toMatchObject({
    status: 'open',
    title: v.title,
    is_reopen: false,
    reopened_from_vacancy_id: null,
    status_history: [],
    hiring_plan: [expect.objectContaining({ planned_positions: 2 })],
  });
  expect(result.body.id).not.toBe(v.id);
  expect(result.body.stages).toHaveLength(13);
  expect(result.body.stages.map((s: { id: string }) => s.id)).not.toContain(v.stages[0].id);
});
it('edits stages and rejects duplicate order/code and cross-vacancy stage IDs', async () => {
  const { body: v } = await create();
  const path = `/vacancies/${v.id}/stages`;
  const stage = v.stages[0];
  expect(
    (
      await call(`${path}/${stage.id}`, 'PATCH', {
        name: 'Новый этап',
        order: 30,
        maps_to_analytic_stage: 'INTERNSHIPS',
        is_optional: true,
      })
    ).body,
  ).toMatchObject({
    name: 'Новый этап',
    order: 30,
    maps_to_analytic_stage: 'INTERNSHIPS',
    is_optional: true,
  });
  expect((await call(`${path}/${stage.id}`, 'PATCH', { order: 2 })).status).toBe(409);
  const extra = {
    code: 'extra',
    name: 'Дополнительный',
    order: 50,
    maps_to_analytic_stage: 'INTERVIEWS',
  };
  const added = await call(path, 'POST', extra);
  expect(added.status).toBe(201);
  expect((await call(path, 'POST', { ...extra, code: 'another' })).status).toBe(409);
  expect((await call(path, 'POST', { ...extra, order: 51 })).status).toBe(409);
  const { body: other } = await create();
  expect(
    (await call(`/vacancies/${other.id}/stages/${stage.id}`, 'PATCH', { name: 'Wrong' })).status,
  ).toBe(404);
  expect((await call(`${path}/${added.body.id}`, 'DELETE')).status).toBe(200);
  expect((await call(path)).body).toHaveLength(12);
});
it('filters and paginates, scopes manager reads including stages and blocks interviewer', async () => {
  const { body: a } = await create({ title: 'Офис аналитик', priority: 'high' });
  const { body: b } = await create({ department_id: warehouse, title: 'Склад', priority: 'low' });
  await call(`/vacancies/${b.id}/status`, 'POST', { status: 'active_search' });
  for (const query of [
    `department_id=${office}`,
    'search=аналитик',
    'status=open',
    'priority=high',
  ]) {
    const r = await call(`/vacancies?${query}`);
    expect(r.body.total).toBe(1);
    expect(r.body.items[0].id).toBe(a.id);
  }
  expect((await call('/vacancies?page=2&limit=1')).body).toMatchObject({
    total: 2,
    page: 2,
    limit: 1,
  });
  const list = await call('/vacancies', 'GET', undefined, 'manager');
  expect(list.body.total).toBe(1);
  expect(list.body.items[0]).not.toHaveProperty('salary_min');
  expect((await call(`/vacancies/${a.id}`, 'GET', undefined, 'manager')).status).toBe(200);
  expect((await call(`/vacancies/${a.id}`, 'GET', undefined, 'manager')).body).not.toHaveProperty(
    'salary_max',
  );
  for (const suffix of ['', '/stages'])
    expect((await call(`/vacancies/${b.id}${suffix}`, 'GET', undefined, 'manager')).status).toBe(
      403,
    );
  expect(
    (await call(`/vacancies?department_id=${warehouse}`, 'GET', undefined, 'manager')).body.total,
  ).toBe(0);
  for (const path of ['/vacancies', `/vacancies/${a.id}`, `/vacancies/${a.id}/stages`])
    expect((await call(path, 'GET', undefined, 'interviewer')).status).toBe(403);
  for (const role of ['manager', 'interviewer']) {
    for (const [path, method, body] of [
      [`/vacancies/${a.id}`, 'PATCH', { title: 'No' }],
      [`/vacancies/${a.id}/status`, 'POST', { status: 'open' }],
      [`/vacancies/${a.id}/copy`, 'POST', {}],
      [`/vacancies/${a.id}/stages/${a.stages[0].id}`, 'DELETE', undefined],
    ] as const)
      expect((await call(path, method, body, role)).status).toBe(403);
  }
  await fixture.database.query('UPDATE users SET department_id=NULL WHERE id=$1', [users.manager]);
  expect((await call('/vacancies', 'GET', undefined, 'manager')).body.total).toBe(0);
  expect((await call(`/vacancies/${a.id}`, 'GET', undefined, 'manager')).status).toBe(403);
  await fixture.database.query('UPDATE users SET department_id=$1 WHERE id=$2', [
    office,
    users.manager,
  ]);
  expect((await call('/vacancies', 'GET', undefined, 'anonymous')).status).toBe(401);
});
it('rejects invalid DTOs, foreign references, enums, dates and nonexistent templates', async () => {
  for (const fields of [
    { title: '' },
    { title: ' ' },
    { title: null },
    { positions_count: 0 },
    { positions_count: 1.5 },
    { salary_min: 3, salary_max: 2 },
    { salary_min: -1 },
    { template_code: 'missing' },
    { department_id: randomUUID() },
    { hr_owner_id: randomUUID() },
    { hiring_manager_id: randomUUID() },
    { priority: 'urgent' },
    { planned_close_at: '2026-02-31' },
    { currency: 'RUBB' },
  ])
    expect((await create(fields)).status).toBe(400);
  const { body: v } = await create();
  expect((await call(`/vacancies/${v.id}/status`, 'POST', { status: 'bad' })).status).toBe(400);
  await fixture.database.query("DELETE FROM stage_templates WHERE code='cold'");
  expect((await create({ template_code: 'cold' })).status).toBe(400);
  await fixture.database.transaction(seedVacancies);
});
it('department CRUD, unique names, soft delete and authorized reads', async () => {
  const created = await call('/departments', 'POST', { name: '  Новый отдел  ' });
  expect(created.status).toBe(201);
  expect(created.body.name).toBe('Новый отдел');
  expect((await call('/departments', 'POST', { name: 'Новый отдел' })).status).toBe(409);
  expect(
    (await call(`/departments/${created.body.id}`, 'PATCH', { name: 'Переименован' })).body.name,
  ).toBe('Переименован');
  expect((await call(`/departments/${created.body.id}`, 'DELETE')).body.is_active).toBe(false);
  expect((await call(`/departments/${created.body.id}`)).body.is_active).toBe(false);
  expect((await call('/departments', 'GET', undefined, 'interviewer')).status).toBe(200);
  expect((await call('/departments', 'POST', { name: 'Нет' }, 'manager')).status).toBe(403);
});
it('seeds idempotently and preserves modified vacancies, stages, templates and manager department', async () => {
  await fixture.database.transaction(seedVacancies);
  expect((await fixture.database.query('SELECT count(*)::int AS n FROM vacancies'))[0].n).toBe(3);
  const [v] = await fixture.database.query('SELECT id FROM vacancies ORDER BY id');
  await fixture.database.query("UPDATE vacancies SET title='Edited seed' WHERE id=$1", [v.id]);
  await fixture.database.query(
    "UPDATE vacancy_stages SET name='Edited stage' WHERE vacancy_id=$1",
    [v.id],
  );
  await fixture.database.query(
    "UPDATE stage_templates SET name='Edited template' WHERE code='inbound'",
  );
  await fixture.database.query('UPDATE users SET department_id=$1 WHERE id=$2', [
    warehouse,
    users.manager,
  ]);
  const snapshot = async () =>
    Promise.all(
      ['vacancies', 'vacancy_stages', 'stage_templates', 'vacancy_status_history'].map((t) =>
        fixture.database.query(`SELECT * FROM ${t} ORDER BY id`),
      ),
    );
  const before = await snapshot();
  await fixture.database.transaction(seedVacancies);
  expect(await snapshot()).toEqual(before);
  expect(
    (
      await fixture.database.query('SELECT department_id FROM users WHERE id=$1', [users.manager])
    )[0].department_id,
  ).toBe(warehouse);
});
it('positions_count synchronizes the current plan; analytics receives plan 2', async () => {
  const { body: v } = await create();
  expect(v.hiring_plan[0].planned_positions).toBe(2);
  const overview = await call(
    `/analytics/overview?period_id=${v.hiring_plan[0].period_id}&vacancy_id=${v.id}`,
  );
  expect(overview.body.plan.planned_total).toBe(2);
  await call(`/vacancies/${v.id}`, 'PATCH', { positions_count: 4 });
  const updated = await call(`/vacancies/${v.id}`);
  expect(updated.body.hiring_plan).toHaveLength(1);
  expect(updated.body.hiring_plan[0].planned_positions).toBe(4);
});

it('migration creates planning/expenses/stats constraints and reverts without losing previous tables', async () => {
  const { body: v } = await create();
  const [period] = await fixture.database.query('SELECT id FROM reporting_periods LIMIT 1');
  await fixture.database.query(
    'INSERT INTO hiring_plan(vacancy_id,period_id,planned_positions,updated_by) VALUES($1,$2,2,$3) ON CONFLICT(vacancy_id,period_id) DO UPDATE SET planned_positions=EXCLUDED.planned_positions',
    [v.id, period.id, users.hr],
  );
  expect((await call(`/vacancies/${v.id}`)).body.hiring_plan).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ period_id: period.id, planned_positions: 2 }),
    ]),
  );
  await expect(
    fixture.database.query(
      "INSERT INTO expenses(period_id,category,amount,created_by) VALUES($1,'other',-1,$2)",
      [period.id, users.hr],
    ),
  ).rejects.toThrow();
  await fixture.database.query(
    "INSERT INTO expenses(period_id,category,amount,created_by) VALUES($1,'other',123.45,$2)",
    [period.id, users.hr],
  );
  await fixture.database.query(
    'INSERT INTO vacancy_view_stats(vacancy_id,period_id,views) VALUES($1,$2,10)',
    [v.id, period.id],
  );
  await expect(
    fixture.database.query(
      'INSERT INTO vacancy_view_stats(vacancy_id,period_id,views) VALUES($1,$2,20)',
      [v.id, period.id],
    ),
  ).rejects.toThrow();
  // Applications depend on vacancies; roll back the newer migration first.
  // Intake migration is newer than the migration checked below.
  // Privacy/audit is newer than the migration checked below.
  await fixture.database.undoLastMigration();
  await fixture.database.undoLastMigration();
  await fixture.database.undoLastMigration();
  await fixture.database.undoLastMigration();
  expect(
    (
      await fixture.database.query(
        "SELECT to_regclass('vacancies') AS v,to_regclass('candidates') AS c,to_regclass('users') AS u",
      )
    )[0],
  ).toEqual({ v: null, c: 'candidates', u: 'users' });
  await fixture.database.runMigrations();
  await fixture.database.transaction(seedVacancies);
  expect((await fixture.database.query('SELECT count(*)::int AS n FROM vacancies'))[0].n).toBe(3);
});
