'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { useAuth } from '../../auth/auth-provider';
import { Access } from '../../components/layout/app-shell';
import { useQuery, errorText, formatDate } from '../../lib/portal';
import { Card, PageHeader, Button, Table, Badge, ErrorState, Spinner } from '../../components/ui';
interface Integration {
  channel: string;
  status: string;
  mode: string;
  started_at: string | null;
  finished_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
  summary: Record<string, string | number>;
  created_items?: { candidate_id: string; application_id: string; full_name: string }[];
  note?: string;
}
const statuses: Record<string, string> = {
  success: 'Успешно',
  partial: 'Завершено с ошибками',
  error: 'Ошибка',
  running: 'Выполняется',
  idle: 'Ещё не запускалась',
  pending: 'Ожидает подключения API',
  pending_mapping: 'Нужно сопоставить вакансии',
};
const summaryNames: Record<string, string> = {
  created: 'Создано откликов',
  skipped: 'Пропущено',
  errors: 'Ошибок',
  unmapped: 'Без сопоставления',
  vacancies: 'Вакансий',
  applications: 'Откликов',
  message: 'Сообщение',
};
const formats = {
  candidates: {
    title: 'Кандидаты',
    header: 'full_name,email,phone,city,source_code,work_format,salary_expectation,skills',
    help: 'Навыки разделяйте точкой с запятой. Формат работы: office, remote или hybrid. Дубли по email/phone пропускаются.',
  },
  'view-stats': {
    title: 'Просмотры вакансий',
    header: 'vacancy_id,period_code,source_code,views',
    help: 'Вместо vacancy_id можно использовать vacancy_title. Повторный импорт обновляет просмотры.',
  },
  expenses: {
    title: 'Расходы',
    header: 'vacancy_id,period_code,source_code,category,amount,comment',
    help: 'Категории: publication, resume_access, agency, referral, test_payment, other. Сумма — число с точкой. Повтор той же строки пропускается.',
  },
  'hiring-plan': {
    title: 'План найма',
    header: 'vacancy_id,period_code,planned_positions',
    help: 'Вместо vacancy_id можно использовать vacancy_title. Количество — целое ≥ 0. Повторный импорт обновляет план.',
  },
};
interface ImportReport {
  created: number;
  skipped: number;
  errors: { line: number; message: string }[];
}
function ImportForm({ kind }: { kind: keyof typeof formats }) {
  const { request } = useAuth();
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const format = formats[kind];
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const body = new FormData(e.currentTarget);
    const file = body.get('file');
    if (!(file instanceof File) || !file.size || file.size > 10 * 1024 * 1024) {
      setError(
        file instanceof File && file.size > 10 * 1024 * 1024
          ? 'Максимальный размер — 10 МБ.'
          : 'Файл не выбран/пуст.',
      );
      return;
    }
    setBusy(true);
    setError('');
    setReport(null);
    try {
      setReport(await request<ImportReport>('/import/' + kind, { method: 'POST', body }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <h2>{format.title}</h2>
      <a href={`/templates/${kind}.csv`} download>
        Скачать шаблон CSV
      </a>
      <p className="muted">
        Пример использует демо-вакансию и декабрь 2026. Перед импортом замените данные на свои.
      </p>
      <details>
        <summary>Формат CSV</summary>
        <pre className="file-preview">{format.header}</pre>
        <p className="muted">{format.help}</p>
      </details>
      <form onSubmit={submit}>
        <label>
          CSV-файл
          <input name="file" type="file" accept=".csv,text/csv" disabled={busy} />
        </label>
        <div>
          <Button type="submit" variant="secondary" disabled={busy}>
            {busy ? 'Импортируем…' : 'Загрузить CSV'}
          </Button>
        </div>
      </form>
      {error && <ErrorState message={error} />}{' '}
      {report && (
        <div role="status">
          <p>
            <Badge tone="success">Создано / обновлено: {report.created}</Badge>{' '}
            <Badge>Пропущено: {report.skipped}</Badge>
          </p>
          {report.errors.length > 0 && (
            <Table headers={['Строка', 'Ошибка']}>
              {report.errors.map((e, i) => (
                <tr key={i}>
                  <td>{e.line}</td>
                  <td>{e.message}</td>
                </tr>
              ))}
            </Table>
          )}
        </div>
      )}
    </Card>
  );
}
function Integrations() {
  const { request } = useAuth();
  const q = useQuery<Integration[]>('/integrations');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<Integration | null>(null);
  async function sync(channel: string) {
    setBusy(channel);
    setError('');
    setResult(null);
    try {
      setResult(
        await request<Integration>(`/integrations/${channel}/sync`, { method: 'POST', body: {} }),
      );
      q.reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy('');
    }
  }
  return (
    <main>
      <PageHeader
        title="Интеграции и импорт"
        description="Собирайте отклики и данные подбора из ваших источников."
      />
      <Card>
        <h2>Подключённые каналы</h2>
        {q.loading && <Spinner />}
        {(q.error || error) && <ErrorState message={q.error || error} onRetry={q.reload} />}{' '}
        {q.data && (
          <Table
            headers={[
              'Канал',
              'Режим',
              'Статус',
              'Последний запуск',
              'Последний успех',
              'Ошибка',
              '',
            ]}
          >
            {q.data.map((i) => (
              <tr key={i.channel}>
                <td>
                  <strong>{i.channel === 'hh' ? 'HeadHunter' : 'Avito'}</strong>
                </td>
                <td>
                  <Badge>
                    {{ mock: 'Демо-режим', real: 'Подключено API', pending: 'Ожидает API' }[
                      i.mode
                    ] ?? i.mode}
                  </Badge>
                </td>
                <td>
                  <Badge
                    tone={
                      i.status === 'success'
                        ? 'success'
                        : i.status === 'error'
                          ? 'danger'
                          : 'neutral'
                    }
                  >
                    {statuses[i.status] ?? i.status}
                  </Badge>
                </td>
                <td>{formatDate(i.finished_at ?? i.started_at)}</td>
                <td>{formatDate(i.last_success_at)}</td>
                <td>
                  {i.last_error
                    ? 'Не удалось синхронизировать канал. Проверьте подключение.'
                    : i.note
                      ? 'Ожидается API; используйте CSV'
                      : '—'}
                </td>
                <td>
                  <Button
                    variant="secondary"
                    disabled={!!busy}
                    onClick={() => void sync(i.channel)}
                  >
                    {busy === i.channel ? 'Синхронизация…' : 'Синхронизировать'}
                  </Button>
                </td>
              </tr>
            ))}
          </Table>
        )}
        {result && (
          <div role="status" className="notice">
            <strong>
              Синхронизация {result.channel}: {statuses[result.status] ?? result.status}
            </strong>
            <dl>
              {Object.entries(result.summary).map(([k, v]) => (
                <div key={k}>
                  <dt>{summaryNames[k] ?? k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            {result.created_items?.map((item) => (
              <p key={item.application_id}>
                <Link href={'/candidates/' + item.candidate_id}>
                  {item.full_name} — карточка и история отклика
                </Link>
              </p>
            ))}
          </div>
        )}
      </Card>
      <PageHeader
        title="Импорт из CSV"
        description="UTF-8, разделитель — запятая, до 10 МБ и 5 000 строк. Коды справочников должны существовать."
      />
      <div className="split-grid">
        {(Object.keys(formats) as (keyof typeof formats)[]).map((k) => (
          <ImportForm key={k} kind={k} />
        ))}
      </div>
    </main>
  );
}
export default function Page() {
  return (
    <Access write>
      <Integrations />
    </Access>
  );
}
