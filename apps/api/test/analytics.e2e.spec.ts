import { afterAll, beforeAll, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { parse } from 'csv-parse/sync';
import { compiled, startTestDatabase } from './dictionaries-test-db';
import { analyticsFixture, ids } from './analytics.fixture';
const { Test } = compiled('@nestjs/testing') as typeof import('@nestjs/testing');
const { DataSource } = compiled('typeorm') as typeof import('typeorm');
const { JwtService } = compiled('@nestjs/jwt') as typeof import('@nestjs/jwt');
const { AppModule } = compiled('../dist/app.module.js');
const { User } = compiled('../dist/users/user.entity.js');
let fixture: Awaited<ReturnType<typeof startTestDatabase>>;
let app: INestApplication;
let base: string;
const tokens: Record<string, string> = {},
  users: Record<string, string> = {};
beforeAll(async () => {
  fixture = await startTestDatabase();
  for (const role of ['admin', 'hr', 'manager', 'interviewer']) {
    const u = await fixture.database.getRepository(User).save({
      name: role,
      email: `${role}@example.test`,
      role,
      password_hash: 'not-used-in-token-tests',
    });
    users[role] = u.id;
  }
  await analyticsFixture(fixture.database, users.hr, users.manager);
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
async function call(endpoint = 'overview', filter: Record<string, string> = {}, role = 'hr') {
  const query = new URLSearchParams({ period_id: ids.period, vacancy_id: ids.vacancy, ...filter });
  const r = await fetch(`${base}/api/analytics/${endpoint}?${query}`, {
    headers: { ...(tokens[role] ? { Authorization: `Bearer ${tokens[role]}` } : {}) },
  });
  return {
    status: r.status,
    headers: r.headers,
    body: r.headers.get('content-type')?.includes('text/csv') ? await r.text() : await r.json(),
  };
}
const reached = (body: { funnel: { stage: string; reached: number }[] }, stage: string) =>
  body.funnel.find((s) => s.stage === stage)!.reached;
it('strategy session: 113673 views, 11700/749/165/34/18 reached and exact conversions', async () => {
  const { status, body: d } = await call();
  expect(status).toBe(200);
  expect(d.views_total).toBe(113673);
  expect(d.funnel.map((s: { reached: number }) => s.reached)).toEqual([
    113673, 11700, 749, 165, 34, 18,
  ]);
  const expected = [10.29, 6.4, 22.03, 20.61, 52.94];
  d.funnel
    .slice(1)
    .forEach((s: { conversion_from_prev_percent: number }, i: number) =>
      expect(Math.abs(s.conversion_from_prev_percent - expected[i])).toBeLessThan(0.1),
    );
  expect(d.cost.expenses_total).toBe(168694);
  expect(d.cost.direct_cost).toBeCloseTo(9371.89, 2);
  expect(d.cost.successful_hire_cost).toBeCloseTo(9371.89, 2);
  expect(d.cost.not_connected).toEqual({ internal_labor_costs: true });
  expect(d.sources[0]).toMatchObject({
    source_id: ids.hh,
    responses: 11700,
    offers_reached: 34,
    hired: 18,
    conversion_hired_percent: 0.15,
  });
  expect(d.plan.planned_total).toBe(41);
  expect(d.kpi.hired).toBe(18);
});
it('successful cost uses the same expense numerator and a separately verified passed-hire dataset', async () => {
  const { body: d } = await call('overview', { vacancy_id: ids.successCost });
  expect(d.cost.successful_hire_cost).toBeCloseTo(17752.44, 2);
  expect(d.cost.passed_hires).toBe(18);
  const [extra] = await fixture.database.query<{ id: string }[]>(
    "INSERT INTO expenses(vacancy_id,period_id,source_id,category,amount,created_by) VALUES($1,$2,$3,'agency',319544,$4) RETURNING id",
    [ids.vacancy, ids.period, ids.hh, users.hr],
  );
  try {
    const { body: both } = await call();
    expect(both.cost.expenses_total).toBe(488238);
    expect(both.cost.direct_cost).toBeCloseTo(27124.33, 2);
    expect(both.cost.successful_hire_cost).toBeCloseTo(27124.33, 2);
  } finally {
    await fixture.database.query('DELETE FROM expenses WHERE id=$1', [extra.id]);
  }
});
it('plan 30/41 rounds to 73.17%; completed IS 18/31 rounds to 58.06%', async () => {
  const { body: p } = await call('overview', { vacancy_id: ids.plan, period_id: ids.feb });
  expect(p.plan).toMatchObject({ planned_total: 41, hired_total: 30, completion_percent: 73.17 });
  expect(p.kpi.plan_completion_percent).toBe(73.17);
  expect(p.kpi.time_to_hire_days).toBe(10);
  const { body: i } = await call('overview', { vacancy_id: ids.probation });
  expect(i.kpi).toMatchObject({
    is_result_passed: 18,
    is_result_completed: 31,
    is_result_passed_percent: 58.06,
    hired: 0,
  });
});
it('time metrics include transition/skip/revert/reject/hire only and pool durations before median', async () => {
  const { body: d } = await call('overview', { vacancy_id: ids.detail });
  expect(d.time_on_stage).toEqual([
    { stage: 'RESPONSES', samples: 5, avg_seconds: 6.2, median_seconds: 7 },
  ]);
  const { body: a } = await call();
  expect(a.time_on_stage.find((s: { stage: string }) => s.stage === 'OFFERS')).toMatchObject({
    samples: 20,
    avg_seconds: 410,
    median_seconds: 400,
  });
  expect(a.kpi.time_to_hire_days).toBe(10);
  expect(a.kpi.vacancy_close_time_days).toBe(10);
});
it('counts rejection dates and event counters inside UTC half-open period, not lifetime counters', async () => {
  const { body: a } = await call('rejections');
  expect(a).toMatchObject({
    total: 2,
    items: [{ rejection_reason_id: ids.reason, rejection_side: 'company', count: 2 }],
    counters: { no_show: 1, reschedule: 1, no_answer: 1 },
  });
  const { body: d } = await call('rejections', { vacancy_id: ids.detail });
  expect(d.counters).toEqual({ no_show: 2, reschedule: 1, no_answer: 1 });
  const { body: f } = await call('rejections', { vacancy_id: ids.detail, period_id: ids.feb });
  expect(f.counters.no_show).toBe(1);
});
it('period/vacancy/source/search_type filters really affect apps; current stage ignores period', async () => {
  const { body: f } = await call('overview', { period_id: ids.feb });
  expect(f.views_total).toBe(77);
  expect(reached(f, 'RESPONSES')).toBe(0);
  expect(f.kpi.hired).toBe(0);
  expect(f.current_by_stage.reduce((n: number, s: { count: number }) => n + s.count, 0)).toBe(
    11680,
  );
  const { body: c } = await call('overview', {
    vacancy_id: ids.cold,
    search_type: 'cold',
    source_id: ids.avito,
  });
  expect(reached(c, 'RESPONSES')).toBe(1);
  expect(reached(c, 'HIRED')).toBe(1);
  expect(c.kpi.hired).toBe(1);
  const { body: none } = await call('overview', { search_type: 'cold' });
  expect(reached(none, 'RESPONSES')).toBe(0);
  expect(none.kpi.hired).toBe(0);
  expect(none.current_by_stage.every((s: { count: number }) => s.count === 0)).toBe(true);
  const { body: s } = await call('overview', { source_id: ids.avito });
  expect(reached(s, 'RESPONSES')).toBe(0);
  expect(s.views_total).toBe(0);
});
it('search_type returns null aggregate values, marked unfiltered context and exact app metrics', async () => {
  const { body: d } = await call('overview', { search_type: 'inbound' });
  expect(d.views_total).toBeNull();
  expect(d.metric_context.views_total).toEqual({
    reason: 'not_applicable_for_filter',
    unfiltered_total: 113673,
    excluded_dimensions: ['search_type'],
  });
  expect(d.cost.expenses_total).toBeNull();
  expect(d.metric_context['cost.expenses_total']).toMatchObject({
    unfiltered_total: 168694,
    excluded_dimensions: ['search_type'],
  });
  expect(d.cost.direct_cost).toBeNull();
  expect(d.cost.successful_hire_cost).toBeNull();
  expect(d.metric_context['cost.direct_cost'].unfiltered_total).toBeCloseTo(9371.89, 2);
  expect(d.funnel[1].conversion_from_prev_percent).toBeNull();
  expect(d.funnel[2].conversion_from_prev_percent).toBe(6.4);
  expect(reached(d, 'RESPONSES')).toBe(11700);
  expect(d.kpi.hired).toBe(18);
  expect(d.plan.hired_total).toBe(18);
  expect(d.plan.planned_total).toBeNull();
  expect(d.kpi.plan_completion_percent).toBeNull();
  expect(d.warnings).toContainEqual({ metric: 'views_total', reason: 'not_applicable_for_filter' });
  for (const [metric, context] of Object.entries(d.metric_context))
    expect(d.warnings).toContainEqual({ metric, reason: (context as { reason: string }).reason });
});
it('source-only nulls the plan, retaining full plan; excluded dimensions preserve remaining filters', async () => {
  const { body: d } = await call('overview', { source_id: ids.hh });
  expect(d.views_total).toBe(100000);
  expect(d.cost.expenses_total).toBe(168694);
  expect(d.cost.direct_cost).toBeCloseTo(9371.89, 2);
  expect(d.plan.planned_total).toBeNull();
  expect(d.metric_context['plan.planned_total']).toEqual({
    reason: 'not_applicable_for_filter',
    unfiltered_total: 41,
    excluded_dimensions: ['source_id'],
  });
  const { body: both } = await call('overview', { source_id: ids.hh, search_type: 'inbound' });
  expect(both.metric_context.views_total).toMatchObject({
    unfiltered_total: 100000,
    excluded_dimensions: ['search_type'],
  });
  expect(both.metric_context['plan.planned_total'].excluded_dimensions).toEqual([
    'source_id',
    'search_type',
  ]);
});
it('manager query department is overridden, context does not leak other departments or global expenses', async () => {
  const requestDept = async (query: string, role = 'manager') => {
    const r = await fetch(`${base}/api/analytics/overview?period_id=${ids.period}&${query}`, {
      headers: { Authorization: `Bearer ${tokens[role]}` },
    });
    expect(r.status).toBe(200);
    return r.json();
  };
  const ignored = await requestDept('department_id=invalid-user-supplied-value');
  expect(ignored.filters.department_id).toBe(ids.office);
  const scoped = await requestDept(`department_id=${ids.warehouse}`);
  expect(scoped.filters.department_id).toBe(ids.office);
  expect(scoped.views_total).toBe(113673);
  expect(scoped.cost.expenses_total).toBe(168694);
  expect(scoped.kpi.reopen_share_percent).toBe(50);
  const context = await requestDept(`department_id=${ids.warehouse}&search_type=inbound`);
  expect(context.metric_context.views_total.unfiltered_total).toBe(113673);
  expect(context.metric_context['cost.expenses_total'].unfiltered_total).toBe(168694);
  const { body: foreign } = await call('overview', { vacancy_id: ids.cold }, 'manager');
  expect(foreign.kpi.hired).toBe(0);
  expect(foreign.views_total).toBe(0);
  await fixture.database.query('UPDATE users SET department_id=NULL WHERE id=$1', [users.manager]);
  try {
    const empty = await requestDept(`department_id=${ids.warehouse}`);
    expect(empty.views_total).toBe(0);
    expect(empty.cost.expenses_total).toBe(0);
    expect(empty.filters.empty_scope).toBe(true);
  } finally {
    await fixture.database.query('UPDATE users SET department_id=$1 WHERE id=$2', [
      ids.office,
      users.manager,
    ]);
  }
});
it('zero denominators return null warnings; no cross-currency addition', async () => {
  const { body: empty } = await call('overview', { vacancy_id: ids.reopen });
  expect(empty.views_total).toBe(0);
  expect(empty.cost.direct_cost).toBeNull();
  expect(empty.warnings).toContainEqual({ metric: 'cost.direct_cost', reason: 'zero_denominator' });
  expect(empty.kpi.is_result_passed_percent).toBeNull();
  const [expense] = await fixture.database.query<{ id: string }[]>(
    "INSERT INTO expenses(vacancy_id,period_id,category,amount,currency,created_by) VALUES($1,$2,'other',5,'USD',$3) RETURNING id",
    [ids.vacancy, ids.period, users.hr],
  );
  try {
    const { body: d } = await call();
    expect(d.cost.expenses_total).toBeNull();
    expect(d.metric_context['cost.expenses_total'].reason).toBe('mixed_currencies');
    expect(d.cost.direct_cost).toBeNull();
  } finally {
    await fixture.database.query('DELETE FROM expenses WHERE id=$1', [expense.id]);
  }
});
it('requires valid period, rejects interviewer on every endpoint, allows admin', async () => {
  const missing = await fetch(`${base}/api/analytics/overview`, {
    headers: { Authorization: `Bearer ${tokens.hr}` },
  });
  expect(missing.status).toBe(400);
  expect((await call('overview', { period_id: 'bad' })).status).toBe(400);
  expect((await call('overview', { period_id: randomUUID() })).status).toBe(404);
  expect((await call('overview', { search_type: 'bad' })).status).toBe(400);
  expect((await call('overview', { department_id: 'bad' })).status).toBe(400);
  for (const path of ['overview', 'funnel', 'rejections', 'sources', 'export'])
    expect((await call(path, {}, 'interviewer')).status).toBe(403);
  expect((await call('overview', {}, 'admin')).status).toBe(200);
  expect((await call('overview', {}, 'anonymous')).status).toBe(401);
});
it('dedicated endpoints match overview and CSV has all tables, headers and safe labels', async () => {
  const { body: d } = await call();
  expect((await call('funnel')).body.funnel).toEqual(d.funnel);
  expect((await call('sources')).body.sources).toEqual(d.sources);
  const r = await call('export');
  expect(r.status).toBe(200);
  expect(r.headers.get('content-type')).toContain('text/csv');
  expect(r.headers.get('content-disposition')).toContain(ids.period);
  const rows = parse(r.body, { columns: true, bom: true }) as Record<string, string>[];
  expect(new Set(rows.map((r) => r.table))).toEqual(
    new Set(['funnel', 'rejections', 'sources', 'plan']),
  );
  expect(rows[0]).toHaveProperty('conversion_from_prev_percent');
  expect(rows.find((r) => r.table === 'sources')!.name).toBe("'=HYPERLINK(1)");
  const filtered = await call('export', { search_type: 'inbound' });
  const partial = parse(filtered.body, { columns: true, bom: true }) as Record<string, string>[];
  expect(partial[0]).toMatchObject({
    table: 'funnel',
    stage: 'VIEWS',
    count: '',
    reason: 'not_applicable_for_filter',
    unfiltered_total: '113673',
    excluded_dimensions: 'search_type',
  });
});

it('cumulative reach counts skipped analytic stages and future exits never enter facts', async () => {
  const cold = (await call('overview', { vacancy_id: ids.cold })).body;
  expect(cold.funnel.slice(1).map((s: { reached: number }) => s.reached)).toEqual([1, 1, 1, 1, 1]);
  expect(
    cold.funnel
      .slice(2)
      .every(
        (s: { conversion_from_prev_percent: number }) => s.conversion_from_prev_percent <= 100,
      ),
  ).toBe(true);
  const period = randomUUID();
  await fixture.database.query(
    `INSERT INTO reporting_periods(id,code,name,type,start_date,end_date)
    VALUES($1,'future_exit_test','Future exit','year',date_trunc('year',CURRENT_DATE)::date,(date_trunc('year',CURRENT_DATE)+interval '2 years')::date)`,
    [period],
  );
  const [a] = await fixture.database.query(
    "SELECT * FROM applications WHERE vacancy_id=$1 AND status='hired'",
    [ids.cold],
  );
  try {
    await fixture.database.query(
      "UPDATE applications SET exit_date=CURRENT_DATE+1,is_result='passed',is_completed_at=CURRENT_DATE+1 WHERE id=$1",
      [a.id],
    );
    await fixture.database.query(
      "INSERT INTO stage_events(application_id,event_type,to_stage_id,occurred_at) VALUES($1,'hire',$2,now())",
      [a.id, a.current_stage_id],
    );
    const future = (await call('overview', { vacancy_id: ids.cold, period_id: period })).body;
    expect(future.kpi.hired).toBe(0);
    expect(future.cost.hired).toBe(0);
    expect(future.cost.direct_cost).toBeNull();
    expect(future.cost.successful_hire_cost).toBeNull();
    expect(future.kpi.time_to_hire_days).toBeNull();
    expect(reached(future, 'HIRED')).toBe(0);
    expect(future.sources.every((s: { hired: number }) => s.hired === 0)).toBe(true);
    await fixture.database.query('UPDATE applications SET exit_date=CURRENT_DATE WHERE id=$1', [
      a.id,
    ]);
    const today = (await call('overview', { vacancy_id: ids.cold, period_id: period })).body;
    expect(today.kpi.hired).toBe(1);
    expect(reached(today, 'HIRED')).toBe(1);
  } finally {
    await fixture.database.query(
      'UPDATE applications SET exit_date=$2,is_result=$3,is_completed_at=$4 WHERE id=$1',
      [a.id, a.exit_date, a.is_result, a.is_completed_at],
    );
    await fixture.database.query('DELETE FROM reporting_periods WHERE id=$1', [period]);
  }
});

it.each([
  ['2026-01-15', 0],
  ['2026-01-16', 1],
  ['2026-01-14', 0],
])('time to hire uses non-negative calendar days: exit %s → %i', async (exitDate, expected) => {
  const [original] = await fixture.database.query(
    "SELECT id, applied_at, exit_date FROM applications WHERE vacancy_id=$1 AND status='hired'",
    [ids.cold],
  );
  try {
    await fixture.database.query(
      "UPDATE applications SET applied_at='2026-01-15T23:30:00Z',exit_date=$2 WHERE id=$1",
      [original.id, exitDate],
    );
    const { status, body } = await call('overview', { vacancy_id: ids.cold });
    expect(status).toBe(200);
    expect(body.kpi.hired).toBe(1);
    expect(body.kpi.time_to_hire_days).toBe(expected);
  } finally {
    await fixture.database.query('UPDATE applications SET applied_at=$2,exit_date=$3 WHERE id=$1', [
      original.id,
      original.applied_at,
      original.exit_date,
    ]);
  }
});
