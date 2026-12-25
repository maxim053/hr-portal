import { afterAll, beforeAll, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { compiled, startTestDatabase } from './dictionaries-test-db';
const { Test } = compiled('@nestjs/testing') as typeof import('@nestjs/testing');
const { DataSource } = compiled('typeorm') as typeof import('typeorm');
const { JwtService } = compiled('@nestjs/jwt') as typeof import('@nestjs/jwt');
const { AppModule } = compiled('../dist/app.module.js');
const { User } = compiled('../dist/users/user.entity.js');
const { seedDictionaries } = compiled('../dist/database/seeds/dictionaries.seed.js');
const { seedCandidates } = compiled('../dist/database/seeds/candidates.seed.js');
const { seedVacancies } = compiled('../dist/database/seeds/vacancies.seed.js');
const { seedApplications } = compiled('../dist/database/seeds/applications.seed.js');
const { seedDemoMetrics } = compiled('../dist/database/seeds/demo-metrics.seed.js');
let fixture: Awaited<ReturnType<typeof startTestDatabase>>;
let app: INestApplication;
let base: string;
let period: string;
const tokens: Record<string, string> = {};
async function seed(m: EntityManager) {
  await seedDictionaries(m);
  await seedCandidates(m);
  await seedVacancies(m);
  await seedApplications(m);
  await seedDemoMetrics(m);
}
beforeAll(async () => {
  fixture = await startTestDatabase();
  const users: Record<string, string> = {};
  for (const role of ['admin', 'hr', 'manager', 'interviewer']) {
    const user = await fixture.database.getRepository(User).save({
      name: role,
      email: `${role}@example.test`,
      role,
      password_hash: 'not-used-in-token-tests',
    });
    users[role] = user.id;
  }
  await fixture.database.transaction(seed);
  period = (
    await fixture.database.query("SELECT id FROM reporting_periods WHERE code='month_2026_12'")
  )[0].id;
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(DataSource)
    .useValue(fixture.database)
    .compile();
  app = module.createNestApplication({ logger: false });
  app.setGlobalPrefix('api');
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  for (const [role, id] of Object.entries(users))
    tokens[role] = await app.get(JwtService).signAsync({ sub: id });
});
afterAll(async () => {
  await app?.close();
  await fixture?.stop();
});
async function get(path: string, role = 'hr') {
  const response = await fetch(`${base}/api${path}`, {
    headers: tokens[role] ? { Authorization: `Bearer ${tokens[role]}` } : {},
  });
  return { status: response.status, body: await response.json() };
}
it('fresh December demo has positive time-to-hire, costs, plan and all funnel stages', async () => {
  expect((await get('/vacancies')).body.total).toBe(3);
  expect((await get('/candidates')).body.total).toBe(7);
  expect((await get('/applications')).body.total).toBe(8);
  const result = await get(`/analytics/overview?period_id=${period}`);
  expect(result.status).toBe(200);
  expect(result.body.views_total).toBe(35897);
  expect(result.body.kpi.time_to_hire_days).toBeCloseTo(8.63, 2);
  expect(result.body.kpi.plan_completion_percent).toBe(75);
  expect(result.body.cost.direct_cost).toBe(30000);
  expect(result.body.cost.successful_hire_cost).toBe(45000);
  expect(result.body.funnel.map((s: { reached: number }) => s.reached)).toEqual([
    35897, 8, 5, 4, 3, 3,
  ]);
  expect(result.body.rejections.counters.no_show).toBe(1);
  const invalid = await fixture.database.query(`SELECT id FROM applications WHERE
    exit_date::timestamp AT TIME ZONE 'UTC' < applied_at OR closed_at < applied_at`);
  expect(invalid).toEqual([]);
  const active = await fixture.database.query(
    `SELECT s.code,a.no_show_count FROM applications a JOIN vacancy_stages s ON s.id=a.current_stage_id WHERE a.status='active'`,
  );
  expect(active).toHaveLength(2);
  expect(
    active.filter(
      (a: { code: string; no_show_count: number }) =>
        a.code === 'first_interview' && a.no_show_count === 1,
    ),
  ).toHaveLength(1);
  expect(active.filter((a: { code: string }) => a.code === 'test_task')).toHaveLength(1);
  expect(result.body.kpi.hired).toBe(3);
  expect(result.body.kpi.time_to_hire_days).toBeGreaterThan(0);
  expect(result.body.kpi.is_result_passed_percent).toBeCloseTo(66.67, 2);
  expect(result.body.cost.passed_hires).toBe(2);
  expect(result.body.cost.direct_cost).not.toBe(result.body.cost.successful_hire_cost);
  expect(
    result.body.plan.items.reduce((sum: number, row: { planned: number }) => sum + row.planned, 0),
  ).toBe(4);
  const results = await fixture.database.query(
    "SELECT is_result FROM applications WHERE status='hired'",
  );
  expect(results.map((r: { is_result: string }) => r.is_result).sort()).toEqual([
    'failed',
    'passed',
    'passed',
  ]);
  const rejected = await fixture.database.query(
    "SELECT rejection_side,rejection_reason_id FROM applications WHERE status='rejected'",
  );
  expect(rejected).toHaveLength(3);
  expect(
    rejected.every(
      (r: { rejection_side: string; rejection_reason_id: string }) =>
        r.rejection_side === 'company' && r.rejection_reason_id,
    ),
  ).toBe(true);
});
it('users directory allows admin/hr/manager, denies interviewer and returns only safe fields', async () => {
  for (const role of ['admin', 'hr', 'manager']) {
    const result = await get('/users', role);
    expect(result.status).toBe(200);
    expect(result.body).toHaveLength(4);
    for (const row of result.body)
      expect(Object.keys(row).sort()).toEqual(['department_id', 'id', 'is_active', 'name', 'role']);
  }
  for (const role of ['interviewer']) expect((await get('/users', role)).status).toBe(403);
  expect((await get('/users', 'anonymous')).status).toBe(401);
  await fixture.database.query("UPDATE users SET is_active=false WHERE role='interviewer'");
  expect(
    (await get('/users')).body.find((u: { role: string }) => u.role === 'interviewer').is_active,
  ).toBe(false);
});
it('repeated complete seed preserves rows and user-edited amounts, stages and statuses', async () => {
  await fixture.database.query("UPDATE expenses SET amount=12345,comment='Edited'");
  await fixture.database.query('UPDATE hiring_plan SET planned_positions=99');
  await fixture.database.query('UPDATE vacancy_view_stats SET views=4321');
  await fixture.database.query("UPDATE vacancies SET title=title||' edited',status='closed'");
  await fixture.database.query("UPDATE applications SET source_detail='Edited'");
  await fixture.database.query("UPDATE stage_events SET comment='Edited event'");
  await fixture.database.query("UPDATE candidates SET city='Edited city'");
  const tables = [
    'users',
    'candidates',
    'vacancies',
    'vacancy_stages',
    'vacancy_status_history',
    'applications',
    'stage_events',
    'hiring_plan',
    'expenses',
    'vacancy_view_stats',
  ];
  const snapshot = () =>
    Promise.all(tables.map((t) => fixture.database.query(`SELECT * FROM ${t} ORDER BY id`)));
  const before = await snapshot();
  await fixture.database.transaction(seed);
  await fixture.database.transaction(seed);
  expect(await snapshot()).toEqual(before);
});
