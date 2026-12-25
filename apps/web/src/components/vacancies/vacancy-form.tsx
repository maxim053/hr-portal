'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../auth/auth-provider';
import { type Vacancy, type Named, useQuery, errorText, priorityNames } from '../../lib/portal';
import { Button, Card, ErrorState, Spinner } from '../ui';
export function VacancyForm({
  vacancy,
  onSaved,
  onCancel,
}: {
  vacancy?: Vacancy;
  onSaved?: (v: Vacancy) => void;
  onCancel?: () => void;
}) {
  const { request, user } = useAuth();
  const router = useRouter();
  const departments = useQuery<Named[]>('/departments');
  const people =
    useQuery<
      { id: string; name: string; role: string; is_active: boolean; department_id: string | null }[]
    >('/users');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body: Record<string, unknown> = {};
    for (const key of [
      'title',
      'department_id',
      'hr_owner_id',
      'hiring_manager_id',
      'priority',
      'currency',
    ])
      body[key] = f.get(key);
    body.positions_count = Number(f.get('positions_count'));
    for (const key of ['salary_min', 'salary_max'])
      body[key] = f.get(key) === '' ? null : Number(f.get(key));
    for (const key of ['requirements', 'description', 'evaluation_criteria', 'opening_reason'])
      body[key] = f.get(key) || null;
    body.planned_close_at = f.get('planned_close_at')
      ? new Date(String(f.get('planned_close_at'))).toISOString()
      : null;
    if (!vacancy) body.template_code = f.get('template_code');
    setBusy(true);
    setError('');
    try {
      const result = await request<Vacancy>(vacancy ? '/vacancies/' + vacancy.id : '/vacancies', {
        method: vacancy ? 'PATCH' : 'POST',
        body,
      });
      if (onSaved) onSaved(result);
      else router.push('/vacancies/' + result.id);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  if (departments.loading || people.loading) return <Spinner />;
  return (
    <Card>
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="form-grid">
          <label className="span-2">
            Название вакансии
            <input name="title" required maxLength={255} defaultValue={vacancy?.title} />
          </label>
          <label>
            Отдел
            <select name="department_id" required defaultValue={vacancy?.department_id ?? ''}>
              <option value="" disabled>
                Выберите отдел
              </option>
              {departments.data?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Количество позиций
            <input
              name="positions_count"
              type="number"
              min="1"
              max="2147483647"
              required
              defaultValue={vacancy?.positions_count ?? 1}
            />
          </label>
          <label>
            Ответственный HR
            <select
              name="hr_owner_id"
              required
              defaultValue={vacancy?.hr_owner_id ?? (user?.role === 'hr' ? user.id : '')}
            >
              <option value="" disabled>
                Выберите HR
              </option>
              {vacancy && !people.data?.some((p) => p.id === vacancy.hr_owner_id) && (
                <option value={vacancy.hr_owner_id}>Текущий ответственный (недоступен)</option>
              )}
              {people.data
                ?.filter(
                  (p) =>
                    (p.is_active && ['admin', 'hr'].includes(p.role)) ||
                    p.id === vacancy?.hr_owner_id,
                )
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Руководитель
            <select
              name="hiring_manager_id"
              required
              defaultValue={vacancy?.hiring_manager_id ?? ''}
            >
              <option value="" disabled>
                Выберите руководителя
              </option>
              {vacancy && !people.data?.some((p) => p.id === vacancy.hiring_manager_id) && (
                <option value={vacancy.hiring_manager_id}>Текущий руководитель (недоступен)</option>
              )}
              {people.data
                ?.filter(
                  (p) =>
                    (p.is_active && ['admin', 'manager'].includes(p.role)) ||
                    p.id === vacancy?.hiring_manager_id,
                )
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Приоритет
            <select name="priority" defaultValue={vacancy?.priority ?? 'normal'}>
              {Object.entries(priorityNames).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          {!vacancy && (
            <label>
              Шаблон воронки
              <select name="template_code">
                <option value="inbound">Входящие отклики</option>
                <option value="cold">Холодный поиск</option>
              </select>
            </label>
          )}
          <label>
            Зарплата от
            <input
              name="salary_min"
              type="number"
              min="0"
              defaultValue={vacancy?.salary_min ?? ''}
            />
          </label>
          <label>
            Зарплата до
            <input
              name="salary_max"
              type="number"
              min="0"
              defaultValue={vacancy?.salary_max ?? ''}
            />
          </label>
          <label>
            Валюта
            <input
              name="currency"
              required
              pattern="[A-Z]{3}"
              defaultValue={vacancy?.currency ?? 'RUB'}
            />
          </label>
          <label>
            Плановая дата закрытия
            <input
              name="planned_close_at"
              type="date"
              defaultValue={vacancy?.planned_close_at?.slice(0, 10)}
            />
          </label>
          {(['description', 'requirements', 'evaluation_criteria', 'opening_reason'] as const).map(
            (key, i) => (
              <label className="span-2" key={key}>
                {['Описание', 'Требования', 'Критерии оценки', 'Причина открытия'][i]}
                <textarea name={key} defaultValue={vacancy?.[key] ?? ''} />
              </label>
            ),
          )}
        </fieldset>
        {(error || departments.error || people.error) && (
          <ErrorState
            message={error || departments.error || people.error || 'Не удалось загрузить форму'}
          />
        )}
        <div className="row-actions">
          <Button type="submit" disabled={busy || !!people.error || !!departments.error}>
            {busy ? 'Сохранение…' : vacancy ? 'Сохранить изменения' : 'Создать вакансию'}
          </Button>
          {onCancel && (
            <Button variant="secondary" onClick={onCancel} disabled={busy}>
              Отмена
            </Button>
          )}
        </div>
      </form>
    </Card>
  );
}
