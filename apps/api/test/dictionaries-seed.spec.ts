import { beforeAll, beforeEach, afterAll, expect, it } from 'vitest';
import { compiled, startTestDatabase } from './dictionaries-test-db';
import type { EntityManager } from 'typeorm';

const { seedDictionaries } = compiled('../dist/database/seeds/dictionaries.seed.js') as {
  seedDictionaries: (manager: EntityManager) => Promise<void>;
};
let fixture: Awaited<ReturnType<typeof startTestDatabase>>;
beforeAll(async () => {
  fixture = await startTestDatabase();
});
beforeEach(async () => {
  await fixture.database.query('TRUNCATE sources, reject_reasons, tags, reporting_periods CASCADE');
});
afterAll(async () => {
  await fixture?.stop();
});
const seed = () => fixture.database.transaction((manager) => seedDictionaries(manager));

it('seeds exact counts, dates and sides; repeated seed preserves user changes', async () => {
  await seed();
  const counts = () =>
    fixture.database.query(`SELECT
    (SELECT count(*)::int FROM sources) AS sources,
    (SELECT count(*)::int FROM reject_reasons) AS reasons,
    (SELECT count(*)::int FROM tags) AS tags,
    (SELECT count(*)::int FROM reporting_periods) AS periods`);
  expect(await counts()).toEqual([{ sources: 10, reasons: 7, tags: 0, periods: 27 }]);
  await fixture.database.query(
    "UPDATE sources SET name='Edited', is_active=false, sort_order=99 WHERE code='hh'",
  );
  await fixture.database.query(
    "UPDATE reject_reasons SET name='Edited reason', side='any', is_active=false WHERE code='no_show'",
  );
  await fixture.database.query(
    "UPDATE reporting_periods SET name='Edited period', start_date='2026-01-02', is_active=false WHERE code='p1'",
  );
  const before = await fixture.database.query('SELECT * FROM sources ORDER BY code');
  const reasonsBefore = await fixture.database.query('SELECT * FROM reject_reasons ORDER BY code');
  const periodsBefore = await fixture.database.query(
    'SELECT * FROM reporting_periods ORDER BY code',
  );
  await seed();
  expect(await counts()).toEqual([{ sources: 10, reasons: 7, tags: 0, periods: 27 }]);
  expect(await fixture.database.query('SELECT * FROM sources ORDER BY code')).toEqual(before);
  expect(await fixture.database.query('SELECT * FROM reject_reasons ORDER BY code')).toEqual(
    reasonsBefore,
  );
  expect(await fixture.database.query('SELECT * FROM reporting_periods ORDER BY code')).toEqual(
    periodsBefore,
  );
  const periods = await fixture.database.query(
    'SELECT type, count(*)::int AS count FROM reporting_periods GROUP BY type ORDER BY type',
  );
  expect(periods).toEqual([
    { type: 'custom_4week', count: 11 },
    { type: 'month', count: 12 },
    { type: 'quarter', count: 4 },
  ]);
  const duration = await fixture.database.query(
    "SELECT count(*)::int AS count FROM reporting_periods WHERE type='custom_4week' AND code <> 'p1' AND end_date-start_date=28",
  );
  expect(duration[0].count).toBe(10);
});

it('does not silently suppress period overlap; rolls back the entire seed', async () => {
  await fixture.database.query(
    "INSERT INTO reporting_periods (code,name,type,start_date,end_date) VALUES ('user_period','User period','month','2026-01-10','2026-01-20')",
  );
  await expect(seed()).rejects.toThrow('Период пересекается');
  expect(
    (await fixture.database.query('SELECT count(*)::int AS count FROM sources'))[0].count,
  ).toBe(0);
  expect(
    (await fixture.database.query('SELECT count(*)::int AS count FROM reporting_periods'))[0].count,
  ).toBe(1);
});

it('rolls back and reapplies the dictionary migration, preserving users and shared extension', async () => {
  // Roll back applications, vacancies and candidates before checking dictionaries.
  // Intake migration is newer than the migration checked below.
  // Privacy/audit is newer than the migration checked below.
  await fixture.database.undoLastMigration();
  await fixture.database.undoLastMigration();
  await fixture.database.undoLastMigration();
  await fixture.database.undoLastMigration();
  await fixture.database.undoLastMigration();
  await fixture.database.undoLastMigration();
  const tables = await fixture.database.query(
    "SELECT to_regclass('sources') AS sources, to_regclass('users') AS users",
  );
  expect(tables[0]).toEqual({ sources: null, users: 'users' });
  expect(
    (
      await fixture.database.query(
        "SELECT count(*)::int AS count FROM pg_extension WHERE extname='btree_gist'",
      )
    )[0].count,
  ).toBe(1);
  await fixture.database.runMigrations();
  await seed();
  expect(
    (await fixture.database.query('SELECT count(*)::int AS count FROM sources'))[0].count,
  ).toBe(10);
});
