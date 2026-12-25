'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useAuth } from '../../auth/auth-provider';
import {
  useQuery,
  type Vacancy,
  type Page,
  type Named,
  queryString,
  statusNames,
  priorityNames,
  formatDate,
  writable,
} from '../../lib/portal';
import { Card, PageHeader, Table, Pagination, Badge, EmptyState, ErrorState, Spinner } from '../ui';
export function VacancyList() {
  const { user } = useAuth();
  const [filters, setFilters] = useState({
    search: '',
    status: '',
    department_id: '',
    priority: '',
    hr_owner_id: '',
    hiring_manager_id: '',
  });
  const [page, setPage] = useState(1);
  const q = useQuery<Page<Vacancy>>('/vacancies?' + queryString({ ...filters, page, limit: 20 }));
  const departments = useQuery<Named[]>('/departments');
  const people = useQuery<Named[]>(user?.role !== 'interviewer' ? '/users' : null);
  function filter(k: string, v: string) {
    setFilters((f) => ({ ...f, [k]: v }));
    setPage(1);
  }
  return (
    <main>
      <PageHeader
        title="Вакансии"
        description="Открытые возможности и прогресс подбора команды."
        actions={
          writable(user?.role) && (
            <Link className="button" href="/vacancies/new">
              + Создать вакансию
            </Link>
          )
        }
      />
      <Card>
        <div className="filters">
          <label>
            Поиск
            <input
              type="search"
              placeholder="Название вакансии"
              value={filters.search}
              onChange={(e) => filter('search', e.target.value)}
            />
          </label>
          <label>
            Статус
            <select value={filters.status} onChange={(e) => filter('status', e.target.value)}>
              <option value="">Все статусы</option>
              {['open', 'active_search', 'monitoring', 'paused', 'closed'].map((s) => (
                <option key={s} value={s}>
                  {statusNames[s]}
                </option>
              ))}
            </select>
          </label>
          {user?.role !== 'manager' && (
            <label>
              Отдел
              <select
                value={filters.department_id}
                onChange={(e) => filter('department_id', e.target.value)}
              >
                <option value="">Все отделы</option>
                {departments.data?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(['hr_owner_id', 'hiring_manager_id'] as const).map((field) => (
            <label key={field}>
              {field === 'hr_owner_id' ? 'Ответственный HR' : 'Руководитель'}
              <select value={filters[field]} onChange={(e) => filter(field, e.target.value)}>
                <option value="">Все сотрудники</option>
                {people.data?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label>
            Приоритет
            <select value={filters.priority} onChange={(e) => filter('priority', e.target.value)}>
              <option value="">Любой</option>
              {Object.entries(priorityNames).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
        </div>
        {q.error && <ErrorState message={q.error} onRetry={q.reload} />}{' '}
        {q.loading ? (
          <Spinner />
        ) : q.data?.items.length ? (
          <>
            <Table
              headers={[
                'Вакансия',
                'Отдел',
                'HR / Руководитель',
                'Позиции',
                'Статус',
                'Приоритет',
                'Открыта',
              ]}
            >
              {q.data.items.map((v) => (
                <tr key={v.id}>
                  <td>
                    <Link href={'/vacancies/' + v.id}>
                      <strong>{v.title}</strong>
                    </Link>
                  </td>
                  <td>
                    {departments.data?.find((d) => d.id === v.department_id)?.name ??
                      v.department_id.slice(0, 8)}
                  </td>
                  <td>
                    <span title={v.hr_owner_id}>
                      {v.hr_owner_name ??
                        people.data?.find((p) => p.id === v.hr_owner_id)?.name ??
                        (v.hr_owner_id === user?.id
                          ? user.name
                          : 'HR #' + v.hr_owner_id.slice(0, 8))}
                    </span>
                    <small title={v.hiring_manager_id}>
                      {v.hiring_manager_name ??
                        people.data?.find((p) => p.id === v.hiring_manager_id)?.name ??
                        (v.hiring_manager_id === user?.id
                          ? user.name
                          : 'Руководитель #' + v.hiring_manager_id.slice(0, 8))}
                    </small>
                  </td>
                  <td>{v.positions_count}</td>
                  <td>
                    <Badge
                      tone={
                        v.status === 'active_search'
                          ? 'success'
                          : v.status === 'paused'
                            ? 'warning'
                            : 'neutral'
                      }
                    >
                      {statusNames[v.status]}
                    </Badge>
                  </td>
                  <td>
                    <Badge tone={v.priority === 'high' ? 'warning' : 'neutral'}>
                      {priorityNames[v.priority]}
                    </Badge>
                  </td>
                  <td>
                    {formatDate(v.opened_at)}
                    <small>План: {formatDate(v.planned_close_at)}</small>
                  </td>
                </tr>
              ))}
            </Table>
            <Pagination page={page} total={q.data.total} onChange={setPage} />
          </>
        ) : (
          !q.error && (
            <EmptyState
              title="Вакансии не найдены"
              description="Попробуйте изменить фильтры или создать новую вакансию."
            />
          )
        )}
      </Card>
    </main>
  );
}
