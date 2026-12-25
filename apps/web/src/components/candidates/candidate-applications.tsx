'use client';
import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useAuth } from '../../auth/auth-provider';
import {
  useOptions,
  useQuery,
  type Application,
  type Page,
  type Vacancy,
  type Named,
  formatDate,
  statusNames,
  applicationStatus,
  errorText,
  writable,
} from '../../lib/portal';
import {
  Button,
  Card,
  Modal,
  ErrorState,
  Spinner,
  Table,
  EmptyState,
  Pagination,
  Badge,
} from '../ui';
import { Activity, Comments } from '../applications/activity';
export function CandidateApplications({
  id,
  anonymized,
  sourceId,
  sourceDetail,
}: {
  id: string;
  anonymized: boolean;
  sourceId?: string | null;
  sourceDetail?: string | null;
}) {
  const { request, user } = useAuth();
  const [page, setPage] = useState(1);
  const q = useQuery<Page<Application>>(`/applications?candidate_id=${id}&limit=20&page=${page}`);
  const vacancies = useOptions<Vacancy>('/vacancies');
  const sources = useOptions<Named>('/sources?is_active=true');
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<Application | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [existing, setExisting] = useState(0);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      const result = await request<{ existing_active: Application[] }>('/applications', {
        method: 'POST',
        body: {
          candidate_id: id,
          vacancy_id: f.get('vacancy_id'),
          search_type: f.get('search_type'),
          source_id: f.get('source_id') || null,
          source_detail: f.get('source_detail') || null,
        },
      });
      setExisting(result.existing_active.length);
      setAdding(false);
      q.reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Card>
        <div className="section-heading">
          <h2>Отклики кандидата</h2>
          {writable(user?.role) && !anonymized && (
            <Button
              onClick={() => {
                setAdding(true);
                setError('');
              }}
            >
              Добавить в вакансию
            </Button>
          )}
        </div>
        {q.loading && <Spinner />}
        {q.error && <ErrorState message={q.error} onRetry={q.reload} />}{' '}
        {existing > 0 && (
          <p className="notice">
            У кандидата уже были активные отклики в этой вакансии: {existing}.
          </p>
        )}
        {q.data?.items.length ? (
          <>
            <Table headers={['Вакансия', 'Статус', 'Тип поиска', 'Дата', '']}>
              {q.data.items.map((a) => (
                <tr key={a.id}>
                  <td>
                    <Link href={'/vacancies/' + a.vacancy_id}>
                      {vacancies.data.find((v) => v.id === a.vacancy_id)?.title ??
                        a.vacancy_id.slice(0, 8)}
                    </Link>
                  </td>
                  <td>
                    <Badge>{applicationStatus(a)}</Badge>
                  </td>
                  <td>{a.search_type === 'cold' ? 'Холодный поиск' : 'Входящие отклики'}</td>
                  <td>{formatDate(a.applied_at)}</td>
                  <td>
                    <Button variant="ghost" onClick={() => setSelected(a)}>
                      История
                    </Button>
                    <Link href={`/funnel?vacancy_id=${a.vacancy_id}&search_type=${a.search_type}`}>
                      Воронка →
                    </Link>
                  </td>
                </tr>
              ))}
            </Table>
            <Pagination page={page} total={q.data.total} onChange={setPage} />
          </>
        ) : (
          !q.loading &&
          !q.error && (
            <EmptyState
              title="Откликов пока нет"
              description="Добавьте кандидата в подходящую вакансию."
            />
          )
        )}
      </Card>
      <Card>
        <Comments entityType="candidate" entityId={id} />
      </Card>
      {selected && (
        <Modal title="История отклика" onClose={() => setSelected(null)}>
          <Activity applicationId={selected.id} />
          <Comments entityType="application" entityId={selected.id} />
        </Modal>
      )}
      {adding && (
        <Modal title="Добавить в вакансию" busy={busy} onClose={() => setAdding(false)}>
          <form onSubmit={submit}>
            <label>
              Вакансия
              <select name="vacancy_id" required defaultValue="">
                <option value="" disabled>
                  Выберите вакансию
                </option>
                {vacancies.data
                  .filter((v) => v.status !== 'closed')
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.title} · {statusNames[v.status]}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Тип поиска
              <select name="search_type">
                <option value="inbound">Входящие отклики</option>
                <option value="cold">Холодный поиск</option>
              </select>
            </label>
            <label>
              Источник
              <select name="source_id" defaultValue={sourceId ?? ''}>
                <option value="">Не указан</option>
                {sources.data.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Уточнение источника
              <input name="source_detail" maxLength={255} defaultValue={sourceDetail ?? ''} />
            </label>
            {(error || vacancies.error || sources.error) && (
              <ErrorState message={error || vacancies.error || sources.error} />
            )}
            <Button type="submit" disabled={busy || !vacancies.data.length}>
              Добавить отклик
            </Button>
          </form>
        </Modal>
      )}
    </>
  );
}
