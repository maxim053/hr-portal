'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '../../auth/auth-provider';
import {
  useQuery,
  useOptions,
  type Vacancy,
  type Stage,
  type Period,
  type Named,
  formatDate,
  statusNames,
  priorityNames,
  stageNames,
  errorText,
  writable,
} from '../../lib/portal';
import {
  Card,
  PageHeader,
  Button,
  Table,
  Badge,
  Modal,
  ErrorState,
  Spinner,
  EmptyState,
} from '../ui';
import { VacancyForm } from './vacancy-form';
import { Comments } from '../applications/activity';
export function VacancyDetail({ id }: { id: string }) {
  const { request, user } = useAuth();
  const router = useRouter();
  const q = useQuery<Vacancy>('/vacancies/' + id);
  const departments = useQuery<Named[]>('/departments');
  const people = useQuery<Named[]>(user?.role !== 'interviewer' ? '/users' : null);
  const periods = useOptions<Period>('/reporting-periods');
  const [edit, setEdit] = useState(false);
  const [status, setStatus] = useState(false);
  const [stage, setStage] = useState<Stage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const v = q.data;
  async function copy() {
    setBusy(true);
    setError('');
    try {
      const result = await request<Vacancy>(`/vacancies/${id}/copy`, { method: 'POST' });
      router.push('/vacancies/' + result.id);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function change(e: FormEvent<HTMLFormElement>, kind: 'stage' | 'status') {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      const result = await request<Vacancy>(
        kind === 'status' ? `/vacancies/${id}/status` : `/vacancies/${id}/stages/${stage?.id}`,
        {
          method: kind === 'status' ? 'POST' : 'PATCH',
          body:
            kind === 'status'
              ? { status: f.get('status'), ...(f.get('reason') ? { reason: f.get('reason') } : {}) }
              : {
                  name: f.get('name'),
                  order: Number(f.get('order')),
                  is_optional: f.get('is_optional') === 'on',
                  is_active: f.get('is_active') === 'on',
                  maps_to_analytic_stage: f.get('maps_to_analytic_stage'),
                },
        },
      );
      setStatus(false);
      setStage(null);
      if (kind === 'status' && result.id !== id) router.push('/vacancies/' + result.id);
      else q.reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  if (q.loading) return <Spinner />;
  if (q.error) return <ErrorState message={q.error} onRetry={q.reload} />;
  if (!v) return null;
  return (
    <main>
      <Link href="/vacancies">← Вакансии</Link>
      {writable(user?.role) && v?.status !== 'closed' && (
        <Link className="button secondary" href={`/funnel?vacancy_id=${id}&create=1`}>
          Создать кандидата и добавить в вакансию
        </Link>
      )}
      <PageHeader
        title={v.title}
        description={departments.data?.find((d) => d.id === v.department_id)?.name}
        actions={
          <>
            <Link className="button" href={'/funnel?vacancy_id=' + id}>
              Открыть воронку →
            </Link>
            {writable(user?.role) && (
              <>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    setStatus(true);
                    setError('');
                  }}
                >
                  Сменить статус
                </Button>
                <Button variant="secondary" disabled={busy} onClick={() => void copy()}>
                  Копировать
                </Button>
              </>
            )}
          </>
        }
      />
      {error && !status && !stage && <ErrorState message={error} />}{' '}
      {edit ? (
        <VacancyForm
          vacancy={v}
          onSaved={() => {
            setEdit(false);
            q.reload();
          }}
          onCancel={() => setEdit(false)}
        />
      ) : (
        <Card>
          <div className="section-heading">
            <div className="row-actions">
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
              <Badge>{priorityNames[v.priority]}</Badge>
            </div>
            {writable(user?.role) && (
              <Button variant="ghost" onClick={() => setEdit(true)}>
                Редактировать
              </Button>
            )}
          </div>
          <dl className="detail-grid">
            {[
              ['Позиции', v.positions_count],
              ['Открыта', formatDate(v.opened_at)],
              ['Плановое закрытие', formatDate(v.planned_close_at)],
              ['Фактическое закрытие', formatDate(v.actual_close_at)],
              [
                'Ответственный HR',
                v.hr_owner_name ??
                  people.data?.find((p) => p.id === v.hr_owner_id)?.name ??
                  (v.hr_owner_id === user?.id ? user.name : v.hr_owner_id),
              ],
              [
                'Руководитель',
                v.hiring_manager_name ??
                  people.data?.find((p) => p.id === v.hiring_manager_id)?.name ??
                  (v.hiring_manager_id === user?.id ? user.name : v.hiring_manager_id),
              ],
              ...(user?.role !== 'manager'
                ? [['Зарплата', `${v.salary_min ?? '—'} – ${v.salary_max ?? '—'} ${v.currency}`]]
                : []),
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {(['description', 'requirements', 'evaluation_criteria', 'opening_reason'] as const).map(
            (key, i) =>
              v[key] && (
                <div key={key}>
                  <dt>{['Описание', 'Требования', 'Критерии оценки', 'Причина открытия'][i]}</dt>
                  <dd className="preserve-text">{v[key]}</dd>
                </div>
              ),
          )}
        </Card>
      )}
      <Card>
        <h2>Этапы вакансии</h2>
        <Table headers={['Порядок', 'Этап', 'Аналитический этап', 'Условия', '']}>
          {[...v.stages]
            .sort((a, b) => a.order - b.order)
            .map((s) => (
              <tr key={s.id}>
                <td>{s.order}</td>
                <td>{s.name}</td>
                <td>{stageNames[s.maps_to_analytic_stage]}</td>
                <td>
                  <Badge>{s.is_optional ? 'Необязательный' : 'Обязательный'}</Badge>{' '}
                  {!s.is_active && <Badge tone="warning">Неактивен</Badge>}
                </td>
                <td>
                  {writable(user?.role) && (
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setStage(s);
                        setError('');
                      }}
                    >
                      Изменить этап
                    </Button>
                  )}
                </td>
              </tr>
            ))}
        </Table>
      </Card>
      <div className="split-grid">
        <Card>
          <h2>История статусов</h2>
          {v.status_history.length ? (
            <div className="timeline">
              {v.status_history.map((h) => (
                <div className="timeline-item" key={h.id}>
                  <strong>
                    {h.from_status ? statusNames[h.from_status] + ' → ' : ''}
                    {statusNames[h.to_status]}
                  </strong>
                  <p>{h.reason ?? 'Без комментария'}</p>
                  <small>{formatDate(h.changed_at)}</small>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="История пуста" />
          )}
        </Card>
        <Card>
          <h2>План найма</h2>
          {v.hiring_plan.length ? (
            <Table headers={['Период', 'План, чел.']}>
              {v.hiring_plan.map((p) => (
                <tr key={p.id}>
                  <td>{periods.data.find((x) => x.id === p.period_id)?.name ?? p.period_id}</td>
                  <td>{p.planned_positions}</td>
                </tr>
              ))}
            </Table>
          ) : (
            <EmptyState title="План ещё не задан" />
          )}
          {writable(user?.role) && <Link href="/integrations">Импортировать план →</Link>}
        </Card>
      </div>
      <Card>
        <Comments entityType="vacancy" entityId={id} />
      </Card>
      {status && (
        <Modal title="Сменить статус вакансии" onClose={() => setStatus(false)} busy={busy}>
          <form onSubmit={(e) => void change(e, 'status')}>
            <label>
              Новый статус
              <select name="status" defaultValue={v.status}>
                {['open', 'active_search', 'monitoring', 'paused', 'closed'].map((s) => (
                  <option key={s} value={s}>
                    {statusNames[s]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Причина
              <textarea name="reason" maxLength={10000} />
              <small>Обязательна для приостановки и закрытия.</small>
            </label>
            {v.status === 'closed' && (
              <p className="notice">Повторное открытие создаст новую вакансию со связью на эту.</p>
            )}
            {error && <ErrorState message={error} />}
            <Button type="submit" disabled={busy}>
              Сохранить статус
            </Button>
          </form>
        </Modal>
      )}
      {stage && (
        <Modal title="Изменить этап" onClose={() => setStage(null)} busy={busy}>
          <form onSubmit={(e) => void change(e, 'stage')}>
            <label>
              Название
              <input name="name" required maxLength={255} defaultValue={stage.name} />
            </label>
            <label>
              Порядок
              <input name="order" type="number" min="0" required defaultValue={stage.order} />
            </label>
            <label>
              Аналитический этап
              <select name="maps_to_analytic_stage" defaultValue={stage.maps_to_analytic_stage}>
                {Object.entries(stageNames)
                  .filter(([k]) => k !== 'VIEWS')
                  .map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
              </select>
            </label>
            <label className="checkbox">
              <input name="is_optional" type="checkbox" defaultChecked={stage.is_optional} />
              Необязательный этап
            </label>
            <label className="checkbox">
              <input name="is_active" type="checkbox" defaultChecked={stage.is_active} />
              Активен
            </label>
            {error && <ErrorState message={error} />}
            <Button type="submit" disabled={busy}>
              Сохранить этап
            </Button>
          </form>
        </Modal>
      )}
    </main>
  );
}
