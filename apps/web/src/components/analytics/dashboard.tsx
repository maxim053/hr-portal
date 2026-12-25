'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useAuth } from '../../auth/auth-provider';
import {
  useOptions,
  useQuery,
  type Period,
  type Vacancy,
  type Application,
  type Page,
  stageNames,
  formatDate,
  writable,
} from '../../lib/portal';
import { usePeople } from '../applications/use-people';
import { Card, PageHeader, Table, Avatar, EmptyState, ErrorState, Spinner, Badge } from '../ui';
import { Kpis, type Analytics, number } from './metrics';
function LatestRow({
  app,
  person,
}: {
  app: Application;
  person?: { full_name: string; email: string | null };
}) {
  const v = useQuery<Vacancy>('/vacancies/' + app.vacancy_id);
  return (
    <tr>
      <td>
        <div className="person">
          <Avatar name={person?.full_name ?? 'К'} />
          <div>
            <Link href={'/candidates/' + app.candidate_id}>
              {person?.full_name ?? 'Кандидат #' + app.candidate_id.slice(0, 8)}
            </Link>
            <small>{person?.email ?? ''}</small>
          </div>
        </div>
      </td>
      <td>{v.data?.title ?? 'Вакансия #' + app.vacancy_id.slice(0, 8)}</td>
      <td>
        <Badge>{v.data?.stages.find((s) => s.id === app.current_stage_id)?.name ?? '—'}</Badge>
      </td>
      <td>{formatDate(app.applied_at)}</td>
      <td>
        <Link href={`/funnel?vacancy_id=${app.vacancy_id}&search_type=${app.search_type}`}>
          Открыть →
        </Link>
      </td>
    </tr>
  );
}
export function Dashboard() {
  const { user } = useAuth();
  const [now] = useState(() => new Date());
  const today = now.toISOString().slice(0, 10);
  const periods = useOptions<Period>('/reporting-periods?is_active=true');
  const current =
    periods.data.find((p) => p.type === 'month' && p.start_date <= today && p.end_date > today) ??
    periods.data.find((p) => p.start_date <= today && p.end_date > today) ??
    periods.data[0];
  const analytics = useQuery<Analytics>(
    current ? '/analytics/overview?period_id=' + current.id : null,
  );
  const vacancies = useQuery<Page<Vacancy>>('/vacancies?status=active_search&limit=20');
  const applications = useQuery<Page<Application>>('/applications?status=active&limit=100');
  const people = usePeople(applications.data?.items);
  const recent = applications.data?.items.filter(
    (a) => new Date(a.applied_at).getTime() >= now.getTime() - 7 * 86400000,
  ).length;
  const data = analytics.data;
  return (
    <main>
      <PageHeader
        title={`Здравствуйте, ${user?.name ?? ''}`}
        description="Ваш подбор сегодня. Фокус на людях, результат — в цифрах."
        actions={
          writable(user?.role) && (
            <Link className="button" href="/candidates/new">
              + Добавить кандидата
            </Link>
          )
        }
      />
      <div className="dashboard-overview">
        <Card>
          <div className="section-heading">
            <h2>Пульс подбора</h2>
            <Badge tone="success">Сегодня</Badge>
          </div>
          <div className="pulse-grid">
            <div>
              <span className="kpi-icon" aria-hidden>
                ▣
              </span>
              <div className="kpi-number">{number(vacancies.data?.total)}</div>
              <p className="muted">Вакансии в активном поиске</p>
              <Link href="/vacancies">Посмотреть вакансии →</Link>
            </div>
            <div>
              <span className="kpi-icon" aria-hidden>
                ↗
              </span>
              <Link href="/funnel?view=list&status=active" className="kpi-number">
                {number(recent)}
              </Link>
              <p className="muted">Новые активные отклики за 7 дней</p>
              {(applications.data?.total ?? 0) > 100 && (
                <small>Среди последних 100 активных откликов</small>
              )}
            </div>
          </div>
        </Card>
        <Card>
          <div className="section-heading">
            <h2>Кандидаты на этапах</h2>
            <span className="muted">Сейчас</span>
          </div>
          {analytics.loading && <Spinner />}
          {data ? (
            <div className="stage-bars">
              {data.current_by_stage.map((s) => (
                <div key={s.stage}>
                  <div className="section-heading">
                    <span>{stageNames[s.stage]}</span>
                    <strong>{s.count}</strong>
                  </div>
                  <div className="stage-track">
                    <span
                      style={{
                        width:
                          (100 * s.count) /
                            Math.max(1, ...data.current_by_stage.map((x) => x.count)) +
                          '%',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            !analytics.loading && (
              <p className="muted">{current ? 'Нет данных' : 'Нет активного отчётного периода'}</p>
            )
          )}
        </Card>
      </div>
      {[vacancies.error, applications.error, analytics.error, periods.error, people.error]
        .filter(Boolean)
        .map((e, i) => (
          <ErrorState key={i} message={e!} />
        ))}
      <div className="section-heading">
        <h2>Показатели подбора</h2>
        <Link href="/analytics">{current?.name ?? 'Выбрать период'} ↗</Link>
      </div>
      {data ? (
        <Kpis data={data} />
      ) : analytics.loading ? (
        <Spinner />
      ) : (
        <Card>
          <EmptyState
            title="Нет данных для KPI"
            description="Проверьте доступность API и активный отчётный период."
          />
        </Card>
      )}
      <Card>
        <div className="section-heading">
          <h2>Последние активные отклики</h2>
          <Link href="/funnel">Открыть воронку →</Link>
        </div>
        {applications.loading ? (
          <Spinner />
        ) : applications.data?.items.length ? (
          <Table headers={['Кандидат', 'Вакансия', 'Текущий этап', 'Дата', '']}>
            {applications.data.items.slice(0, 8).map((a) => (
              <LatestRow key={a.id} app={a} person={people.people[a.candidate_id]} />
            ))}
          </Table>
        ) : (
          <EmptyState
            title="Откликов пока нет"
            description="Добавьте кандидата в вакансию, чтобы начать подбор."
          />
        )}
      </Card>
    </main>
  );
}
