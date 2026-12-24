'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../auth/auth-provider';
import { errorText } from '../../lib/portal';
import { Button, Card, ErrorState, Badge } from '../ui';
interface Parsed {
  parsed: Record<string, string | string[] | number | null>;
  needs_review: boolean;
  id?: string;
  applied: boolean;
}
export function ResumeUpload({ id, onSaved }: { id?: string; onSaved?: () => void }) {
  const { request } = useAuth();
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<Parsed | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  async function upload(apply: boolean) {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('Файл больше 10 МБ');
      const body = new FormData();
      body.append('file', file);
      body.append('apply', String(apply));
      if (name.trim()) body.append('full_name', name.trim());
      const r = await request<Parsed>(id ? `/candidates/${id}/resume` : '/candidates/from-resume', {
        method: 'POST',
        body,
      });
      setResult(r);
      if (apply) {
        if (id) onSaved?.();
        else if (r.id) router.push('/candidates/' + r.id);
      }
    } catch (e) {
      setError(e instanceof Error && e.message === 'Файл больше 10 МБ' ? e.message : errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <h2>Загрузить резюме</h2>
      <p className="muted">PDF или DOCX до 10 МБ. Сначала проверьте распознанные данные.</p>
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void upload(false);
        }}
      >
        <label>
          Файл резюме
          <input
            type="file"
            accept=".pdf,.docx"
            disabled={busy}
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setResult(null);
              setError('');
            }}
            required
          />
        </label>
        <div>
          <Button type="submit" variant="secondary" disabled={busy || !file}>
            {busy ? 'Обработка…' : 'Распознать резюме'}
          </Button>
        </div>
      </form>
      {error && <ErrorState message={error} />}{' '}
      {result && (
        <div>
          <p>
            <Badge tone={result.needs_review ? 'warning' : 'success'}>
              {result.needs_review ? 'Нужна проверка данных' : 'Данные распознаны'}
            </Badge>
          </p>
          <dl className="file-preview">
            {Object.entries(result.parsed).map(([k, v]) => (
              <div key={k}>
                <dt>
                  {(
                    {
                      full_name: 'ФИО',
                      email: 'Email',
                      phone: 'Телефон',
                      city: 'Город',
                      skills: 'Навыки',
                      salary_expectation: 'Зарплатные ожидания',
                      experience_summary: 'Опыт',
                    } as Record<string, string>
                  )[k] ?? k}
                </dt>
                <dd>{Array.isArray(v) ? v.join(', ') : (v ?? '—')}</dd>
              </div>
            ))}
          </dl>
          <label>
            ФИО (уточнить при необходимости)
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={255} />
          </label>
          <p className="muted">
            {id
              ? 'Применение заменит распознанные поля карточки.'
              : 'Будет создан новый кандидат. Возможные дубли появятся в карточке.'}
          </p>
          <Button disabled={busy || result.applied} onClick={() => void upload(true)}>
            {result.applied ? 'Сохранено' : id ? 'Применить к карточке' : 'Создать из резюме'}
          </Button>
        </div>
      )}
    </Card>
  );
}
