'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '../../auth/auth-provider';
import { type Candidate, workFormats } from './candidate-types';
import { candidateError, useCandidateDictionaries } from './use-candidate-dictionaries';

function localDateTime(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  const part = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}T${part(date.getHours())}:${part(date.getMinutes())}`;
}

export function CandidateForm({
  candidate,
  onSaved,
  onCancel,
}: {
  candidate?: Candidate;
  onSaved?: (candidate: Candidate) => void;
  onCancel?: () => void;
}) {
  const { request } = useAuth();
  const router = useRouter();
  const dictionaries = useCandidateDictionaries();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const nullable = (name: string) => String(values.get(name) ?? '').trim() || null;
    const body = {
      full_name: values.get('full_name'),
      email: nullable('email'),
      phone: nullable('phone'),
      city: nullable('city'),
      resume_url: nullable('resume_url'),
      resume_text: nullable('resume_text'),
      portfolio_url: nullable('portfolio_url'),
      experience_summary: nullable('experience_summary'),
      skills: String(values.get('skills') ?? '').split(/[,\n]/),
      salary_expectation:
        nullable('salary_expectation') === null ? null : Number(values.get('salary_expectation')),
      work_format: nullable('work_format'),
      source_id: nullable('source_id'),
      source_detail: nullable('source_detail'),
      tag_ids: values.getAll('tag_ids'),
      consent_pd: values.get('consent_pd') === 'on',
      consent_pd_at: nullable('consent_pd_at')
        ? new Date(String(values.get('consent_pd_at'))).toISOString()
        : null,
      consent_source: nullable('consent_source'),
      pd_retention_until: nullable('pd_retention_until'),
    };
    setBusy(true);
    setError('');
    try {
      const saved = await request<Candidate>(
        candidate ? `/candidates/${candidate.id}` : '/candidates',
        { method: candidate ? 'PATCH' : 'POST', body },
      );
      if (onSaved) onSaved(saved);
      else router.push(`/candidates/${saved.id}`);
    } catch (error) {
      setError(candidateError(error));
    } finally {
      setBusy(false);
    }
  }
  if (dictionaries.loading) return <p role="status">Загрузка справочников…</p>;
  if (dictionaries.error)
    return (
      <p role="alert" className="error">
        {dictionaries.error}
      </p>
    );
  return (
    <form className="candidate-form" onSubmit={submit}>
      <fieldset disabled={busy}>
        <legend>Основные сведения</legend>
        <label>
          ФИО
          <input
            name="full_name"
            required
            maxLength={255}
            defaultValue={candidate?.full_name ?? ''}
          />
        </label>
        <label>
          Email
          <input name="email" type="email" maxLength={320} defaultValue={candidate?.email ?? ''} />
        </label>
        <label>
          Телефон
          <input name="phone" type="tel" defaultValue={candidate?.phone ?? ''} />
        </label>
        <label>
          Город
          <input name="city" maxLength={255} defaultValue={candidate?.city ?? ''} />
        </label>
        <label>
          Зарплатные ожидания
          <input
            name="salary_expectation"
            type="number"
            min="0"
            max="2147483647"
            step="1"
            defaultValue={candidate?.salary_expectation ?? ''}
          />
        </label>
        <label>
          Формат работы
          <select name="work_format" defaultValue={candidate?.work_format ?? ''}>
            <option value="">Не указан</option>
            {Object.entries(workFormats).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Источник
          <select name="source_id" defaultValue={candidate?.source_id ?? ''}>
            <option value="">Не указан</option>
            {dictionaries.sources.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
                {item.is_active ? '' : ' (неактивен)'}
              </option>
            ))}
          </select>
        </label>
        <label>
          Уточнение источника
          <input
            name="source_detail"
            maxLength={255}
            defaultValue={candidate?.source_detail ?? ''}
          />
        </label>
        <label>
          Теги
          <select
            name="tag_ids"
            multiple
            size={5}
            defaultValue={candidate?.tags.map((tag) => tag.id) ?? []}
          >
            {dictionaries.tags.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
                {item.is_active ? '' : ' (неактивен)'}
              </option>
            ))}
          </select>
        </label>
        <small>Для выбора нескольких тегов удерживайте Ctrl или ⌘.</small>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Опыт и материалы</legend>
        <label>
          Ссылка на резюме
          <input name="resume_url" type="url" defaultValue={candidate?.resume_url ?? ''} />
        </label>
        <label>
          Текст резюме
          <textarea name="resume_text" rows={5} defaultValue={candidate?.resume_text ?? ''} />
        </label>
        <label>
          Ссылка на портфолио
          <input name="portfolio_url" type="url" defaultValue={candidate?.portfolio_url ?? ''} />
        </label>
        <label>
          Краткое описание опыта
          <textarea
            name="experience_summary"
            rows={4}
            defaultValue={candidate?.experience_summary ?? ''}
          />
        </label>
        <label>
          Навыки (через запятую или с новой строки)
          <textarea name="skills" rows={3} defaultValue={candidate?.skills.join('\n') ?? ''} />
        </label>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Персональные данные — 152-ФЗ</legend>
        <label className="checkbox">
          <input
            name="consent_pd"
            type="checkbox"
            defaultChecked={candidate?.consent_pd ?? false}
          />
          Согласие на обработку ПДн
        </label>
        <label>
          Дата согласия (местное время)
          <input
            name="consent_pd_at"
            type="datetime-local"
            defaultValue={localDateTime(candidate?.consent_pd_at)}
          />
        </label>
        <label>
          Источник согласия
          <input
            name="consent_source"
            maxLength={255}
            defaultValue={candidate?.consent_source ?? ''}
          />
        </label>
        <label>
          Срок хранения до
          <input
            name="pd_retention_until"
            type="date"
            defaultValue={candidate?.pd_retention_until ?? ''}
          />
        </label>
      </fieldset>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="row-actions">
        <button disabled={busy} type="submit">
          {busy ? 'Сохранение…' : candidate ? 'Сохранить изменения' : 'Создать кандидата'}
        </button>
        {onCancel ? (
          <button type="button" disabled={busy} onClick={onCancel}>
            Отмена
          </button>
        ) : (
          <Link href="/candidates">Отмена</Link>
        )}
      </div>
    </form>
  );
}
