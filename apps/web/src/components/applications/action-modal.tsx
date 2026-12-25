'use client';
import { useState, type FormEvent } from 'react';
import { useAuth } from '../../auth/auth-provider';
import { type Application, type Stage, type Named, useOptions, errorText } from '../../lib/portal';
import { Modal, Button, ErrorState } from '../ui';
export type Action =
  | 'transition'
  | 'revert'
  | 'reject'
  | 'no_show'
  | 'reschedule'
  | 'no_answer'
  | 'offer'
  | 'hire'
  | 'is-result';
export const actionNames: Record<Action, string> = {
  transition: 'Переместить',
  revert: 'Вернуть',
  reject: 'Отказ',
  no_show: 'Неявка',
  reschedule: 'Перенос',
  no_answer: 'Нет ответа',
  offer: 'Оффер',
  hire: 'Выход',
  'is-result': 'Результат ИС',
};
interface Reason extends Named {
  side: string;
}
export function ActionModal({
  action,
  application,
  stages,
  onClose,
  onSaved,
}: {
  action: Action;
  application: Application;
  stages: Stage[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { request } = useAuth();
  const reasons = useOptions<Reason>('/reject-reasons?is_active=true');
  const [side, setSide] = useState('company');
  const [decision, setDecision] = useState('pending');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const current = stages.find((s) => s.id === application.current_stage_id);
  const targets = stages.filter(
    (s) =>
      s.is_active &&
      s.id !== current?.id &&
      (action === 'revert'
        ? s.order < (current?.order ?? 0)
        : s.order > (current?.order ?? 0) &&
          !stages.some(
            (between) =>
              between.is_active &&
              !between.is_optional &&
              between.order > (current?.order ?? 0) &&
              between.order < s.order,
          )),
  );
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    let endpoint: string = action;
    const body: Record<string, unknown> = {};
    const comment = String(f.get('comment') ?? '').trim();
    if (comment) body.comment = comment;
    if (action === 'transition' || action === 'revert') body.to_stage_id = f.get('to_stage_id');
    if (action === 'reject') {
      body.rejection_side = side;
      body.rejection_reason_id = f.get('rejection_reason_id');
    }
    if (['no_show', 'reschedule', 'no_answer'].includes(action)) {
      endpoint = 'event';
      body.type = action;
    }
    if (action === 'offer') {
      body.offer_decision = decision;
      if (f.get('offer_sent_at'))
        body.offer_sent_at = new Date(String(f.get('offer_sent_at'))).toISOString();
      if (f.get('offer_declined_reason'))
        body.offer_declined_reason = f.get('offer_declined_reason');
    }
    if (action === 'hire' || action === 'is-result') {
      body.is_result = f.get('is_result');
      const key = action === 'hire' ? 'exit_date' : 'is_completed_at';
      if (f.get(key)) body[key] = f.get(key);
    }
    setBusy(true);
    setError('');
    try {
      await request(`/applications/${application.id}/${endpoint}`, { method: 'POST', body });
      onSaved();
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={actionNames[action]} onClose={onClose} busy={busy}>
      <form onSubmit={submit}>
        {(action === 'transition' || action === 'revert') && (
          <>
            <label>
              Целевой этап
              <select name="to_stage_id" required defaultValue="">
                <option value="" disabled>
                  Выберите этап
                </option>
                {targets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.is_optional ? ' · необязательный' : ''}
                  </option>
                ))}
              </select>
            </label>
            {!targets.length && <p className="notice">Нет доступных этапов в этом направлении.</p>}
          </>
        )}
        {action === 'reject' && (
          <>
            <label>
              Сторона
              <select value={side} onChange={(e) => setSide(e.target.value)}>
                <option value="company">Компания</option>
                <option value="candidate">Кандидат</option>
              </select>
            </label>
            <label>
              Причина отказа
              <select key={side} name="rejection_reason_id" required defaultValue="">
                <option value="" disabled>
                  Выберите причину
                </option>
                {reasons.data
                  .filter((r) => r.side === side || r.side === 'any')
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
              </select>
            </label>
            {reasons.error && <ErrorState message={reasons.error} />}
          </>
        )}
        {action === 'offer' && (
          <>
            <label>
              Дата отправки оффера
              <input name="offer_sent_at" type="datetime-local" />
            </label>
            <label>
              Решение
              <select value={decision} onChange={(e) => setDecision(e.target.value)}>
                <option value="pending">Ожидает решения</option>
                <option value="accepted">Принят</option>
                <option value="declined">Отклонён</option>
              </select>
            </label>
            {decision === 'declined' && (
              <label>
                Причина отказа от оффера
                <textarea name="offer_declined_reason" required maxLength={10000} />
              </label>
            )}
          </>
        )}
        {(action === 'hire' || action === 'is-result') && (
          <>
            <label>
              {action === 'hire' ? 'Дата выхода' : 'Дата завершения ИС'}
              <input
                name={action === 'hire' ? 'exit_date' : 'is_completed_at'}
                type="date"
                required={action === 'hire'}
              />
            </label>
            <label>
              Результат ИС
              <select name="is_result" defaultValue={application.is_result ?? 'pending'}>
                <option value="pending">В процессе</option>
                <option value="passed">Пройден</option>
                <option value="failed">Не пройден</option>
                <option value="early_termination">Досрочное прекращение</option>
              </select>
            </label>
          </>
        )}
        {!['offer', 'hire', 'is-result'].includes(action) && (
          <label>
            Комментарий{action === 'revert' ? ' (обязательно)' : ''}
            <textarea name="comment" required={action === 'revert'} maxLength={10000} />
          </label>
        )}
        {error && <ErrorState message={error} />}
        <div className="modal-actions">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Отмена
          </Button>
          <Button
            type="submit"
            variant={action === 'reject' ? 'danger' : 'primary'}
            disabled={busy || (['transition', 'revert'].includes(action) && !targets.length)}
          >
            {busy ? 'Сохранение…' : 'Подтвердить'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
