'use client';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '../../auth/auth-provider';
import { Access } from '../../components/layout/app-shell';
import {
  PageHeader,
  Card,
  Button,
  Tabs,
  Table,
  Pagination,
  Badge,
  Modal,
  ErrorState,
  EmptyState,
  Spinner,
  Avatar,
} from '../../components/ui';
import {
  useOptions,
  useQuery,
  type Vacancy,
  type Application,
  type Page,
  type Named,
  queryString,
  statusNames,
  applicationStatus,
  errorText,
  formatDate,
  writable,
} from '../../lib/portal';
import { usePeople } from '../../components/applications/use-people';
import { ActionModal, actionNames, type Action } from '../../components/applications/action-modal';
import { QuickCandidate } from '../../components/candidates/quick-candidate';
import { Activity, Comments } from '../../components/applications/activity';
function Funnel() {
  const router = useRouter();
  const params = useSearchParams();
  const { user, request } = useAuth();
  const vacancies = useOptions<Vacancy>('/vacancies');
  const sources = useOptions<Named>('/sources');
  const vacancyId = params.get('vacancy_id') ?? vacancies.data[0]?.id ?? '';
  const searchType = params.get('search_type') === 'cold' ? 'cold' : 'inbound';
  const view = params.get('view') === 'list' ? 'list' : 'kanban';
  const status = view === 'kanban' ? 'active' : (params.get('status') ?? 'active');
  const page = Math.max(1, Number(params.get('page')) || 1);
  const vacancy = useQuery<Vacancy>(vacancyId ? '/vacancies/' + vacancyId : null);
  const q = useQuery<Page<Application>>(
    vacancyId
      ? '/applications?' +
          queryString({ vacancy_id: vacancyId, search_type: searchType, status, page, limit: 100 })
      : null,
  );
  const people = usePeople(q.data?.items);
  const [creating, setCreating] = useState(params.get('create') === '1');
  const [quickBusy, setQuickBusy] = useState('');
  const [quickError, setQuickError] = useState('');
  const [selected, setSelected] = useState<Application | null>(null);
  const [action, setAction] = useState<{ kind: Action; app: Application } | null>(null);
  const stages = [...(vacancy.data?.stages ?? [])].sort((a, b) => a.order - b.order);
  function change(changes: Record<string, string>) {
    router.replace(
      '/funnel?' +
        queryString({
          vacancy_id: vacancyId,
          search_type: searchType,
          view,
          status: params.get('status') ?? 'active',
          ...changes,
        }),
    );
  }
  const choose = (a: Application, kind: Action) => setAction({ app: a, kind });
  async function next(a: Application) {
    const current = stages.find((s) => s.id === a.current_stage_id);
    const target = stages.find((s) => s.is_active && s.order > (current?.order ?? 0));
    if (!target) return;
    setQuickBusy(a.id);
    setQuickError('');
    try {
      await request(`/applications/${a.id}/transition`, {
        method: 'POST',
        body: { to_stage_id: target.id },
      });
      q.reload();
    } catch (e) {
      setQuickError(errorText(e));
    } finally {
      setQuickBusy('');
    }
  }
  function actions(a: Application) {
    return (
      writable(user?.role) && (
        <div className="row-actions">
          {a.status === 'active' && (
            <Button
              disabled={
                !!quickBusy ||
                !stages.some(
                  (s) =>
                    s.is_active &&
                    s.order > (stages.find((c) => c.id === a.current_stage_id)?.order ?? 0),
                )
              }
              onClick={() => void next(a)}
            >
              Следующий этап
            </Button>
          )}
          {(a.status === 'active'
            ? [
                'transition',
                'revert',
                'reject',
                'no_show',
                'reschedule',
                'no_answer',
                'offer',
                'hire',
              ]
            : a.status === 'hired'
              ? ['is-result']
              : []
          ).map((k) => (
            <Button
              key={k}
              variant={k === 'reject' ? 'ghost' : 'secondary'}
              onClick={() => choose(a, k as Action)}
            >
              {actionNames[k as Action]}
            </Button>
          ))}
        </div>
      )
    );
  }
  function person(a: Application) {
    return (
      <div className="person">
        <Avatar name={people.people[a.candidate_id]?.full_name ?? 'К'} />
        <div>
          <Link href={'/candidates/' + a.candidate_id}>
            {people.people[a.candidate_id]?.full_name ?? 'Кандидат #' + a.candidate_id.slice(0, 8)}
          </Link>
          <small>{people.people[a.candidate_id]?.city ?? 'Город не указан'}</small>
        </div>
      </div>
    );
  }
  return (
    <main>
      <PageHeader
        title="Воронка подбора"
        description="Каждый отклик — следующий шаг к вашей команде."
        actions={
          vacancyId && (
            <Link className="button secondary" href={'/vacancies/' + vacancyId}>
              Карточка вакансии ↗
            </Link>
          )
        }
      />
      {writable(user?.role) && vacancyId && vacancy.data?.status !== 'closed' && (
        <Button onClick={() => setCreating(true)}>Создать кандидата и добавить</Button>
      )}
      {creating && vacancyId && (
        <QuickCandidate
          vacancyId={vacancyId}
          searchType={searchType}
          onClose={() => setCreating(false)}
          onSaved={() => {
            q.reload();
            change({ view: 'kanban', page: '1' });
          }}
        />
      )}
      <Card>
        {quickError && <ErrorState message={quickError} />}
        <div className="filters">
          <label>
            Вакансия
            <select
              value={vacancyId}
              onChange={(e) => change({ vacancy_id: e.target.value, page: '1' })}
            >
              <option value="" disabled>
                Выберите вакансию
              </option>
              {vacancies.data.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Тип поиска
            <select
              value={searchType}
              onChange={(e) => change({ search_type: e.target.value, page: '1' })}
            >
              <option value="inbound">Входящие отклики</option>
              <option value="cold">Холодный поиск</option>
            </select>
          </label>
          {view === 'list' && (
            <label>
              Статус отклика
              <select
                value={status}
                onChange={(e) => change({ status: e.target.value, page: '1' })}
              >
                <option value="">Все статусы</option>
                {['active', 'rejected', 'hired', 'withdrawn'].map((s) => (
                  <option key={s} value={s}>
                    {statusNames[s]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <Tabs
          value={view}
          onChange={(v) => change({ view: v, page: '1' })}
          items={[
            { value: 'kanban', label: '▥ Kanban' },
            { value: 'list', label: '☷ Список' },
          ]}
        />
        {(q.error || vacancy.error || vacancies.error || people.error) && (
          <ErrorState
            message={q.error || vacancy.error || vacancies.error || people.error}
            onRetry={q.reload}
          />
        )}{' '}
        {q.loading || vacancy.loading ? (
          <Spinner />
        ) : !vacancyId ? (
          <EmptyState title="Нет доступных вакансий" />
        ) : view === 'kanban' ? (
          <>
            <p className="muted">
              Активные отклики. Неявки, переносы и отсутствие ответа отмечаются счётчиками.
            </p>
            {q.data && q.data.total > 100 && (
              <p className="notice">
                Показаны только 100 откликов текущей страницы из {q.data.total}. Колонки отражают
                эту страницу.
              </p>
            )}
            <div className="kanban">
              {stages.map((s) => (
                <section className="kanban-column" key={s.id}>
                  <h3>
                    {s.name}
                    <Badge>
                      {q.data?.items.filter((a) => a.current_stage_id === s.id).length ?? 0}
                    </Badge>
                  </h3>
                  {q.data?.items
                    .filter((a) => a.current_stage_id === s.id)
                    .map((a) => (
                      <article className="application-card" key={a.id}>
                        {person(a)}
                        <p className="muted">
                          {sources.data.find((s) => s.id === a.source_id)?.name ??
                            'Источник не указан'}{' '}
                          · {formatDate(a.applied_at)}
                        </p>
                        <div className="counter-row">
                          <span title="Неявки">Неявки {a.no_show_count}</span>
                          <span title="Переносы">Переносы {a.reschedule_count}</span>
                          <span title="Нет ответа">Без ответа {a.no_answer_count}</span>
                        </div>
                        <Button variant="ghost" onClick={() => setSelected(a)}>
                          История и комментарии →
                        </Button>
                        {actions(a)}
                      </article>
                    ))}
                  {!q.data?.items.some((a) => a.current_stage_id === s.id) && (
                    <p className="muted">Пока нет откликов</p>
                  )}
                </section>
              ))}
            </div>
          </>
        ) : q.data?.items.length ? (
          <Table headers={['Кандидат', 'Этап', 'Статус', 'Источник', 'Дата', 'Действия']}>
            {q.data.items.map((a) => (
              <tr key={a.id}>
                <td>{person(a)}</td>
                <td>{stages.find((s) => s.id === a.current_stage_id)?.name ?? '—'}</td>
                <td>
                  <Badge
                    tone={
                      a.status === 'hired'
                        ? 'success'
                        : a.status === 'rejected'
                          ? 'danger'
                          : 'neutral'
                    }
                  >
                    {applicationStatus(a)}
                  </Badge>
                </td>
                <td>{sources.data.find((s) => s.id === a.source_id)?.name ?? '—'}</td>
                <td>{formatDate(a.applied_at)}</td>
                <td>
                  <Button variant="ghost" onClick={() => setSelected(a)}>
                    Подробнее
                  </Button>
                  {actions(a)}
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <EmptyState
            title="Откликов пока нет"
            description="Добавьте кандидата в вакансию из его карточки."
          />
        )}
        {q.data && (
          <Pagination
            limit={100}
            total={q.data.total}
            page={page}
            onChange={(p) => change({ page: String(p) })}
          />
        )}
      </Card>
      {action && (
        <ActionModal
          action={action.kind}
          application={action.app}
          stages={stages}
          onClose={() => setAction(null)}
          onSaved={() => {
            q.reload();
            if (action.kind === 'reject' || action.kind === 'hire')
              change({
                view: 'list',
                status: action.kind === 'reject' ? 'rejected' : 'hired',
                page: '1',
              });
          }}
        />
      )}{' '}
      {selected && (
        <Modal title="Отклик кандидата" onClose={() => setSelected(null)}>
          <p>
            <Link href={'/candidates/' + selected.candidate_id}>
              {people.people[selected.candidate_id]?.full_name ?? 'Карточка кандидата'} ↗
            </Link>
          </p>
          <Activity applicationId={selected.id} stages={stages} />
          <Comments entityType="application" entityId={selected.id} />
        </Modal>
      )}
    </main>
  );
}
export default function Page() {
  return (
    <Access>
      <Suspense fallback={<Spinner />}>
        <Funnel />
      </Suspense>
    </Access>
  );
}
