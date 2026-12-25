import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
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
let fixture: Awaited<ReturnType<typeof startTestDatabase>>;
let app: INestApplication;
let base: string;
let candidate: string;
let otherCandidate: string;
let vacancy: string;
let foreignVacancy: string;
let companyReason: string;
let candidateReason: string;
let anyReason: string;
let source: string;
let stages: { id: string; order: number }[];
const tokens: Record<string, string> = {};
const users: Record<string, string> = {};
beforeAll(async () => {
  fixture = await startTestDatabase();
  for (const role of ['admin', 'hr', 'manager', 'interviewer']) {
    const user = await fixture.database.getRepository(User).save({
      name: role,
      email: `${role}@example.test`,
      role,
      password_hash: 'not-used-in-token-tests',
    });
    users[role] = user.id;
  }
  await fixture.database.transaction(async (m) => {
    await seedDictionaries(m);
    await seedCandidates(m);
    await seedVacancies(m);
  });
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
  const candidates = await fixture.database.query('SELECT id FROM candidates ORDER BY full_name');
  candidate = candidates[0].id;
  otherCandidate = candidates[1].id;
  vacancy = demoVacancyIds[0];
  foreignVacancy = demoVacancyIds[1];
  stages = await fixture.database.query(
    'SELECT id,"order" FROM vacancy_stages WHERE vacancy_id=$1 ORDER BY "order"',
    [vacancy],
  );
  await fixture.database.query(
    'UPDATE vacancy_stages SET is_optional=("order"=2) WHERE vacancy_id=$1',
    [vacancy],
  );
  const reasons = await fixture.database.query('SELECT id,side FROM reject_reasons');
  companyReason = reasons.find((r: { side: string }) => r.side === 'company').id;
  candidateReason = reasons.find((r: { side: string }) => r.side === 'candidate').id;
  anyReason = reasons.find((r: { side: string }) => r.side === 'any').id;
  source = (await fixture.database.query("SELECT id FROM sources WHERE code='hh'"))[0].id;
});
beforeEach(async () => {
  await fixture.database.query('TRUNCATE applications,comments CASCADE');
  await fixture.database.query("UPDATE vacancies SET status='active_search' WHERE id=$1", [
    vacancy,
  ]);
  await fixture.database.query('UPDATE vacancy_stages SET is_active=true WHERE vacancy_id=$1', [
    vacancy,
  ]);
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
const create = (fields: Record<string, unknown> = {}) =>
  call('/applications', 'POST', {
    candidate_id: candidate,
    vacancy_id: vacancy,
    search_type: 'inbound',
    ...fields,
  });
const action = (id: string, type: string, body: unknown, role = 'hr') =>
  call(`/applications/${id}/${type}`, 'POST', body, role);
const events = (id: string) =>
  fixture.database.query(
    'SELECT * FROM stage_events WHERE application_id=$1 ORDER BY occurred_at,id',
    [id],
  );
const ageEntry = (id: string) =>
  fixture.database.query(
    "UPDATE stage_events SET occurred_at=clock_timestamp()-interval '120 seconds' WHERE application_id=$1 AND event_type='enter'",
    [id],
  );
it('creates first active stage and enter; reports existing active without blocking duplicates', async () => {
  const first = await create({ source_id: source, source_detail: 'Форма' });
  expect(first.status).toBe(201);
  expect(first.body).toMatchObject({
    current_stage_id: stages[0].id,
    status: 'active',
    existing_active: [],
    source_id: source,
  });
  expect((await events(first.body.id))[0]).toMatchObject({
    event_type: 'enter',
    from_stage_id: null,
    to_stage_id: stages[0].id,
    duration_on_prev_stage_seconds: null,
  });
  const second = await create();
  expect(second.status).toBe(201);
  expect(second.body.existing_active.map((a: { id: string }) => a.id)).toEqual([first.body.id]);
  expect((await call(`/applications/${first.body.id}`)).body.id).toBe(first.body.id);
  await expect(
    fixture.database.query('UPDATE applications SET current_stage_id=NULL WHERE id=$1', [
      first.body.id,
    ]),
  ).rejects.toThrow();
});
it('accepts paused, rejects closed and missing/empty-stage vacancies and invalid references', async () => {
  expect((await create({ vacancy_id: foreignVacancy })).status).toBe(201);
  expect((await create({ vacancy_id: demoVacancyIds[2] })).status).toBe(400);
  for (const fields of [
    { vacancy_id: randomUUID() },
    { candidate_id: randomUUID() },
    { source_id: randomUUID() },
    { search_type: null },
    { search_type: 'invalid' },
  ])
    expect((await create(fields)).status).toBe(400);
  await fixture.database.query('UPDATE vacancy_stages SET is_active=false WHERE vacancy_id=$1', [
    vacancy,
  ]);
  expect((await create()).status).toBe(400);
});
it('transition measures elapsed time and incidental events do not reset it', async () => {
  const { body: a } = await create();
  await ageEntry(a.id);
  await action(a.id, 'event', { type: 'no_show' });
  const result = await action(a.id, 'transition', { to_stage_id: stages[1].id });
  expect(result.status).toBe(200);
  const history = await events(a.id);
  expect(history[2]).toMatchObject({
    event_type: 'transition',
    from_stage_id: stages[0].id,
    to_stage_id: stages[1].id,
  });
  expect(history[2].duration_on_prev_stage_seconds).toBeGreaterThanOrEqual(120);
  expect(history[1].duration_on_prev_stage_seconds).toBeNull();
  expect((await action(a.id, 'transition', { to_stage_id: stages[0].id })).status).toBe(400);
});
it('skips only optional active stages; rejects foreign/inactive targets; revert needs comment', async () => {
  const { body: a } = await create();
  expect((await action(a.id, 'transition', { to_stage_id: stages[3].id })).status).toBe(400);
  expect((await action(a.id, 'transition', { to_stage_id: stages[2].id })).status).toBe(200);
  expect((await events(a.id))[1].event_type).toBe('skip');
  expect((await action(a.id, 'revert', { to_stage_id: stages[0].id })).status).toBe(400);
  expect((await action(a.id, 'revert', { to_stage_id: stages[0].id, comment: '  ' })).status).toBe(
    400,
  );
  expect(
    (await action(a.id, 'revert', { to_stage_id: stages[0].id, comment: 'Повторный звонок' }))
      .status,
  ).toBe(200);
  expect((await events(a.id))[2]).toMatchObject({
    event_type: 'revert',
    to_stage_id: stages[0].id,
  });
  // Re-entry supersedes the older enter event for the same stage.
  await ageEntry(a.id);
  await action(a.id, 'transition', { to_stage_id: stages[1].id });
  expect((await events(a.id)).at(-1).duration_on_prev_stage_seconds).toBeLessThan(30);
  const [foreign] = await fixture.database.query(
    'SELECT id FROM vacancy_stages WHERE vacancy_id=$1 LIMIT 1',
    [foreignVacancy],
  );
  expect((await action(a.id, 'transition', { to_stage_id: foreign.id })).status).toBe(400);
  await fixture.database.query('UPDATE vacancy_stages SET is_active=false WHERE id=$1', [
    stages[2].id,
  ]);
  expect((await action(a.id, 'transition', { to_stage_id: stages[2].id })).status).toBe(400);
});
it('reject validates side/reason, records duration and closes atomically; repeated reject conflicts', async () => {
  const { body: a } = await create();
  await ageEntry(a.id);
  for (const dto of [
    { rejection_side: 'company' },
    { rejection_side: 'company', rejection_reason_id: candidateReason },
    { rejection_side: 'company', rejection_reason_id: randomUUID() },
  ])
    expect((await action(a.id, 'reject', dto)).status).toBe(400);
  const rejected = await action(a.id, 'reject', {
    rejection_side: 'company',
    rejection_reason_id: companyReason,
    comment: 'Нет опыта',
  });
  expect(rejected.status).toBe(200);
  expect(rejected.body).toMatchObject({
    status: 'rejected',
    rejection_side: 'company',
    rejection_reason_id: companyReason,
  });
  expect(rejected.body.closed_at).toBeTruthy();
  const e = (await events(a.id)).at(-1);
  expect(e).toMatchObject({
    event_type: 'reject',
    from_stage_id: stages[0].id,
    to_stage_id: null,
    reason_id: companyReason,
  });
  expect(e.duration_on_prev_stage_seconds).toBeGreaterThanOrEqual(120);
  expect(
    (
      await action(a.id, 'reject', {
        rejection_side: 'company',
        rejection_reason_id: companyReason,
      })
    ).status,
  ).toBe(409);
  expect(await events(a.id)).toHaveLength(2);
  const { body: b } = await create();
  expect(
    (await action(b.id, 'reject', { rejection_side: 'candidate', rejection_reason_id: anyReason }))
      .status,
  ).toBe(200);
});
it('increments counters independently without changing stage/status and blocks terminal records', async () => {
  const { body: a } = await create();
  for (const type of ['no_show', 'reschedule', 'no_answer'])
    expect((await action(a.id, 'event', { type })).status).toBe(200);
  const current = (await call(`/applications/${a.id}`)).body;
  expect(current).toMatchObject({
    status: 'active',
    current_stage_id: stages[0].id,
    no_show_count: 1,
    reschedule_count: 1,
    no_answer_count: 1,
  });
  for (const e of (await events(a.id)).slice(1))
    expect(e).toMatchObject({
      from_stage_id: stages[0].id,
      to_stage_id: stages[0].id,
      duration_on_prev_stage_seconds: null,
    });
  await action(a.id, 'reject', { rejection_side: 'company', rejection_reason_id: companyReason });
  for (const [type, body] of [
    ['event', { type: 'no_show' }],
    ['offer', {}],
    ['hire', { exit_date: '2026-12-01' }],
    ['transition', { to_stage_id: stages[1].id }],
    ['revert', { to_stage_id: stages[0].id, comment: 'Нет' }],
  ] as const)
    expect((await action(a.id, type, body)).status).toBe(409);
});
it('offer decisions validate decline reason and persist accepted fields with meta', async () => {
  const { body: a } = await create();
  expect((await action(a.id, 'offer', { offer_decision: 'declined' })).status).toBe(400);
  const declined = await action(a.id, 'offer', {
    offer_decision: 'declined',
    offer_declined_reason: 'Другой оффер',
  });
  expect(declined.status).toBe(200);
  const accepted = await action(a.id, 'offer', {
    offer_decision: 'accepted',
    offer_sent_at: '2026-11-01T10:00:00Z',
  });
  expect(accepted.body).toMatchObject({
    offer_decision: 'accepted',
    offer_declined_reason: null,
    offer_sent_at: '2026-11-01T10:00:00.000Z',
    status: 'active',
  });
  expect((await events(a.id)).at(-1).meta.offer_decision).toBe('accepted');
  await action(a.id, 'offer', {
    offer_decision: 'declined',
    offer_declined_reason: 'Новая причина',
  });
  const history = (await call(`/applications/${a.id}/timeline`)).body;
  expect(
    history.find((e: { offer_decision?: string }) => e.offer_decision === 'accepted')
      .offer_declined_reason,
  ).toBeNull();
});
it('hire records duration, moves to HIRED, uses UTC midnight even for future exit; IS requires hired', async () => {
  const { body: a } = await create();
  await ageEntry(a.id);
  expect((await action(a.id, 'is-result', { is_result: 'passed' })).status).toBe(409);
  expect((await action(a.id, 'hire', {})).status).toBe(400);
  expect((await action(a.id, 'hire', { exit_date: '2026-02-31' })).status).toBe(400);
  const hired = await action(a.id, 'hire', { exit_date: '2099-01-02' });
  expect(hired.status).toBe(200);
  const [target] = await fixture.database.query(
    'SELECT id FROM vacancy_stages WHERE vacancy_id=$1 AND maps_to_analytic_stage=\'HIRED\' AND is_active ORDER BY "order" LIMIT 1',
    [vacancy],
  );
  expect(hired.body).toMatchObject({
    status: 'hired',
    current_stage_id: target.id,
    exit_date: '2099-01-02',
    closed_at: '2099-01-02T00:00:00.000Z',
    is_result: 'pending',
  });
  expect((await call(`/applications/${a.id}`)).body.exit_date).toBe('2099-01-02');
  const event = (await events(a.id)).at(-1);
  expect(event).toMatchObject({
    event_type: 'hire',
    from_stage_id: stages[0].id,
    to_stage_id: target.id,
    meta: { exit_date: '2099-01-02' },
  });
  expect(event.duration_on_prev_stage_seconds).toBeGreaterThanOrEqual(120);
  expect((await action(a.id, 'hire', { exit_date: '2099-01-02' })).status).toBe(409);
  expect(
    (await action(a.id, 'is-result', { is_result: 'passed', is_completed_at: '2099-04-02' })).body,
  ).toMatchObject({ is_result: 'passed', is_completed_at: '2099-04-02' });
  expect((await events(a.id)).at(-1).event_type).toBe('is_result');
});
it('hire keeps current stage when there is no active HIRED stage', async () => {
  const { body: a } = await create();
  await fixture.database.query(
    "UPDATE vacancy_stages SET is_active=false WHERE vacancy_id=$1 AND maps_to_analytic_stage='HIRED'",
    [vacancy],
  );
  expect((await action(a.id, 'hire', { exit_date: '2026-12-24' })).body.current_stage_id).toBe(
    stages[0].id,
  );
  expect((await events(a.id)).at(-1).duration_on_prev_stage_seconds).toBeGreaterThanOrEqual(0);
});
it('list supports all filters/pagination and manager is scoped for every read path', async () => {
  const { body: a } = await create();
  const { body: b } = await create({
    candidate_id: otherCandidate,
    vacancy_id: foreignVacancy,
    search_type: 'cold',
  });
  await action(b.id, 'reject', { rejection_side: 'company', rejection_reason_id: companyReason });
  for (const q of [
    `candidate_id=${candidate}`,
    `vacancy_id=${vacancy}`,
    `stage_id=${stages[0].id}`,
    'status=active',
    'search_type=inbound',
  ])
    expect((await call(`/applications?${q}`)).body.items.map((x: { id: string }) => x.id)).toEqual([
      a.id,
    ]);
  expect((await call('/applications?page=2&limit=1')).body).toMatchObject({
    total: 2,
    page: 2,
    limit: 1,
  });
  expect((await call('/applications?limit=101')).status).toBe(400);
  expect((await call('/applications', 'GET', undefined, 'manager')).body.total).toBe(1);
  expect(
    (await call(`/applications?vacancy_id=${foreignVacancy}`, 'GET', undefined, 'manager')).body
      .total,
  ).toBe(0);
  for (const suffix of ['', '/timeline']) {
    expect((await call(`/applications/${a.id}${suffix}`, 'GET', undefined, 'manager')).status).toBe(
      200,
    );
    expect((await call(`/applications/${b.id}${suffix}`, 'GET', undefined, 'manager')).status).toBe(
      403,
    );
    expect(
      (await call(`/applications/${a.id}${suffix}`, 'GET', undefined, 'interviewer')).status,
    ).toBe(403);
  }
  expect((await call('/applications', 'GET', undefined, 'anonymous')).status).toBe(401);
  expect((await call('/applications', 'GET', undefined, 'interviewer')).status).toBe(403);
});
it('all funnel writes require admin/hr and no DELETE endpoint exists', async () => {
  const { body: a } = await create();
  for (const role of ['manager', 'interviewer']) {
    expect(
      (
        await call(
          '/applications',
          'POST',
          { candidate_id: candidate, vacancy_id: vacancy, search_type: 'inbound' },
          role,
        )
      ).status,
    ).toBe(403);
    for (const [type, body] of [
      ['transition', { to_stage_id: stages[1].id }],
      ['revert', { to_stage_id: stages[0].id, comment: 'Причина' }],
      ['reject', { rejection_side: 'company', rejection_reason_id: companyReason }],
      ['event', { type: 'no_show' }],
      ['offer', {}],
      ['hire', { exit_date: '2026-12-24' }],
      ['is-result', { is_result: 'passed' }],
    ] as const)
      expect((await action(a.id, type, body, role)).status).toBe(403);
  }
  expect((await action(a.id, 'event', { type: 'no_answer' }, 'admin')).status).toBe(200);
  expect((await call(`/applications/${a.id}`, 'DELETE')).status).toBe(404);
});
it('blocks stage deletion for current and historical references, allows unused stages', async () => {
  const { body: a } = await create();
  const remove = (id: string) => call(`/vacancies/${vacancy}/stages/${id}`, 'DELETE');
  expect((await remove(stages[0].id)).status).toBe(409);
  await action(a.id, 'transition', { to_stage_id: stages[1].id });
  expect((await remove(stages[0].id)).status).toBe(409);
  expect((await remove(stages[1].id)).status).toBe(409);
  await expect(
    fixture.database.query('DELETE FROM vacancy_stages WHERE id=$1', [stages[0].id]),
  ).rejects.toThrow();
  const extra = await call(`/vacancies/${vacancy}/stages`, 'POST', {
    code: 'unused',
    name: 'Неиспользуемый',
    order: 100,
    maps_to_analytic_stage: 'INTERVIEWS',
  });
  expect((await remove(extra.body.id)).status).toBe(200);
});
it('comments validate target, enforce department and internal visibility; timeline merges chronologically', async () => {
  const { body: a } = await create();
  const { body: b } = await create({ candidate_id: otherCandidate, vacancy_id: foreignVacancy });
  const post = (type: string, id: string, text: string, role = 'hr', is_internal = true) =>
    call('/comments', 'POST', { entity_type: type, entity_id: id, text, is_internal }, role);
  expect(
    (await post('application', a.id, '  Внутренний комментарий  ', 'manager', false)).body,
  ).toMatchObject({ text: 'Внутренний комментарий', is_internal: true });
  expect((await post('candidate', candidate, 'Общая заметка кандидата', 'manager')).status).toBe(
    201,
  );
  await post('application', b.id, 'Чужая история');
  for (const [type, id] of [
    ['application', b.id],
    ['vacancy', foreignVacancy],
    ['candidate', otherCandidate],
  ]) {
    expect((await post(type, id, 'Нет доступа', 'manager')).status).toBe(403);
    expect(
      (await call(`/comments?entity_type=${type}&entity_id=${id}`, 'GET', undefined, 'manager'))
        .status,
    ).toBe(403);
  }
  expect((await post('application', a.id, 'Нет доступа', 'interviewer')).status).toBe(403);
  expect(
    (
      await call(
        `/comments?entity_type=application&entity_id=${a.id}`,
        'GET',
        undefined,
        'interviewer',
      )
    ).status,
  ).toBe(403);
  expect((await post('vacancy', vacancy, 'Внешний', 'hr', false)).body.is_internal).toBe(false);
  expect((await post('candidate', randomUUID(), 'Нет цели')).status).toBe(404);
  expect((await post('application', a.id, '   ')).status).toBe(400);
  const timeline = (await call(`/applications/${a.id}/timeline`)).body;
  expect(timeline.map((r: { kind: string }) => r.kind)).toEqual(['event', 'comment', 'comment']);
  const times = timeline.map((r: { occurred_at: string }) => new Date(r.occurred_at).getTime());
  expect(times).toEqual([...times].sort((a, b) => a - b));
  expect(timeline.some((r: { text?: string }) => r.text === 'Чужая история')).toBe(false);
});
it('serializes competing transitions/rejections and increments without lost updates', async () => {
  const { body: a } = await create();
  const results = await Promise.all([
    action(a.id, 'transition', { to_stage_id: stages[1].id }),
    action(a.id, 'transition', { to_stage_id: stages[1].id }),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
  expect(await events(a.id)).toHaveLength(2);
  const counters = await Promise.all(
    Array.from({ length: 5 }, () => action(a.id, 'event', { type: 'no_show' })),
  );
  expect(counters.every((r) => r.status === 200)).toBe(true);
  expect((await call(`/applications/${a.id}`)).body.no_show_count).toBe(5);
  const rejected = await Promise.all(
    Array.from({ length: 2 }, () =>
      action(a.id, 'reject', { rejection_side: 'company', rejection_reason_id: companyReason }),
    ),
  );
  expect(rejected.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(
    (await events(a.id)).filter((e: { event_type: string }) => e.event_type === 'reject'),
  ).toHaveLength(1);
});
it('seed creates eight histories and is idempotent without overwriting user changes', async () => {
  await fixture.database.transaction(seedApplications);
  const [row] = await fixture.database.query('SELECT id FROM applications ORDER BY id');
  expect((await fixture.database.query('SELECT count(*)::int AS n FROM applications'))[0].n).toBe(
    8,
  );
  await fixture.database.query("UPDATE applications SET source_detail='Edited' WHERE id=$1", [
    row.id,
  ]);
  await fixture.database.query(
    "UPDATE stage_events SET comment='Edited event' WHERE application_id=$1",
    [row.id],
  );
  const snapshot = async () =>
    Promise.all(
      ['applications', 'stage_events'].map((t) =>
        fixture.database.query(`SELECT * FROM ${t} ORDER BY id`),
      ),
    );
  const before = await snapshot();
  await fixture.database.transaction(seedApplications);
  expect(await snapshot()).toEqual(before);
  const terminal = await fixture.database.query(
    "SELECT duration_on_prev_stage_seconds FROM stage_events WHERE event_type IN ('reject','hire')",
  );
  expect(terminal).toHaveLength(6);
  expect(
    terminal.every(
      (e: { duration_on_prev_stage_seconds: number }) => e.duration_on_prev_stage_seconds > 0,
    ),
  ).toBe(true);
});
it('migration reverts and reapplies preserving vacancies, candidates and users', async () => {
  // Intake migration is newer than the migration checked below.
  // Privacy/audit is newer than the migration checked below.
  await fixture.database.undoLastMigration();
  await fixture.database.undoLastMigration();
  await fixture.database.undoLastMigration();
  expect(
    (
      await fixture.database.query(
        "SELECT to_regclass('applications') AS a,to_regclass('stage_events') AS e,to_regclass('comments') AS c,to_regclass('vacancies') AS v",
      )
    )[0],
  ).toEqual({ a: null, e: null, c: null, v: 'vacancies' });
  await fixture.database.runMigrations();
  await fixture.database.transaction(seedApplications);
  expect((await fixture.database.query('SELECT count(*)::int AS n FROM applications'))[0].n).toBe(
    8,
  );
});

it('offer advances to OFFERS, keeps duration, and timeline explains decisions and rejection', async () => {
  const { body: a } = await create();
  await ageEntry(a.id);
  const offered = await action(a.id, 'offer', {
    offer_decision: 'declined',
    offer_declined_reason: 'Другой оффер',
  });
  expect(offered.status).toBe(200);
  const [stage] = await fixture.database.query(
    'SELECT id FROM vacancy_stages WHERE vacancy_id=$1 AND maps_to_analytic_stage=\'OFFERS\' ORDER BY "order" LIMIT 1',
    [vacancy],
  );
  expect(offered.body.current_stage_id).toBe(stage.id);
  let timeline = (await call(`/applications/${a.id}/timeline`)).body;
  expect(timeline.at(-1)).toMatchObject({
    event_type: 'offer',
    from_stage_id: stages[0].id,
    to_stage_id: stage.id,
    offer_decision: 'declined',
    offer_declined_reason: 'Другой оффер',
  });
  expect(timeline.at(-1).duration_on_prev_stage_seconds).toBeGreaterThan(0);
  await action(a.id, 'reject', {
    rejection_side: 'company',
    rejection_reason_id: companyReason,
    comment: 'Не совпал опыт',
  });
  timeline = (await call(`/applications/${a.id}/timeline`)).body;
  expect(timeline.at(-1)).toMatchObject({ rejection_side: 'company', comment: 'Не совпал опыт' });
  expect(timeline.at(-1).reason_name).toBeTruthy();
});
