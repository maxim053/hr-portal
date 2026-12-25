'use client';
import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useAuth } from '../../auth/auth-provider';
import { useOptions, type Named, errorText } from '../../lib/portal';
import { Modal, Button, ErrorState } from '../ui';
export function QuickCandidate({
  vacancyId,
  searchType,
  onClose,
  onSaved,
}: {
  vacancyId: string;
  searchType: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { request } = useAuth();
  const sources = useOptions<Named>('/sources?is_active=true');
  const [candidateId, setCandidateId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      let id = candidateId;
      if (!id) {
        const candidate = await request<{ id: string }>('/candidates', {
          method: 'POST',
          body: {
            full_name: f.get('full_name'),
            email: f.get('email') || null,
            phone: f.get('phone') || null,
            city: f.get('city') || null,
            source_id: f.get('source_id') || null,
            consent_pd: f.get('consent_pd') === 'on',
            consent_pd_at: f.get('consent_pd') === 'on' ? new Date().toISOString() : null,
          },
        });
        id = candidate.id;
        setCandidateId(id);
      }
      await request('/applications', {
        method: 'POST',
        body: {
          candidate_id: id,
          vacancy_id: vacancyId,
          search_type: f.get('search_type'),
          source_id: f.get('source_id') || null,
        },
      });
      onSaved();
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Создать кандидата и добавить в вакансию" busy={busy} onClose={onClose}>
      <form onSubmit={submit}>
        <fieldset disabled={busy || !!candidateId}>
          <label>
            ФИО
            <input name="full_name" required maxLength={255} />
          </label>
          <label>
            Email
            <input name="email" type="email" maxLength={320} />
          </label>
          <label>
            Телефон
            <input name="phone" type="tel" maxLength={64} />
          </label>
          <label>
            Город
            <input name="city" maxLength={255} />
          </label>
          <label>
            <input name="consent_pd" type="checkbox" /> Согласие на обработку ПДн получено
          </label>
        </fieldset>
        <label>
          Источник
          <select name="source_id">
            <option value="">Не указан</option>
            {sources.data.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Тип поиска
          <select name="search_type" defaultValue={searchType}>
            <option value="inbound">Входящие отклики</option>
            <option value="cold">Холодный поиск</option>
          </select>
        </label>
        {candidateId && (
          <p>
            Кандидат создан. При повторной отправке будет добавлен только отклик.{' '}
            <Link href={'/candidates/' + candidateId}>Открыть карточку и возможные дубли</Link>
          </p>
        )}
        {(error || sources.error) && <ErrorState message={error || sources.error} />}
        <Button type="submit" disabled={busy}>
          {busy
            ? 'Сохранение…'
            : candidateId
              ? 'Повторить добавление отклика'
              : 'Создать и добавить'}
        </Button>
      </form>
    </Modal>
  );
}
