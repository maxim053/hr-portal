import { EntityManager } from 'typeorm';
import type { StageDto } from '../../vacancies/vacancies.dto';

const common: [string, string, StageDto['maps_to_analytic_stage'], boolean][] = [
  ['hr_call', 'Звонок HR', 'INTERVIEWS', false],
  ['first_interview', 'Первичное собеседование', 'INTERVIEWS', false],
  ['test_task', 'Тестовое/стажировочное задание', 'INTERNSHIPS', true],
  ['personality_test', 'Тестирование личностных качеств', 'INTERVIEWS', true],
  ['final_interview', 'Итоговое собеседование с руководителем', 'INTERVIEWS', false],
  ['trial_week', 'Тестовая неделя', 'INTERNSHIPS', true],
  ['offer', 'Оффер', 'OFFERS', false],
  ['start_work', 'Выход на работу', 'HIRED', false],
  ['probation_passed', 'Прохождение ИС', 'HIRED', false],
];
export const stageTemplateSeeds = [
  {
    code: 'inbound',
    name: 'Входящие отклики',
    initial: [
      ['response', 'Первичный отклик'],
      ['review', 'На рассмотрении'],
      ['relevant', 'Релевантный кандидат'],
    ],
  },
  {
    code: 'cold',
    name: 'Холодный поиск',
    initial: [
      ['resume_found', 'Найденное резюме'],
      ['invitation_sent', 'Отправлено предложение'],
      ['response_received', 'Получен ответ'],
      ['positive_response', 'Положительный ответ'],
    ],
  },
].map((template) => ({
  code: template.code,
  name: template.name,
  stages: [
    ...template.initial.map(([code, name]) => ({
      code,
      name,
      is_optional: false,
      maps_to_analytic_stage: 'RESPONSES' as const,
    })),
    ...common.map(([code, name, maps_to_analytic_stage, is_optional]) => ({
      code,
      name:
        template.code === 'cold' && code === 'final_interview' ? 'Итоговое собеседование' : name,
      is_optional,
      maps_to_analytic_stage,
    })),
  ].map((stage, index) => ({ ...stage, order: index + 1 })),
}));

// Fixed IDs identify demo vacancies even after a user changes their titles.
export const demoVacancyIds = [
  'd5e00000-0000-4000-8000-000000000001',
  'd5e00000-0000-4000-8000-000000000002',
  'd5e00000-0000-4000-8000-000000000003',
];
export async function seedVacancies(m: EntityManager) {
  await m.query("SELECT pg_advisory_xact_lock(hashtext('hr-portal-vacancy-seed'))");
  for (const name of ['Офис', 'Склад', 'Маркетинг', 'Аналитика', 'Дизайн']) {
    await m.query('INSERT INTO departments(name) VALUES($1) ON CONFLICT(name) DO NOTHING', [name]);
  }
  for (const t of stageTemplateSeeds) {
    await m.query(
      'INSERT INTO stage_templates(code,name,funnel_type,is_default,stages) VALUES($1,$2,$3::funnel_type,true,$4::jsonb) ON CONFLICT(code) DO NOTHING',
      [t.code, t.name, t.code, JSON.stringify(t.stages)],
    );
  }
  const [office] = await m.query<{ id: string }[]>('SELECT id FROM departments WHERE name=$1', [
    'Офис',
  ]);
  await m.query(
    "UPDATE users SET department_id=$1,updated_at=now() WHERE email='manager@example.test' AND department_id IS NULL",
    [office.id],
  );
  const [hr] = await m.query<{ id: string }[]>(
    "SELECT id FROM users WHERE email='hr@example.test'",
  );
  const [manager] = await m.query<{ id: string }[]>(
    "SELECT id FROM users WHERE email='manager@example.test'",
  );
  if (!hr || !manager) throw new Error('Seed vacancies: сначала создайте demo HR и manager.');
  const records = [
    {
      title: 'Демо: офис-менеджер',
      department: 'Офис',
      status: 'active_search',
      template: 'inbound',
      reason: null,
    },
    {
      title: 'Демо: кладовщик',
      department: 'Склад',
      status: 'paused',
      template: 'inbound',
      reason: 'Подбор временно приостановлен',
    },
    {
      title: 'Демо: маркетолог',
      department: 'Маркетинг',
      status: 'closed',
      template: 'cold',
      reason: 'Демо-подбор завершён',
    },
  ];
  for (const [index, v] of records.entries()) {
    const [department] = await m.query<{ id: string }[]>(
      'SELECT id FROM departments WHERE name=$1',
      [v.department],
    );
    const [inserted] = await m.query<{ id: string }[]>(
      `INSERT INTO vacancies(id,title,department_id,hr_owner_id,hiring_manager_id,positions_count,status,closing_reason,actual_close_at,opened_at,created_at,status_changed_at)
      VALUES($1,$2,$3,$4,$5,1,$6::vacancy_status,CASE WHEN $6::vacancy_status='closed' THEN $7 ELSE NULL END,CASE WHEN $6::vacancy_status='closed' THEN '2026-12-21T09:00:00Z'::timestamptz ELSE NULL END,'2026-12-01T00:00:00Z','2026-12-01T00:00:00Z',CASE WHEN $6::vacancy_status='closed' THEN '2026-12-21T09:00:00Z'::timestamptz ELSE '2026-12-01T00:00:00Z'::timestamptz END)
      ON CONFLICT(id) DO NOTHING RETURNING id`,
      [demoVacancyIds[index], v.title, department.id, hr.id, manager.id, v.status, v.reason],
    );
    if (!inserted) continue;
    await m.query(
      `INSERT INTO vacancy_stages(vacancy_id,code,name,"order",is_optional,maps_to_analytic_stage)
      SELECT $1,s.code,s.name,s."order",s.is_optional,s.maps_to_analytic_stage::analytic_stage FROM stage_templates t,
      jsonb_to_recordset(t.stages) AS s(code text,name text,"order" integer,is_optional boolean,maps_to_analytic_stage text) WHERE t.code=$2`,
      [inserted.id, v.template],
    );
    await m.query(
      `INSERT INTO vacancy_status_history(vacancy_id,from_status,to_status,reason,changed_by,changed_at) VALUES($1,NULL,$2,$3,$4,CASE WHEN $2::vacancy_status='closed' THEN '2026-12-21T09:00:00Z'::timestamptz ELSE '2026-12-01T00:00:00Z'::timestamptz END)`,
      [inserted.id, v.status, v.reason, hr.id],
    );
  }
}
