import type { DataSource } from 'typeorm';
export const ids = {
  office: 'a1000000-0000-4000-8000-000000000001',
  warehouse: 'a1000000-0000-4000-8000-000000000002',
  period: 'a2000000-0000-4000-8000-000000000001',
  feb: 'a2000000-0000-4000-8000-000000000002',
  hh: 'a3000000-0000-4000-8000-000000000001',
  avito: 'a3000000-0000-4000-8000-000000000002',
  vacancy: 'a4000000-0000-4000-8000-000000000001',
  cold: 'a4000000-0000-4000-8000-000000000002',
  plan: 'a4000000-0000-4000-8000-000000000003',
  probation: 'a4000000-0000-4000-8000-000000000004',
  successCost: 'a4000000-0000-4000-8000-000000000005',
  detail: 'a4000000-0000-4000-8000-000000000006',
  reopen: 'a4000000-0000-4000-8000-000000000007',
  reason: 'a5000000-0000-4000-8000-000000000001',
  candidate: 'a6000000-0000-4000-8000-000000000001',
};
export async function analyticsFixture(db: DataSource, hr: string, manager: string) {
  await db.query("INSERT INTO departments(id,name) VALUES($1,'Office'),($2,'Warehouse')", [
    ids.office,
    ids.warehouse,
  ]);
  await db.query('UPDATE users SET department_id=$1 WHERE id=$2', [ids.office, manager]);
  await db.query(
    `INSERT INTO reporting_periods(id,code,name,type,start_date,end_date) VALUES
    ($1,'analytics_jan','January','month','2026-01-01','2026-02-01'),($2,'analytics_feb','February','month','2026-02-01','2026-03-01')`,
    [ids.period, ids.feb],
  );
  await db.query(
    "INSERT INTO sources(id,code,name) VALUES($1,'analytics_hh','=HYPERLINK(1)'),($2,'analytics_avito','Avito')",
    [ids.hh, ids.avito],
  );
  await db.query(
    "INSERT INTO reject_reasons(id,code,name,side) VALUES($1,'analytics_reject','Requirements','company')",
    [ids.reason],
  );
  await db.query(
    "INSERT INTO candidates(id,full_name) VALUES($1,'Synthetic analytics candidate')",
    [ids.candidate],
  );
  for (const [name, id] of Object.entries(ids).filter(([k]) =>
    ['vacancy', 'cold', 'plan', 'probation', 'successCost', 'detail', 'reopen'].includes(k),
  )) {
    await db.query(
      `INSERT INTO vacancies(id,title,department_id,hr_owner_id,hiring_manager_id,positions_count,opened_at,is_reopen,status,actual_close_at)
      VALUES($1,$2,$3,$4,$5,1,$6,$7,$8,$9)`,
      [
        id,
        name,
        ['vacancy', 'plan', 'reopen'].includes(name) ? ids.office : ids.warehouse,
        hr,
        manager,
        name === 'plan' ? '2026-02-01T00:00:00Z' : '2026-01-01T00:00:00Z',
        name === 'reopen',
        name === 'vacancy' ? 'closed' : 'open',
        name === 'vacancy' ? '2026-01-31T00:00:00Z' : null,
      ],
    );
    for (const [order, stage] of [
      'RESPONSES',
      'INTERVIEWS',
      'INTERNSHIPS',
      'OFFERS',
      'HIRED',
    ].entries())
      await db.query(
        'INSERT INTO vacancy_stages(vacancy_id,code,name,"order",maps_to_analytic_stage) VALUES($1,$2,$2,$3,$4)',
        [id, stage.toLowerCase(), order, stage],
      );
  }
  await db.query(
    `INSERT INTO applications(id,candidate_id,vacancy_id,source_id,search_type,current_stage_id,status,applied_at,exit_date,is_result,is_completed_at,rejection_side,rejection_reason_id,closed_at)
    SELECT ('b1000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,$1,$2,$3,'inbound',
      (SELECT id FROM vacancy_stages WHERE vacancy_id=$2 AND code=CASE WHEN n<=18 THEN 'hired' WHEN n<=34 THEN 'offers' WHEN n<=165 THEN 'internships' WHEN n<=749 THEN 'interviews' ELSE 'responses' END),
      CASE WHEN n<=18 THEN 'hired'::application_status WHEN n IN (20,21) THEN 'rejected'::application_status ELSE 'active'::application_status END,
      '2026-01-01T00:00:00Z',CASE WHEN n<=18 THEN '2026-01-11'::date ELSE NULL END,
      CASE WHEN n<=18 THEN 'passed'::application_is_result ELSE NULL END,CASE WHEN n<=18 THEN '2026-01-25'::date ELSE NULL END,
      CASE WHEN n IN (20,21) THEN 'company'::application_rejection_side ELSE NULL END,
      CASE WHEN n IN (20,21) THEN $4::uuid ELSE NULL END,CASE WHEN n IN (20,21) THEN '2026-01-20T00:00:00Z'::timestamptz ELSE NULL END
    FROM generate_series(1,11700) n`,
    [ids.candidate, ids.vacancy, ids.hh, ids.reason],
  );
  for (const [index, count] of [11700, 749, 165, 34, 18].entries()) {
    await db.query(
      `INSERT INTO stage_events(application_id,event_type,from_stage_id,to_stage_id,occurred_at,duration_on_prev_stage_seconds)
      SELECT ('b1000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,$1,
      (SELECT id FROM vacancy_stages WHERE vacancy_id=$2 AND "order"=$3),
      (SELECT id FROM vacancy_stages WHERE vacancy_id=$2 AND "order"=$4),$5,$6 FROM generate_series(1,$7) n`,
      [
        index === 0 ? 'enter' : index === 4 ? 'hire' : 'transition',
        ids.vacancy,
        index - 1,
        index,
        `2026-01-${String(index === 4 ? 11 : index + 1).padStart(2, '0')}T00:00:00Z`,
        index === 0 ? null : index * 100,
        count,
      ],
    );
  }
  await db.query(
    `INSERT INTO stage_events(application_id,event_type,to_stage_id,occurred_at) SELECT a.id,'offer',s.id,'2026-01-06T00:00:00Z' FROM applications a JOIN vacancy_stages s ON s.vacancy_id=a.vacancy_id AND s.code='offers' WHERE a.id='b1000000-0000-4000-8000-000000000001'`,
  );
  await db.query(
    `INSERT INTO stage_events(application_id,event_type,from_stage_id,occurred_at,duration_on_prev_stage_seconds,reason_id)
    SELECT a.id,'reject',a.current_stage_id,'2026-01-20T00:00:00Z',500,$1 FROM applications a WHERE a.vacancy_id=$2 AND a.status='rejected'`,
    [ids.reason, ids.vacancy],
  );
  // Deliberately target OFFERS from non-qualifying event types: they must not inflate reach.
  for (const event of ['revert', 'no_show', 'reschedule', 'no_answer', 'comment', 'is_result'])
    await db.query(
      `INSERT INTO stage_events(application_id,event_type,to_stage_id,occurred_at) VALUES('b1000000-0000-4000-8000-000000001000',$1,(SELECT id FROM vacancy_stages WHERE vacancy_id=$2 AND code='offers'),'2026-01-07T00:00:00Z')`,
      [event, ids.vacancy],
    );
  await db.query(
    `INSERT INTO vacancy_view_stats(vacancy_id,period_id,source_id,views) VALUES($1,$2,$3,100000),($1,$2,NULL,13673),($4,$2,$5,1000),($1,$6,$3,77)`,
    [ids.vacancy, ids.period, ids.hh, ids.cold, ids.avito, ids.feb],
  );
  await db.query(
    `INSERT INTO expenses(vacancy_id,period_id,source_id,category,amount,created_by) VALUES($1,$2,$3,'publication',168694,$4),($5,$2,$3,'agency',319544,$4),(NULL,$2,$3,'other',99,$4)`,
    [ids.vacancy, ids.period, ids.hh, hr, ids.successCost],
  );
  await db.query(
    'INSERT INTO hiring_plan(vacancy_id,period_id,planned_positions,updated_by) VALUES($1,$2,41,$3),($4,$5,41,$3)',
    [ids.vacancy, ids.period, hr, ids.plan, ids.feb],
  );
  const addHires = async (
    vacancy: string,
    count: number,
    exit: string,
    applied: string,
    completed: string,
    results: boolean,
  ) => {
    await db.query(
      `INSERT INTO applications(candidate_id,vacancy_id,source_id,search_type,current_stage_id,status,applied_at,exit_date,is_result,is_completed_at)
      SELECT $1,$2,$3,'inbound',(SELECT id FROM vacancy_stages WHERE vacancy_id=$2 AND code='hired'),'hired',$4,$5,
      CASE WHEN $7::boolean AND n>18 THEN CASE WHEN n=31 THEN 'early_termination'::application_is_result ELSE 'failed'::application_is_result END ELSE 'passed'::application_is_result END,$6
      FROM generate_series(1,$8) n`,
      [ids.candidate, vacancy, ids.hh, applied, exit, completed, results, count],
    );
  };
  await addHires(ids.plan, 30, '2026-02-11', '2026-02-01T12:00:00Z', '2026-02-20', false);
  await addHires(ids.probation, 31, '2025-12-10', '2025-12-01T00:00:00Z', '2026-01-25', true);
  await addHires(ids.successCost, 18, '2026-01-11', '2025-12-01T00:00:00Z', '2026-01-25', false);
  const [cold] = await db.query<{ id: string }[]>(
    `INSERT INTO applications(candidate_id,vacancy_id,source_id,search_type,current_stage_id,status,applied_at,exit_date)
    VALUES($1,$2,$3,'cold',(SELECT id FROM vacancy_stages WHERE vacancy_id=$2 AND code='hired'),'hired','2026-01-15T00:00:00Z','2026-01-22') RETURNING id`,
    [ids.candidate, ids.cold, ids.avito],
  );
  for (const stage of ['responses', 'hired'])
    await db.query(
      `INSERT INTO stage_events(application_id,event_type,to_stage_id,occurred_at) VALUES($1,$2,(SELECT id FROM vacancy_stages WHERE vacancy_id=$3 AND code=$4),'2026-01-22T00:00:00Z')`,
      [cold.id, stage === 'hired' ? 'hire' : 'enter', ids.cold, stage],
    );
  const [detail] = await db.query<{ id: string }[]>(
    `INSERT INTO applications(candidate_id,vacancy_id,search_type,current_stage_id,status,applied_at,no_show_count,reschedule_count,no_answer_count)
    VALUES($1,$2,'inbound',(SELECT id FROM vacancy_stages WHERE vacancy_id=$2 AND code='responses'),'active','2025-01-01T00:00:00Z',100,100,100) RETURNING id`,
    [ids.candidate, ids.detail],
  );
  for (const [index, type] of ['transition', 'skip', 'revert', 'reject', 'hire'].entries())
    await db.query(
      `INSERT INTO stage_events(application_id,event_type,from_stage_id,to_stage_id,occurred_at,duration_on_prev_stage_seconds) VALUES($1,$2,(SELECT id FROM vacancy_stages WHERE vacancy_id=$3 AND code='responses'),(SELECT id FROM vacancy_stages WHERE vacancy_id=$3 AND code='interviews'),'2026-01-10T00:00:00Z',$4)`,
      [detail.id, type, ids.detail, [1, 3, 7, 9, 11][index]],
    );
  await db.query(
    `INSERT INTO stage_events(application_id,event_type,from_stage_id,occurred_at,duration_on_prev_stage_seconds) VALUES($1,'comment',(SELECT id FROM vacancy_stages WHERE vacancy_id=$2 AND code='responses'),'2026-01-10T00:00:00Z',999),($1,'transition',(SELECT id FROM vacancy_stages WHERE vacancy_id=$2 AND code='responses'),'2026-02-01T00:00:00Z',999)`,
    [detail.id, ids.detail],
  );
  for (const type of ['no_show', 'no_show', 'reschedule', 'no_answer'])
    await db.query(
      "INSERT INTO stage_events(application_id,event_type,occurred_at) VALUES($1,$2,'2026-01-11T00:00:00Z')",
      [detail.id, type],
    );
  await db.query(
    "INSERT INTO stage_events(application_id,event_type,occurred_at) VALUES($1,'no_show','2026-02-01T00:00:00Z'),($1,'no_show','2025-12-31T23:59:59Z')",
    [detail.id],
  );
}
