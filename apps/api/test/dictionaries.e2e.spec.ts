import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, afterAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { compiled, startTestDatabase } from './dictionaries-test-db';

const { Test } = compiled('@nestjs/testing') as typeof import('@nestjs/testing');
const { DataSource } = compiled('typeorm') as typeof import('typeorm');
const { JwtService } = compiled('@nestjs/jwt') as typeof import('@nestjs/jwt');
const { AppModule } = compiled('../dist/app.module.js');
const { User } = compiled('../dist/users/user.entity.js');
const { PasswordService } = compiled('../dist/auth/password.service.js');
let fixture: Awaited<ReturnType<typeof startTestDatabase>>;
let app: INestApplication;
let base: string;
const tokens: Record<string, string> = {};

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
  const password_hash = await new PasswordService().hash('Test-password-for-dictionaries');
  for (const role of ['admin', 'hr', 'manager', 'interviewer']) {
    const user = await fixture.database
      .getRepository(User)
      .save({ name: role, email: `${role}@example.test`, role, password_hash });
    tokens[role] = await app.get(JwtService).signAsync({ sub: user.id });
  }
});

beforeEach(async () => {
  await fixture.database.query('TRUNCATE sources, reject_reasons, tags, reporting_periods CASCADE');
});
afterAll(async () => {
  await app?.close();
  await fixture?.stop();
});

