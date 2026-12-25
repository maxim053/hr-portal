'use client';
import { useEffect, useState } from 'react';
import { useAuth } from '../auth/auth-provider';
import { ApiError } from './api';
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}
export interface Named {
  id: string;
  name: string;
  code?: string;
  is_active?: boolean;
}
export interface Period extends Named {
  start_date: string;
  end_date: string;
  type: string;
}
export interface Stage {
  id: string;
  code: string;
  name: string;
  order: number;
  is_optional: boolean;
  is_active: boolean;
  maps_to_analytic_stage: string;
}
export interface Vacancy {
  id: string;
  title: string;
  department_id: string;
  hr_owner_id: string;
  hr_owner_name?: string;
  hiring_manager_name?: string;
  hiring_manager_id: string;
  positions_count: number;
  priority: string;
  status: string;
  opened_at: string;
  planned_close_at: string | null;
  actual_close_at: string | null;
  salary_min?: number | null;
  salary_max?: number | null;
  currency: string;
  requirements: string | null;
  description: string | null;
  evaluation_criteria: string | null;
  opening_reason: string | null;
  stages: Stage[];
  status_history: {
    id: string;
    from_status: string | null;
    to_status: string;
    reason: string | null;
    changed_at: string;
  }[];
  hiring_plan: { id: string; period_id: string; planned_positions: number }[];
}
export interface Application {
  id: string;
  candidate_id: string;
  vacancy_id: string;
  source_id: string | null;
  current_stage_id: string | null;
  status: string;
  search_type: string;
  applied_at: string;
  no_show_count: number;
  reschedule_count: number;
  no_answer_count: number;
  exit_date: string | null;
  is_result: string | null;
}
export interface TimelineEntry {
  id: string;
  kind: string;
  event_type?: string;
  from_stage_id?: string | null;
  to_stage_id?: string | null;
  occurred_at: string;
  comment?: string | null;
  text?: string;
  reason_name?: string | null;
  rejection_side?: string | null;
  offer_decision?: string | null;
  offer_declined_reason?: string | null;
  exit_date?: string | null;
  meta?: Record<string, unknown>;
  duration_on_prev_stage_seconds?: number | null;
}
export const statusNames: Record<string, string> = {
  open: 'Открыта',
  active_search: 'Активный поиск',
  monitoring: 'Мониторинг',
  paused: 'Приостановлена',
  closed: 'Закрыта',
  active: 'В работе',
  hired: 'Нанят',
  rejected: 'Отказ',
  withdrawn: 'Отозван',
};
export const priorityNames: Record<string, string> = {
  low: 'Низкий',
  normal: 'Обычный',
  high: 'Высокий',
};
export const stageNames: Record<string, string> = {
  VIEWS: 'Просмотры',
  RESPONSES: 'Отклики',
  INTERVIEWS: 'Интервью',
  INTERNSHIPS: 'Стажировка / ИС',
  OFFERS: 'Офферы',
  HIRED: 'Выходы',
};
export const eventNames: Record<string, string> = {
  enter: 'Добавлен в вакансию',
  transition: 'Переход',
  skip: 'Пропуск этапа',
  revert: 'Возврат',
  reject: 'Отказ',
  offer: 'Оффер',
  hire: 'Выход',
  is_result: 'Результат ИС',
  no_show: 'Неявка',
  reschedule: 'Перенос',
  no_answer: 'Нет ответа',
  comment: 'Комментарий',
};
export const formatDate = (s?: string | null) =>
  s ? new Date(s).toLocaleDateString('ru-RU') : '—';
export const errorText = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Не удалось связаться с API. Повторите запрос.';
export const writable = (role?: string) => role === 'admin' || role === 'hr';
export function queryString(values: Record<string, string | number>) {
  return new URLSearchParams(
    Object.entries(values)
      .filter(([, v]) => v !== '')
      .map(([k, v]) => [k, String(v)]),
  ).toString();
}
export function useQuery<T>(path: string | null) {
  const { request } = useAuth();
  const [revision, setRevision] = useState(0);
  const key = path + '#' + revision;
  const [result, setResult] = useState<{ key: string; data?: T; error?: string }>({ key: '' });
  useEffect(() => {
    if (!path) return;
    let active = true;
    request<T>(path)
      .then((data) => {
        if (active) setResult({ key, data });
      })
      .catch((e) => {
        if (active) setResult({ key, error: errorText(e) });
      });
    return () => {
      active = false;
    };
  }, [path, key, request]);
  return {
    data: result.key === key ? result.data : undefined,
    error: result.key === key ? result.error : undefined,
    loading: !!path && result.key !== key,
    reload: () => setRevision((v) => v + 1),
  };
}
export async function allPages<T>(request: <R>(p: string) => Promise<R>, path: string) {
  const items: T[] = [];
  for (let page = 1; ; page++) {
    const r = await request<Page<T>>(
      `${path}${path.includes('?') ? '&' : '?'}limit=100&page=${page}`,
    );
    items.push(...r.items);
    if (items.length >= r.total || !r.items.length) return items;
  }
}
export function useOptions<T>(path: string) {
  const { request } = useAuth();
  const [data, setData] = useState<T[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    allPages<T>(request, path)
      .then((rows) => {
        if (active) {
          setData(rows);
          setError('');
        }
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      });
    return () => {
      active = false;
    };
  }, [request, path]);
  return { data, error };
}
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const applicationStatus = (a: Application) =>
  a.status === 'hired' && a.exit_date && a.exit_date > new Date().toISOString().slice(0, 10)
    ? 'Запланирован выход'
    : statusNames[a.status];
