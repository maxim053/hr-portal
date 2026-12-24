'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '../../auth/auth-provider';
import { type Candidate, workFormats } from './candidate-types';
import { candidateError } from './use-candidate-dictionaries';
import { CandidateForm } from './candidate-form';

function externalLink(url: string | null) {
  return url && /^https?:\/\//i.test(url) ? (
    <a href={url} target="_blank" rel="noopener noreferrer">
      {url}
    </a>
  ) : (
    '—'
  );
}
const time = (value: string | null) => (value ? new Date(value).toLocaleString('ru-RU') : '—');

export function CandidateCard({ id }: { id: string }) {
  const { request, user } = useAuth();
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    request<Candidate>(`/candidates/${id}`)
      .then((candidate) => {
        if (active) {
          setCandidate(candidate);
          setError('');
        }
      })
      .catch((error) => {
        if (active) setError(candidateError(error));
      });
    return () => {
      active = false;
    };
  }, [id, request]);
  const writable = user && ['admin', 'hr'].includes(user.role);
  return (
    <main className="candidate-card">
      <Link href="/candidates">← К списку кандидатов</Link>
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : !candidate ? (
        <p role="status">Загрузка карточки…</p>
      ) : (
        <>
          <h1>{candidate.full_name}</h1>
          <p className={`consent-badge ${candidate.consent_pd ? 'consent-yes' : 'consent-no'}`}>
            {candidate.consent_pd ? 'Согласие ПДн отмечено' : 'Согласие ПДн не отмечено'}
          </p>
          {editing && writable ? (
            <CandidateForm
              candidate={candidate}
              onSaved={(saved) => {
                setCandidate(saved);
                setEditing(false);
              }}
              onCancel={() => setEditing(false)}
            />
          ) : (
            <>
              {writable && <button onClick={() => setEditing(true)}>Редактировать</button>}
              <dl>
                <dt>Email</dt>
                <dd>{candidate.email ?? '—'}</dd>
                <dt>Телефон</dt>
                <dd>{candidate.phone ?? '—'}</dd>
                <dt>Город</dt>
                <dd>{candidate.city ?? '—'}</dd>
                {user?.role !== 'manager' && (
                  <>
                    <dt>Зарплатные ожидания</dt>
                    <dd>{candidate.salary_expectation ?? '—'}</dd>
                  </>
                )}
                <dt>Формат работы</dt>
                <dd>{candidate.work_format ? workFormats[candidate.work_format] : '—'}</dd>
                <dt>Источник</dt>
                <dd>{candidate.source?.name ?? '—'}</dd>
                <dt>Уточнение источника</dt>
                <dd>{candidate.source_detail ?? '—'}</dd>
                <dt>Теги</dt>
                <dd>{candidate.tags.map((tag) => tag.name).join(', ') || '—'}</dd>
                <dt>Навыки</dt>
                <dd>{candidate.skills.join(', ') || '—'}</dd>
                <dt>Ссылка на резюме</dt>
                <dd>{externalLink(candidate.resume_url)}</dd>
                <dt>Текст резюме</dt>
                <dd className="preserve-text">{candidate.resume_text ?? '—'}</dd>
                <dt>Портфолио</dt>
                <dd>{externalLink(candidate.portfolio_url)}</dd>
                <dt>Опыт</dt>
                <dd className="preserve-text">{candidate.experience_summary ?? '—'}</dd>
                <dt>Дата согласия</dt>
                <dd>{time(candidate.consent_pd_at)}</dd>
                <dt>Источник согласия</dt>
                <dd>{candidate.consent_source ?? '—'}</dd>
                <dt>Срок хранения до</dt>
                <dd>{candidate.pd_retention_until ?? '—'}</dd>
                <dt>Обезличен</dt>
                <dd>{candidate.is_anonymized ? 'Да' : 'Нет'}</dd>
                <dt>Дата обезличивания</dt>
                <dd>{time(candidate.anonymized_at)}</dd>
                <dt>Создан</dt>
                <dd>{time(candidate.created_at)}</dd>
                <dt>Обновлён</dt>
                <dd>{time(candidate.updated_at)}</dd>
              </dl>
            </>
          )}
          <section>
            <h2>Возможные дубли</h2>
            {candidate.possible_duplicates?.length ? (
              <ul>
                {candidate.possible_duplicates.map((other) => (
                  <li key={other.id}>
                    <Link href={`/candidates/${other.id}`}>{other.full_name}</Link> — совпадение:{' '}
                    {other.matched_by}; {other.email ?? 'без email'};{' '}
                    {other.phone ?? 'без телефона'}
                  </li>
                ))}
              </ul>
            ) : (
              <p>Совпадений по email или телефону нет.</p>
            )}
          </section>
        </>
      )}
    </main>
  );
}
