// Parameters: UTC period bounds, vacancy, effective department, source, search type, empty scope.
// Aggregate each grain separately: never join expense/view/plan facts to event rows.
export const analyticsSql = `
WITH bounds AS (
  SELECT $1::date AS d1,$2::date AS d2,
    ($1::date::timestamp AT TIME ZONE 'UTC') AS t1,
    ($2::date::timestamp AT TIME ZONE 'UTC') AS t2
), scoped_vacancies AS MATERIALIZED (
  SELECT v.* FROM vacancies v WHERE NOT $7::boolean
    AND ($3::uuid IS NULL OR v.id=$3::uuid)
    AND ($4::uuid IS NULL OR v.department_id=$4::uuid)
), all_apps AS MATERIALIZED (
  SELECT a.* FROM applications a JOIN scoped_vacancies v ON v.id=a.vacancy_id
), apps AS MATERIALIZED (
  SELECT * FROM all_apps WHERE ($5::uuid IS NULL OR source_id=$5::uuid)
    AND ($6::text IS NULL OR search_type::text=$6::text)
), events AS MATERIALIZED (
  SELECT e.*,a.source_id,a.vacancy_id,a.status AS application_status,a.exit_date FROM stage_events e JOIN apps a ON a.id=e.application_id CROSS JOIN bounds b
  WHERE e.occurred_at>=b.t1 AND e.occurred_at<b.t2
), reached AS MATERIALIZED (
  SELECT DISTINCT e.application_id,e.source_id,levels.stage
  FROM events e JOIN vacancy_stages s ON s.id=e.to_stage_id AND s.vacancy_id=e.vacancy_id
  CROSS JOIN (VALUES ('RESPONSES',1),('INTERVIEWS',2),('INTERNSHIPS',3),('OFFERS',4),('HIRED',5)) levels(stage,n)
  WHERE e.event_type IN ('enter','transition','skip','reject','offer','hire')
    AND levels.n <= array_position(ARRAY['RESPONSES','INTERVIEWS','INTERNSHIPS','OFFERS','HIRED'],s.maps_to_analytic_stage::text)
    AND (levels.n<5 OR (e.application_status='hired' AND e.exit_date<=CURRENT_DATE))
), responses AS MATERIALIZED (
  SELECT a.* FROM apps a CROSS JOIN bounds b WHERE applied_at>=b.t1 AND applied_at<b.t2
), hires AS MATERIALIZED (
  SELECT a.* FROM apps a CROSS JOIN bounds b WHERE status='hired' AND exit_date<=CURRENT_DATE AND exit_date>=b.d1 AND exit_date<b.d2
), hires_without_search AS (
  SELECT a.* FROM all_apps a CROSS JOIN bounds b WHERE status='hired' AND exit_date<=CURRENT_DATE AND exit_date>=b.d1 AND exit_date<b.d2
    AND ($5::uuid IS NULL OR source_id=$5::uuid)
), hires_without_app_filters AS (
  SELECT a.* FROM all_apps a CROSS JOIN bounds b WHERE status='hired' AND exit_date<=CURRENT_DATE AND exit_date>=b.d1 AND exit_date<b.d2
), time_stages AS (
  SELECT s.maps_to_analytic_stage::text AS stage,count(*)::int AS samples,
    avg(e.duration_on_prev_stage_seconds)::float8 AS avg_seconds,
    percentile_cont(0.5) WITHIN GROUP (ORDER BY e.duration_on_prev_stage_seconds)::float8 AS median_seconds
  FROM events e JOIN vacancy_stages s ON s.id=e.from_stage_id AND s.vacancy_id=e.vacancy_id
  WHERE e.event_type IN ('transition','skip','revert','reject','hire','offer') AND e.duration_on_prev_stage_seconds IS NOT NULL
  GROUP BY s.maps_to_analytic_stage
), current_stages AS (
  SELECT s.maps_to_analytic_stage::text AS stage,count(*)::int AS count FROM apps a
  JOIN vacancy_stages s ON s.id=a.current_stage_id AND s.vacancy_id=a.vacancy_id
  WHERE a.status='active' GROUP BY s.maps_to_analytic_stage
), rejected AS (
  SELECT a.rejection_reason_id,a.rejection_side::text AS rejection_side,r.name AS reason_name,count(*)::int AS count
  FROM apps a CROSS JOIN bounds b LEFT JOIN reject_reasons r ON r.id=a.rejection_reason_id
  WHERE a.status='rejected' AND a.closed_at>=b.t1 AND a.closed_at<b.t2
  GROUP BY a.rejection_reason_id,a.rejection_side,r.name
), counters AS (
  SELECT count(*) FILTER(WHERE event_type='no_show')::int AS no_show,
    count(*) FILTER(WHERE event_type='reschedule')::int AS reschedule,
    count(*) FILTER(WHERE event_type='no_answer')::int AS no_answer FROM events
), source_ids AS (
  SELECT source_id FROM responses UNION SELECT source_id FROM reached WHERE stage='OFFERS' UNION SELECT source_id FROM hires
), source_stats AS (
  SELECT k.source_id,COALESCE(s.name,'Не указан') AS source_name,
    (SELECT count(*)::int FROM responses a WHERE a.source_id IS NOT DISTINCT FROM k.source_id) AS responses,
    (SELECT count(*)::int FROM reached r WHERE r.stage='OFFERS' AND r.source_id IS NOT DISTINCT FROM k.source_id) AS offers_reached,
    (SELECT count(*)::int FROM hires h WHERE h.source_id IS NOT DISTINCT FROM k.source_id) AS hired
  FROM source_ids k LEFT JOIN sources s ON s.id=k.source_id
), plans AS MATERIALIZED (
  SELECT p.vacancy_id,sum(p.planned_positions)::float8 AS planned FROM hiring_plan p JOIN scoped_vacancies v ON v.id=p.vacancy_id
  WHERE p.period_id=$8::uuid GROUP BY p.vacancy_id
), plan_ids AS (
  SELECT vacancy_id FROM plans UNION SELECT vacancy_id FROM hires
), plan_rows AS (
  SELECT k.vacancy_id,v.title AS vacancy_title,COALESCE(p.planned,0)::float8 AS planned,
    (SELECT count(*)::int FROM hires h WHERE h.vacancy_id=k.vacancy_id) AS hired,
    (SELECT count(*)::int FROM hires_without_app_filters h WHERE h.vacancy_id=k.vacancy_id) AS unfiltered_hired
  FROM plan_ids k JOIN scoped_vacancies v ON v.id=k.vacancy_id LEFT JOIN plans p ON p.vacancy_id=k.vacancy_id
), view_total AS (
  SELECT COALESCE(sum(s.views),0)::float8 AS total FROM vacancy_view_stats s JOIN scoped_vacancies v ON v.id=s.vacancy_id
  WHERE s.period_id=$8::uuid AND ($5::uuid IS NULL OR s.source_id=$5::uuid)
), expense_totals AS (
  SELECT e.currency,sum(e.amount)::float8 AS amount FROM expenses e
  WHERE e.period_id=$8::uuid AND NOT $7::boolean AND ($5::uuid IS NULL OR e.source_id=$5::uuid)
    AND (e.vacancy_id IN (SELECT id FROM scoped_vacancies)
      OR (e.vacancy_id IS NULL AND $3::uuid IS NULL AND $4::uuid IS NULL))
  GROUP BY e.currency
), closed_vacancies AS (
  SELECT v.id, EXTRACT(EPOCH FROM (
    COALESCE((SELECT max(a.exit_date)::timestamp AT TIME ZONE 'UTC' FROM all_apps a WHERE a.vacancy_id=v.id AND a.status='hired' AND a.exit_date<=CURRENT_DATE),v.actual_close_at)
    - v.opened_at))/86400.0 AS days
  FROM scoped_vacancies v CROSS JOIN bounds b WHERE v.status='closed' AND v.actual_close_at>=b.t1 AND v.actual_close_at<b.t2
), openings AS (
  SELECT count(*)::int AS total,count(*) FILTER(WHERE is_reopen)::int AS reopened
  FROM scoped_vacancies v CROSS JOIN bounds b WHERE v.opened_at>=b.t1 AND v.opened_at<b.t2
), completed AS (
  SELECT count(*) FILTER(WHERE is_result='passed')::int AS passed,
    count(*) FILTER(WHERE is_result IN ('passed','failed','early_termination'))::int AS total
  FROM apps a CROSS JOIN bounds b WHERE status='hired' AND exit_date<=CURRENT_DATE AND is_completed_at<=CURRENT_DATE AND is_completed_at>=b.d1 AND is_completed_at<b.d2
)
SELECT jsonb_build_object(
 'reached',COALESCE((SELECT jsonb_object_agg(stage,n) FROM (SELECT stage,count(*)::int AS n FROM reached GROUP BY stage) r),'{}'),
 'views_total',(SELECT total FROM view_total),
 'expense_totals',COALESCE((SELECT jsonb_agg(e ORDER BY currency) FROM expense_totals e),'[]'),
 'hired',(SELECT count(*)::int FROM hires),
 'passed_hires',(SELECT count(*)::int FROM hires WHERE is_result='passed'),
 'unfiltered_search_responses',(SELECT count(*)::int FROM all_apps a CROSS JOIN bounds b
    WHERE ($5::uuid IS NULL OR a.source_id=$5::uuid) AND
    (SELECT 1 FROM stage_events e JOIN vacancy_stages s ON s.id=e.to_stage_id AND s.vacancy_id=a.vacancy_id
     WHERE e.application_id=a.id AND e.occurred_at>=b.t1 AND e.occurred_at<b.t2
       AND e.event_type IN ('enter','transition','skip','reject','offer','hire') LIMIT 1) IS NOT NULL),
 'unfiltered_search_hired',(SELECT count(*)::int FROM hires_without_search),
 'unfiltered_search_passed',(SELECT count(*)::int FROM hires_without_search WHERE is_result='passed'),
 'unfiltered_plan_hired',(SELECT count(*)::int FROM hires_without_app_filters),
 'time_to_hire_days',(SELECT avg(EXTRACT(EPOCH FROM ((exit_date::timestamp AT TIME ZONE 'UTC')-applied_at))/86400.0)::float8 FROM hires),
 'time_on_stage',COALESCE((SELECT jsonb_agg(t ORDER BY stage) FROM time_stages t),'[]'),
 'current_by_stage',COALESCE((SELECT jsonb_object_agg(stage,count) FROM current_stages),'{}'),
 'rejections',COALESCE((SELECT jsonb_agg(r ORDER BY rejection_side,rejection_reason_id) FROM rejected r),'[]'),
 'counters',(SELECT to_jsonb(c) FROM counters c),
 'sources',COALESCE((SELECT jsonb_agg(s ORDER BY source_name,source_id) FROM source_stats s),'[]'),
 'plan',COALESCE((SELECT jsonb_agg(p ORDER BY vacancy_title,vacancy_id) FROM plan_rows p),'[]'),
 'planned',(SELECT COALESCE(sum(planned),0)::float8 FROM plans),
 'vacancy_close_time_days',(SELECT avg(days)::float8 FROM closed_vacancies),
 'closed_vacancies',(SELECT count(*)::int FROM closed_vacancies),
 'openings',(SELECT to_jsonb(o) FROM openings o),
 'completed',(SELECT to_jsonb(c) FROM completed c)
) AS result;
`;
