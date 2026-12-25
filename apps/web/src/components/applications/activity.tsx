'use client';
import { useState, type FormEvent } from 'react';
import { useAuth } from '../../auth/auth-provider';
import {
  useQuery,
  type TimelineEntry,
  type Stage,
  eventNames,
  formatDate,
  errorText,
} from '../../lib/portal';
import { Button, ErrorState, Spinner, EmptyState } from '../ui';
export function Activity({
  applicationId,
  stages = [],
}: {
  applicationId: string;
  stages?: Stage[];
}) {
  const q = useQuery<TimelineEntry[]>(`/applications/${applicationId}/timeline`);
  return (
    <>
      <h3>История отклика</h3>
      {q.loading && <Spinner />}
      {q.error && <ErrorState message={q.error} onRetry={q.reload} />}
      <div className="timeline">
        {q.data?.map((e) => (
          <div className="timeline-item" key={e.kind + e.id}>
            <strong>
              {e.event_type === 'reject'
                ? `Отказ (${e.rejection_side === 'company' ? 'со стороны компании' : 'со стороны кандидата'}): ${e.reason_name ?? 'Причина не указана'}`
                : e.event_type === 'offer'
                  ? `Оффер ${e.offer_decision === 'accepted' ? 'принят' : e.offer_decision === 'declined' ? 'отклонён' : 'отправлен'}${e.offer_declined_reason ? ': ' + e.offer_declined_reason : ''}`
                  : e.event_type === 'hire'
                    ? `Выход: ${formatDate(e.exit_date)}`
                    : (eventNames[e.event_type ?? 'comment'] ?? e.event_type)}
            </strong>
            <small> · {new Date(e.occurred_at).toLocaleString('ru-RU')}</small>
            {e.to_stage_id && (
              <p className="muted">
                {stages.find((s) => s.id === e.to_stage_id)?.name ??
                  'Этап ' + e.to_stage_id.slice(0, 8)}
              </p>
            )}
            {(e.comment || e.text) && <p className="preserve-text">{e.comment ?? e.text}</p>}
            {e.duration_on_prev_stage_seconds != null && (
              <small>
                На предыдущем этапе: {Math.round(e.duration_on_prev_stage_seconds / 60)} мин.
              </small>
            )}
          </div>
        ))}
      </div>
      {q.data?.length === 0 && <EmptyState title="История пока пуста" />}
    </>
  );
}
interface Comment {
  id: string;
  text: string;
  created_at: string;
  author_id: string;
  is_internal: boolean;
}
export function Comments({
  entityType,
  entityId,
}: {
  entityType: 'candidate' | 'application' | 'vacancy';
  entityId: string;
}) {
  const { request, user } = useAuth();
  const q = useQuery<Comment[]>(`/comments?entity_type=${entityType}&entity_id=${entityId}`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await request('/comments', {
        method: 'POST',
        body: { entity_type: entityType, entity_id: entityId, text, is_internal: true },
      });
      setText('');
      q.reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <h3>Комментарии</h3>
      {q.loading && <Spinner />}
      {q.error && <ErrorState message={q.error} onRetry={q.reload} />}
      <div>
        {q.data?.map((c) => (
          <div key={c.id} className="comment">
            <small>
              {c.author_id === user?.id ? user.name : 'Автор #' + c.author_id.slice(0, 8)} ·{' '}
              {formatDate(c.created_at)} · {c.is_internal ? 'Внутренний' : 'Общий'}
            </small>
            <p className="preserve-text">{c.text}</p>
          </div>
        ))}
        {q.data?.length === 0 && <p className="muted">Комментариев пока нет.</p>}
      </div>
      <form onSubmit={submit}>
        <label>
          Новый комментарий
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            required
            maxLength={10000}
          />
        </label>
        {error && <ErrorState message={error} />}
        <div>
          <Button type="submit" disabled={busy || !text.trim()}>
            Добавить комментарий
          </Button>
        </div>
      </form>
    </>
  );
}
