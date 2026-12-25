'use client';
import { Suspense, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '../../auth/auth-provider';
import { Access } from '../../components/layout/app-shell';
import {
  useQuery,
  useOptions,
  type Named,
  type Period,
  type Vacancy,
  queryString,
  errorText,
  saveBlob,
} from '../../lib/portal';
import {
  Card,
  PageHeader,
  Button,
  Table,
  Badge,
  EmptyState,
  ErrorState,
  Spinner,
} from '../../components/ui';
import {
  type Analytics,
  Kpis,
  MetricHelp,
  FunnelChart,
  Metric,
  contextText,
  reasons,
} from '../../components/analytics/metrics';
function AnalyticsPage() {
  const { request, user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const periods = useOptions<Period>('/reporting-periods?is_active=true');
  const vacancies = useOptions<Vacancy>('/vacancies');
  const departments = useQuery<Named[]>('/departments');
  const sources = useOptions<Named>('/sources');
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const current =
    periods.data.find((p) => p.type === 'month' && p.start_date <= today && p.end_date > today) ??
    periods.data.find((p) => p.start_date <= today && p.end_date > today) ??
    periods.data[0];
  const filters = {
    period_id: params.get('period_id') ?? current?.id ?? '',
    vacancy_id: params.get('vacancy_id') ?? '',
    department_id: user?.role === 'manager' ? '' : (params.get('department_id') ?? ''),
    source_id: params.get('source_id') ?? '',
    search_type: params.get('search_type') ?? '',
  };
  const query = queryString(filters);
  const q = useQuery<Analytics>(filters.period_id ? '/analytics/overview?' + query : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function apply(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    router.replace(
      '/analytics?' +
        queryString(Object.fromEntries([...f.entries()].map(([k, v]) => [k, String(v)]))),
    );
  }
  async function download() {
    setBusy(true);
    setError('');
    try {
      saveBlob(
        await request<Blob>('/analytics/export?' + query, { responseType: 'blob' }),
        'hr-analytics.csv',
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const data = q.data;
  return (
    <main>
      <PageHeader
        title="Аналитика подбора"
        description="От первого просмотра до выхода сотрудника — в цифрах."
        actions={
          <Button variant="secondary" disabled={busy || !data} onClick={() => void download()}>
            {busy ? 'Подготовка…' : '↓ Выгрузить CSV'}
          </Button>
        }
      />
      <Card>
        <form key={query} onSubmit={apply}>
          <div className="filters">
            <label>
              Отчётный период
              <select name="period_id" required defaultValue={filters.period_id}>
                <option value="" disabled>
                  Выберите период
                </option>
                {periods.data.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Вакансия
              <select name="vacancy_id" defaultValue={filters.vacancy_id}>
                <option value="">Все вакансии</option>
                {vacancies.data.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.title}
                  </option>
                ))}
              </select>
            </label>
            {user?.role !== 'manager' && (
              <label>
                Отдел
                <select name="department_id" defaultValue={filters.department_id}>
                  <option value="">Все отделы</option>
                  {departments.data?.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Источник
              <select name="source_id" defaultValue={filters.source_id}>
                <option value="">Все источники</option>
                {sources.data.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Тип поиска
              <select name="search_type" defaultValue={filters.search_type}>
                <option value="">Все типы</option>
                <option value="inbound">Входящие отклики</option>
                <option value="cold">Холодный поиск</option>
              </select>
            </label>
            <Button type="submit">Применить</Button>
          </div>
        </form>
        {user?.role === 'manager' && (
          <p className="muted">
            Ваш отдел:{' '}
            {departments.data?.find((d) => d.id === user.department_id)?.name ?? 'не назначен'}.
            Отчёт ограничен вашим отделом.
          </p>
        )}
      </Card>
      {(error ||
        q.error ||
        periods.error ||
        vacancies.error ||
        sources.error ||
        departments.error) && (
        <ErrorState
          message={
            error ||
            q.error ||
            periods.error ||
            vacancies.error ||
            sources.error ||
            departments.error ||
            ''
          }
          onRetry={q.reload}
        />
      )}{' '}
      {q.loading && <Spinner />}
      {!filters.period_id && !periods.error && (
        <EmptyState
          title="Нет активного отчётного периода"
          description="Добавьте период в справочниках."
        />
      )}
      {data && (
        <>
          <MetricHelp />
          <Kpis data={data} />
          <FunnelChart data={data} />
          <div className="split-grid">
            <Card>
              <h2>Причины отказов</h2>
              <div className="row-actions">
                <Badge tone="warning">Неявки: {data.rejections.counters.no_show}</Badge>
                <Badge>Переносы: {data.rejections.counters.reschedule}</Badge>
                <Badge>Нет ответа: {data.rejections.counters.no_answer}</Badge>
              </div>
              {data.rejections.items.length ? (
                <Table headers={['Причина', 'Сторона', 'Количество']}>
                  {data.rejections.items.map((r, i) => (
                    <tr key={i}>
                      <td>{r.reason_name ?? 'Не указана'}</td>
                      <td>
                        {r.rejection_side === 'company'
                          ? 'Компания'
                          : r.rejection_side === 'candidate'
                            ? 'Кандидат'
                            : '—'}
                      </td>
                      <td>{r.count}</td>
                    </tr>
                  ))}
                </Table>
              ) : (
                <EmptyState title="Отказов за период нет" />
              )}
            </Card>
            <Card>
              <h2>Эффективность источников</h2>
              {data.sources.length ? (
                <Table headers={['Источник', 'Отклики', 'Офферы', 'Наняты', 'Конверсия']}>
                  {data.sources.map((s) => (
                    <tr key={s.source_id ?? 'unknown'}>
                      <td>{s.source_name ?? 'Без источника'}</td>
                      <td>{s.responses}</td>
                      <td>{s.offers_reached}</td>
                      <td>{s.hired}</td>
                      <td>
                        <Metric
                          data={data}
                          value={s.conversion_hired_percent}
                          metric={`sources.${s.source_id ?? 'unknown'}.conversion_hired_percent`}
                          suffix=" %"
                        />
                      </td>
                    </tr>
                  ))}
                </Table>
              ) : (
                <EmptyState title="Нет данных по источникам" />
              )}
            </Card>
          </div>
          <Card>
            <h2>План и факт найма</h2>
            {data.plan.items.length ? (
              <Table headers={['Вакансия', 'План', 'Факт', 'Выполнение']}>
                {data.plan.items.map((p) => (
                  <tr key={p.vacancy_id}>
                    <td>
                      <Link href={'/vacancies/' + p.vacancy_id}>{p.vacancy_title}</Link>
                    </td>
                    <td>
                      <Metric
                        data={data}
                        value={p.planned}
                        metric={`plan.${p.vacancy_id}.planned`}
                      />
                    </td>
                    <td>{p.hired}</td>
                    <td>
                      <Metric
                        data={data}
                        value={p.completion_percent}
                        metric={`plan.${p.vacancy_id}.completion_percent`}
                        suffix=" %"
                      />
                    </td>
                  </tr>
                ))}
              </Table>
            ) : (
              <EmptyState title="План ещё не задан" />
            )}
          </Card>
          {data.warnings.length > 0 && (
            <Card>
              <details>
                <summary>Пояснения к метрикам ({data.warnings.length})</summary>
                <ul className="warning-list">
                  {data.warnings.map((w) => (
                    <li key={w.metric}>
                      <strong>
                        {w.metric.includes('plan')
                          ? 'План найма'
                          : w.metric.includes('cost')
                            ? 'Стоимость'
                            : w.metric.includes('funnel')
                              ? 'Воронка'
                              : 'Показатель'}
                      </strong>
                      :{' '}
                      {data.metric_context[w.metric]
                        ? contextText(data.metric_context[w.metric], w.metric)
                        : (reasons[w.reason] ?? 'Недостаточно данных для расчёта')}
                    </li>
                  ))}
                </ul>
              </details>
            </Card>
          )}
        </>
      )}
    </main>
  );
}
export default function Page() {
  return (
    <Access>
      <Suspense fallback={<Spinner />}>
        <AnalyticsPage />
      </Suspense>
    </Access>
  );
}
