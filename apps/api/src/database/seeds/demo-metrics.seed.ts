import { EntityManager } from 'typeorm';
import { demoVacancyIds } from './vacancies.seed';

// Stable IDs and conflict-ignore preserve amounts/plans edited through the application.
export async function seedDemoMetrics(m: EntityManager) {
  await m.query("SELECT pg_advisory_xact_lock(hashtext('hr-portal-demo-metrics-seed'))");
  const [period] = await m.query<{ id: string }[]>(
    "SELECT id FROM reporting_periods WHERE code='month_2026_12'",
  );
  const [hr] = await m.query<{ id: string }[]>(
    "SELECT id FROM users WHERE email='hr@example.test'",
  );
  const [source] = await m.query<{ id: string }[]>("SELECT id FROM sources WHERE code='hh'");
  if (!period || !hr || !source)
    throw new Error('Demo metrics: сначала создайте период month_2026_12, HR и источник hh.');
  for (const [i, vacancy] of demoVacancyIds.entries()) {
    await m.query(
      `INSERT INTO hiring_plan(vacancy_id,period_id,planned_positions,updated_by)
      VALUES($1,$2,$3,$4) ON CONFLICT(vacancy_id,period_id) DO NOTHING`,
      [vacancy, period.id, [10, 20, 11][i], hr.id],
    );
    await m.query(
      `INSERT INTO vacancy_view_stats(vacancy_id,period_id,source_id,views,imported_from)
      VALUES($1,$2,$3,$4,'demo_seed') ON CONFLICT(vacancy_id,period_id,source_id) DO NOTHING`,
      [vacancy, period.id, source.id, [5900, 8582, 21415][i]],
    );
  }
  for (const [i, category] of ['publication', 'resume_access'].entries()) {
    await m.query(
      `INSERT INTO expenses(id,vacancy_id,period_id,source_id,category,amount,comment,created_by,created_at)
      VALUES($1,$2,$3,$4,$5,$6,'Демо: декабрь 2026',$7,'2026-12-01T09:00:00Z') ON CONFLICT(id) DO NOTHING`,
      [
        `e1400000-0000-4000-8000-00000000000${i + 1}`,
        demoVacancyIds[0],
        period.id,
        source.id,
        category,
        [168694, 319544][i],
        hr.id,
      ],
    );
  }
}
