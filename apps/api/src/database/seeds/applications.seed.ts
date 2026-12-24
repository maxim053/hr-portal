import { EntityManager } from 'typeorm';
import { insertRow } from '../../vacancies/vacancies.service';
import { updateApplication } from '../../applications/application-access';
import { demoVacancyIds } from './vacancies.seed';
import { candidateSeeds } from './candidates.seed';
export const demoApplicationIds = Array.from(
  { length: 6 },
  (_, i) => `a6e00000-0000-4000-8000-00000000000${i + 1}`,
);
export async function seedApplications(m: EntityManager) {
  await m.query("SELECT pg_advisory_xact_lock(hashtext('hr-portal-application-seed'))");
  const [user] = await m.query<{ id: string }[]>(
    "SELECT id FROM users WHERE email='hr@example.test'",
  );
  if (!user) throw new Error('Seed applications: demo HR отсутствует.');
  for (const [index, id] of demoApplicationIds.entries()) {
    if ((await m.query('SELECT id FROM applications WHERE id=$1', [id])).length) continue;
    const vacancyId = demoVacancyIds[index < 3 ? 0 : 1];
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
    const stages = await m.query<{ id: string; maps_to_analytic_stage: string }[]>(
      'SELECT id,maps_to_analytic_stage FROM vacancy_stages WHERE vacancy_id=$1 AND is_active ORDER BY "order"',
      [vacancyId],
    );
    if (!candidate || stages.length < 2)
      throw new Error('Seed applications: не найден кандидат или активные этапы демо-вакансии.');
    const base = Date.now() - 3600000;
    const at = (seconds: number) => new Date(base + seconds * 1000).toISOString();
    await insertRow(m, 'applications', {
      id,
      candidate_id: candidate.id,
      vacancy_id: vacancyId,
      source_id: candidate.source_id,
      search_type: index === 4 ? 'cold' : 'inbound',
      current_stage_id: stages[0].id,
      applied_at: at(0),
      created_at: at(0),
      updated_at: at(0),
    });
    const event = (
      type: string,
      seconds: number,
      from: string | null,
      to: string | null,
      extra: Record<string, unknown> = {},
    ) =>
      insertRow(m, 'stage_events', {
        application_id: id,
        event_type: type,
        occurred_at: at(seconds),
        from_stage_id: from,
        to_stage_id: to,
        user_id: user.id,
        ...extra,
      });
    await event('enter', 0, null, stages[0].id);
    if ([0, 1, 3, 5].includes(index)) {
      await event('transition', 60, stages[0].id, stages[1].id, {
        duration_on_prev_stage_seconds: 60,
      });
      await updateApplication(m, id, { current_stage_id: stages[1].id, updated_at: at(60) });
    }
    if (index === 0) {
      const [reason] = await m.query<{ id: string }[]>(
        "SELECT id FROM reject_reasons WHERE side='company' ORDER BY sort_order,code LIMIT 1",
      );
      if (!reason) throw new Error('Seed applications: отсутствует причина отказа company.');
      await event('reject', 180, stages[1].id, null, {
        reason_id: reason.id,
        comment: 'Демо: требования не совпали',
        duration_on_prev_stage_seconds: 120,
      });
      await updateApplication(m, id, {
        status: 'rejected',
        closed_at: at(180),
        rejection_side: 'company',
        rejection_reason_id: reason.id,
        rejection_comment: 'Демо: требования не совпали',
        updated_at: at(180),
      });
    } else if (index === 1) {
      const offer = {
        offer_sent_at: at(120),
        offer_decision: 'accepted',
        offer_declined_reason: null,
      };
      await event('offer', 120, stages[1].id, stages[1].id, { meta: JSON.stringify(offer) });
      const target = stages.find((s) => s.maps_to_analytic_stage === 'HIRED') ?? stages[1];
      const exit = at(240).slice(0, 10);
      await event('hire', 240, stages[1].id, target.id, {
        duration_on_prev_stage_seconds: 180,
        meta: JSON.stringify({ exit_date: exit }),
      });
      await updateApplication(m, id, {
        ...offer,
        current_stage_id: target.id,
        status: 'hired',
        exit_date: exit,
        closed_at: `${exit}T00:00:00Z`,
        is_result: 'pending',
        updated_at: at(240),
      });
    } else if (index === 2) {
      await event('no_show', 120, stages[0].id, stages[0].id, {
        comment: 'Демо: не пришёл на встречу',
      });
      await updateApplication(m, id, { no_show_count: 1, updated_at: at(120) });
    } else if (index === 4) {
      await event('no_answer', 90, stages[0].id, stages[0].id);
      await event('reschedule', 180, stages[0].id, stages[0].id);
      await updateApplication(m, id, {
        no_answer_count: 1,
        reschedule_count: 1,
        updated_at: at(180),
      });
    } else if (index === 5) {
      await event('revert', 180, stages[1].id, stages[0].id, {
        comment: 'Демо: повторное рассмотрение',
        duration_on_prev_stage_seconds: 120,
      });
      await updateApplication(m, id, { current_stage_id: stages[0].id, updated_at: at(180) });
    }
  }
}