async function call(path: string, method = 'GET', body?: unknown, role = 'admin') {
  const response = await fetch(`${base}/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(tokens[role] ? { Authorization: `Bearer ${tokens[role]}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

const dictionaries = [
  { path: '/sources', table: 'sources', value: { code: 'test_source', name: 'Source' } },
  {
    path: '/reject-reasons',
    table: 'reject_reasons',
    value: { code: 'test_reason', name: 'Reason', side: 'company' },
  },
  { path: '/tags', table: 'tags', value: { name: 'Tag' } },
  {
    path: '/reporting-periods',
    table: 'reporting_periods',
    value: {
      code: 'test_period',
      name: 'Period',
      type: 'month',
      start_date: '2030-01-01',
      end_date: '2030-02-01',
    },
  },
];

for (const dictionary of dictionaries) {
  describe(dictionary.path, () => {
    it('creates, reads, updates and soft-deletes without removing the row', async () => {
      const created = await call(dictionary.path, 'POST', dictionary.value, 'hr');
      expect(created.status).toBe(201);
      const id = created.body.id;
      expect(created.body.is_active).toBe(true);
      const list = await call(dictionary.path);
      expect(list.status).toBe(200);
      expect(Object.keys(list.body).sort()).toEqual(['items', 'total', 'page', 'limit'].sort());
      expect(list.body.total).toBe(1);
      const updated = await call(`${dictionary.path}/${id}`, 'PATCH', { name: '  Updated  ' });
      expect(updated.status).toBe(200);
      expect(updated.body.name).toBe('Updated');
      expect((await call(`${dictionary.path}/${id}`, 'DELETE')).status).toBe(200);
      const rows = await fixture.database.query(
        `SELECT is_active FROM ${dictionary.table} WHERE id = $1`,
        [id],
      );
      expect(rows).toEqual([{ is_active: false }]);
      expect((await call(`${dictionary.path}?is_active=true`)).body.total).toBe(0);
      expect((await call(`${dictionary.path}?is_active=false`)).body.total).toBe(1);
      expect((await call(`${dictionary.path}/${id}`, 'PATCH', { is_active: true })).status).toBe(
        200,
      );
    });

    it('rejects duplicate code/name on POST and PATCH with 409', async () => {
      await call(dictionary.path, 'POST', dictionary.value);
      expect((await call(dictionary.path, 'POST', dictionary.value)).status).toBe(409);
      const second = await call(dictionary.path, 'POST', {
        ...dictionary.value,
        name: 'Second',
        ...('code' in dictionary.value ? { code: 'second_code' } : {}),
        ...(dictionary.table === 'reporting_periods'
          ? { start_date: '2031-01-01', end_date: '2031-02-01' }
          : {}),
      });
      const change =
        dictionary.table === 'tags'
          ? { name: dictionary.value.name }
          : { code: dictionary.value.code };
      expect((await call(`${dictionary.path}/${second.body.id}`, 'PATCH', change)).status).toBe(
        409,
      );
    });

    it('allows interviewer/manager to read but not create, update or deactivate', async () => {
      const record = await call(dictionary.path, 'POST', dictionary.value);
      for (const role of ['interviewer', 'manager']) {
        expect((await call(dictionary.path, 'GET', undefined, role)).status).toBe(200);
        expect((await call(dictionary.path, 'POST', dictionary.value, role)).status).toBe(403);
        expect(
          (await call(`${dictionary.path}/${record.body.id}`, 'PATCH', { name: 'Denied' }, role))
            .status,
        ).toBe(403);
        expect(
          (await call(`${dictionary.path}/${record.body.id}`, 'DELETE', undefined, role)).status,
        ).toBe(403);
      }
      expect((await call(dictionary.path, 'GET', undefined, 'anonymous')).status).toBe(401);
    });

    it('validates names, nulls, pagination and UUIDs', async () => {
      expect(
        (await call(dictionary.path, 'POST', { ...dictionary.value, name: '  ' })).status,
      ).toBe(400);
      expect(
        (await call(dictionary.path, 'POST', { ...dictionary.value, is_active: null })).status,
      ).toBe(400);
      expect((await call(`${dictionary.path}?page=0`)).status).toBe(400);
      expect((await call(`${dictionary.path}?limit=101`)).status).toBe(400);
      expect((await call(`${dictionary.path}?is_active=invalid`)).status).toBe(400);
      expect((await call(`${dictionary.path}/bad-id`, 'DELETE')).status).toBe(400);
      expect(
        (await call(`${dictionary.path}/${randomUUID()}`, 'PATCH', { name: 'Missing' })).status,
      ).toBe(404);
      const record = await call(dictionary.path, 'POST', dictionary.value);
      expect(
        (await call(`${dictionary.path}/${record.body.id}`, 'PATCH', { name: null })).status,
      ).toBe(400);
    });
  });
}

it('filters/searches/paginates without treating wildcard characters as patterns', async () => {
  await call('/sources', 'POST', { code: 'first', name: '100% literal', sort_order: 2 });
  await call('/sources', 'POST', { code: 'second', name: 'Other', sort_order: 1 });
  const result = await call('/sources?page=2&limit=1');
  expect(result.body).toMatchObject({ total: 2, page: 2, limit: 1 });
  expect(result.body.items[0].code).toBe('first');
  expect((await call('/sources?search=%25')).body.total).toBe(1);
  expect((await call('/sources?search=SECOND')).body.items[0].code).toBe('second');
});

it('validates code, side and real calendar dates', async () => {
  for (const path of ['/sources', '/reject-reasons', '/reporting-periods']) {
    const value = dictionaries.find((item) => item.path === path)!.value;
    for (const code of ['X', 'UPPER', 'bad code', '_bad', 'x'.repeat(65)]) {
      expect((await call(path, 'POST', { ...value, code })).status).toBe(400);
    }
  }
  expect(
    (await call('/reject-reasons', 'POST', { code: 'bad_side', name: 'Bad', side: 'invalid' }))
      .status,
  ).toBe(400);
  const period = dictionaries[3].value;
  for (const start_date of ['2026-02-30', '2030-02-01', '2030-03-01', '2030-01-01T00:00:00Z']) {
    expect((await call('/reporting-periods', 'POST', { ...period, start_date })).status).toBe(400);
  }
  const valid = await call('/reporting-periods', 'POST', period);
  expect(
    (await call(`/reporting-periods/${valid.body.id}`, 'PATCH', { end_date: '2029-01-01' })).status,
  ).toBe(400);
});

it('rejects overlapping periods (including inactive), allows adjacency and different types', async () => {
  const first = await call('/reporting-periods', 'POST', dictionaries[3].value);
  const second = {
    code: 'second',
    name: 'Second',
    type: 'month',
    start_date: '2030-01-15',
    end_date: '2030-02-15',
  };
  expect((await call('/reporting-periods', 'POST', second)).status).toBe(422);
  await call(`/reporting-periods/${first.body.id}`, 'DELETE');
  expect((await call('/reporting-periods', 'POST', second)).status).toBe(422);
  expect((await call('/reporting-periods', 'POST', { ...second, type: 'quarter' })).status).toBe(
    201,
  );
  const adjacent = await call('/reporting-periods', 'POST', {
    ...second,
    code: 'adjacent',
    start_date: '2030-02-01',
  });
  expect(adjacent.status).toBe(201);
  expect(
    (await call(`/reporting-periods/${adjacent.body.id}`, 'PATCH', { start_date: '2030-01-31' }))
      .status,
  ).toBe(422);
  expect((await call('/reporting-periods?type=quarter')).body.total).toBe(1);
});

it('uses a database exclusion constraint for concurrent overlapping inserts', async () => {
  const results = await Promise.all(
    ['one', 'two'].map((code) =>
      call('/reporting-periods', 'POST', { ...dictionaries[3].value, code }),
    ),
  );
  expect(results.map((result) => result.status).sort()).toEqual([201, 422]);
});

it('validates parents, prevents self-reference and deep cycles; permits clearing parent', async () => {
  const create = (code: string, parent_id?: string) =>
    call('/reject-reasons', 'POST', { code, name: code, side: 'company', parent_id });
  expect((await create('missing', randomUUID())).status).toBe(400);
  const a = (await create('parent_a')).body;
  const b = (await create('parent_b', a.id)).body;
  const c = (await create('parent_c', b.id)).body;
  expect((await call(`/reject-reasons/${a.id}`, 'PATCH', { parent_id: a.id })).status).toBe(400);
  expect((await call(`/reject-reasons/${a.id}`, 'PATCH', { parent_id: c.id })).status).toBe(400);
  expect((await call(`/reject-reasons/${a.id}`, 'PATCH', { parent_id: randomUUID() })).status).toBe(
    400,
  );
  expect(
    (await call(`/reject-reasons?parent_id=${a.id}&side=company`)).body.items.map(
      (row: { id: string }) => row.id,
    ),
  ).toEqual([b.id]);
  expect(
    (
      await call(`/reject-reasons/${a.id.toUpperCase()}`, 'PATCH', {
        parent_id: c.id.toUpperCase(),
      })
    ).status,
  ).toBe(400);
  expect((await call('/reject-reasons?parent_id=null')).body.total).toBe(1);
  expect((await call(`/reject-reasons/${b.id}`, 'PATCH', { parent_id: null })).status).toBe(200);
  expect((await call('/reject-reasons?parent_id=null')).body.total).toBe(2);
});

it('prevents a cycle when concurrent updates try A→B and B→A', async () => {
  const a = (await call('/reject-reasons', 'POST', { code: 'cycle_a', name: 'A', side: 'any' }))
    .body;
  const b = (await call('/reject-reasons', 'POST', { code: 'cycle_b', name: 'B', side: 'any' }))
    .body;
  const results = await Promise.all([
    call(`/reject-reasons/${a.id}`, 'PATCH', { parent_id: b.id }),
    call(`/reject-reasons/${b.id}`, 'PATCH', { parent_id: a.id }),
  ]);
  expect(results.map((result) => result.status).sort()).toEqual([200, 400]);
});
