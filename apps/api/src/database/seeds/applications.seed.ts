import { EntityManager } from 'typeorm';
import { insertRow } from '../../vacancies/vacancies.service';
import { updateApplication } from '../../applications/application-access';
import { demoVacancyIds } from './vacancies.seed';
import { candidateSeeds } from './candidates.seed';
export const demoApplicationIds = Array.from(
  { length: 8 },
  (_, i) => `a6e00000-0000-4000-8000-00000000000${i + 1}`,
);

// Fixed UTC dates keep the December demo reproducible on any day of the year.
const at = (day: number) => `2026-12-${String(day).padStart(2, '0')}T09:00:00.000Z`;
export async function seedApplications(m: EntityManager) {
  await m.query("SELECT pg_advisory_xact_lock(hashtext('hr-portal-application-seed'))");
  const [user] = await m.query<{ id: string }[]>(
    "SELECT id FROM users WHERE email='hr@example.test'",
  );
  if (!user) throw new Error('Seed applications: demo HR отсутствует.');
  for (const [index, id] of demoApplicationIds.entries()) {
    if ((await m.query('SELECT id FROM applications WHERE id=$1', [id])).length) continue;
    const vacancyId = demoVacancyIds[index < 3 || index === 6 ? 0 : 1];
    const [vacancy] = await m.query<{ status: string }[]>(
      'SELECT status FROM vacancies WHERE id=$1 FOR UPDATE',
      [vacancyId],
    );
    if (!vacancy || vacancy.status === 'closed')
      throw new Error('Seed applications: демо-вакансия отсутствует или закрыта.');
    const demo = candidateSeeds[index % candidateSeeds.length];
    const [candidate] = await m.query<{ id: string; source_id: string | null }[]>(
      'SELECT id,source_id FROM candidates WHERE full_name=$1 AND lower(email) IS NOT DISTINCT FROM $2 ORDER BY created_at,id LIMIT 1',
      [demo.full_name, demo.email],
    );
    const stages = await m.query<{ id: string; code: string }[]>(
      'SELECT id,code FROM vacancy_stages WHERE vacancy_id=$1 AND is_active ORDER BY "order"',
      [vacancyId],
    );
    const targetCode = [1, 4, 5].includes(index)
      ? 'offer'
      : index === 2
        ? 'first_interview'
        : index === 3
          ? 'test_task'
          : 'response';
    const target = stages.findIndex((s) => s.code === targetCode);
    if (!candidate || target < 0)
      throw new Error('Seed applications: не найден кандидат или нужный этап демо-вакансии.');
    await insertRow(m, 'applications', {
      id,
      candidate_id: candidate.id,
      vacancy_id: vacancyId,
      source_id: candidate.source_id,
      search_type: index === 4 ? 'cold' : 'inbound',
      current_stage_id: stages[0].id,
      applied_at: at(1),
      created_at: at(1),
      updated_at: at(1),
    });
    const event = (
      type: string,
      time: string,
      from: string | null,
      to: string | null,
      extra: Record<string, unknown> = {},
    ) =>
      insertRow(m, 'stage_events', {
        application_id: id,
        event_type: type,
        occurred_at: time,
        from_stage_id: from,
        to_stage_id: to,
        user_id: user.id,
        ...extra,
      });
    await event('enter', at(1), null, stages[0].id);
    // Each traversed stage is recorded, including analytical interviews/internships/offers.
    let enteredAt = at(1);
    for (let n = 1; n <= target; n++) {
      const time = new Date(Date.parse(at(1)) + n * 12 * 3600000).toISOString();
      await event('transition', time, stages[n - 1].id, stages[n].id, {
        duration_on_prev_stage_seconds: (Date.parse(time) - Date.parse(enteredAt)) / 1000,
      });
      enteredAt = time;
    }
    await updateApplication(m, id, { current_stage_id: stages[target].id, updated_at: enteredAt });
    if ([0, 6, 7].includes(index)) {
      const [reason] = await m.query<{ id: string }[]>(
        "SELECT id FROM reject_reasons WHERE side='company' ORDER BY sort_order,code LIMIT 1",
      );
      if (!reason) throw new Error('Seed applications: отсутствует причина отказа company.');
      await event('reject', at(3), stages[0].id, null, {
        reason_id: reason.id,
        comment: 'Демо: требования не совпали',
        duration_on_prev_stage_seconds: 172800,
      });
      await updateApplication(m, id, {
        status: 'rejected',
        closed_at: at(3),
        rejection_side: 'company',
        rejection_reason_id: reason.id,
        rejection_comment: 'Демо: требования не совпали',
        updated_at: at(3),
      });
    } else if ([1, 4, 5].includes(index)) {
      const offer = stages.find((s) => s.code === 'offer')!;
      await event('offer', at(7), offer.id, offer.id);
      await updateApplication(m, id, {
        offer_sent_at: at(7),
        offer_decision: 'accepted',
        updated_at: at(7),
      });
      {
        const hiredStage = stages.find((s) => s.code === 'start_work');
        if (!hiredStage) throw new Error('Seed applications: отсутствует этап выхода.');
        await event('hire', '2026-12-10T00:00:00.000Z', stages[target].id, hiredStage.id, {
          duration_on_prev_stage_seconds:
            (Date.parse('2026-12-10T00:00:00Z') - Date.parse(enteredAt)) / 1000,
        });
        await event('is_result', at(20), hiredStage.id, hiredStage.id);
        await updateApplication(m, id, {
          current_stage_id: hiredStage.id,
          status: 'hired',
          exit_date: '2026-12-10',
          closed_at: '2026-12-10T00:00:00Z',
          is_result: index === 5 ? 'failed' : 'passed',
          is_completed_at: '2026-12-20',
          updated_at: at(20),
        });
      }
    } else if (index === 2) {
      await event('no_show', at(4), stages[target].id, stages[target].id, {
        comment: 'Демо: не пришёл на встречу',
      });
      await updateApplication(m, id, { no_show_count: 1, updated_at: at(4) });
    }
  }
}
