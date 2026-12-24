'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/auth-provider';
import { ApiError } from '../../lib/api';
import { DictionaryTable } from './dictionary-table';
import { DictionaryForm } from './dictionary-form';

export type DictionaryKind = 'sources' | 'reject-reasons' | 'tags' | 'reporting-periods';
export interface DictionaryRow {
  id: string;
  name: string;
  code?: string;
  is_active: boolean;
  sort_order?: number;
  side?: string;
  parent_id?: string | null;
  type?: string;
  start_date?: string;
  end_date?: string;
  created_at: string;
  updated_at: string;
}
export interface DictionaryPage {
  items: DictionaryRow[];
  total: number;
  page: number;
  limit: number;
}
export const sides = { company: 'Компания', candidate: 'Кандидат', any: 'Любая сторона' };
export const periodTypes = {
  custom_4week: '4 недели',
  month: 'Месяц',
  quarter: 'Квартал',
  year: 'Год',
};
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 403)
    return '403 — Недостаточно прав для этого действия.';
  return error instanceof ApiError
    ? error.message
    : 'Не удалось связаться с API. Попробуйте снова.';
}

export function DictionariesPanel({ kind }: { kind: DictionaryKind }) {
  const { request } = useAuth();
  const [data, setData] = useState<DictionaryPage | null>(null);
  const [parents, setParents] = useState<DictionaryRow[]>([]);
  const [search, setSearch] = useState('');
  const [active, setActive] = useState('');
  const [side, setSide] = useState('');
  const [type, setType] = useState('');
  const [parent, setParent] = useState('');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<DictionaryRow | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    const query = new URLSearchParams({ page: String(page), limit: '20' });
    if (search) query.set('search', search);
    if (active) query.set('is_active', active);
    if (side) query.set('side', side);
    if (type) query.set('type', type);
    if (parent) query.set('parent_id', parent);
    request<DictionaryPage>(`/${kind}?${query}`)
      .then((result) => {
        if (current) {
          setData(result);
          setError('');
        }
      })
      .catch((error) => {
        if (current) setError(errorMessage(error));
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [kind, page, search, active, side, type, parent, revision, request]);

  useEffect(() => {
    if (kind !== 'reject-reasons') return;
    let current = true;
    async function loadParents() {
      const all: DictionaryRow[] = [];
      for (let page = 1; ; page++) {
        const result = await request<DictionaryPage>(`/reject-reasons?page=${page}&limit=100`);
        all.push(...result.items);
        if (all.length >= result.total || !result.items.length) break;
      }
      if (current) setParents(all);
    }
    void loadParents().catch((error) => {
      if (current) setError(errorMessage(error));
    });
    return () => {
      current = false;
    };
  }, [kind, revision, request]);

  function refresh() {
    setLoading(true);
    setRevision((value) => value + 1);
  }
  function changeFilter(change: () => void) {
    change();
    setPage(1);
    setLoading(true);
  }

  async function save(body: Record<string, unknown>) {
    setBusy(true);
    try {
      await request(`/${kind}${editing ? '/' + editing.id : ''}`, {
        method: editing ? 'PATCH' : 'POST',
        body,
      });
      setEditing(null);
      setError('');
      refresh();
    } catch (error) {
      throw new Error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function deactivate(item: DictionaryRow) {
    setBusy(true);
    try {
      await request(`/${kind}/${item.id}`, { method: 'DELETE' });
      if (editing?.id === item.id) setEditing(null);
      refresh();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="dictionary-filters">
        <label>
          Поиск
          <input
            type="search"
            value={search}
            onChange={(event) => changeFilter(() => setSearch(event.target.value))}
          />
        </label>
        <label>
          Статус
          <select
            value={active}
            onChange={(event) => changeFilter(() => setActive(event.target.value))}
          >
            <option value="">Все</option>
            <option value="true">Активные</option>
            <option value="false">Неактивные</option>
          </select>
        </label>
        {kind === 'reject-reasons' && (
          <>
            <label>
              Фильтр по стороне
              <select
                value={side}
                onChange={(event) => changeFilter(() => setSide(event.target.value))}
              >
                <option value="">Все стороны</option>
                {Object.entries(sides).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Фильтр по родителю
              <select
                value={parent}
                onChange={(event) => changeFilter(() => setParent(event.target.value))}
              >
                <option value="">Все</option>
                <option value="null">Без родителя</option>
                {parents.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {kind === 'reporting-periods' && (
          <label>
            Фильтр по типу
            <select
              value={type}
              onChange={(event) => changeFilter(() => setType(event.target.value))}
            >
              <option value="">Все типы</option>
              {Object.entries(periodTypes).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {loading ? (
        <p role="status">Загрузка…</p>
      ) : (
        data && (
          <>
            <DictionaryTable
              kind={kind}
              items={data.items}
              parents={parents}
              busy={busy}
              onEdit={setEditing}
              onDeactivate={(item) => void deactivate(item)}
            />
            <div className="pagination">
              <button
                disabled={page === 1 || busy}
                onClick={() => {
                  setPage(page - 1);
                  setLoading(true);
                }}
              >
                Назад
              </button>
              <span>
                Страница {page} · Всего: {data.total}
              </span>
              <button
                disabled={page * data.limit >= data.total || busy}
                onClick={() => {
                  setPage(page + 1);
                  setLoading(true);
                }}
              >
                Далее
              </button>
              <button onClick={refresh} disabled={busy}>
                Обновить
              </button>
            </div>
          </>
        )
      )}
      <DictionaryForm
        key={`${editing?.id ?? 'new'}-${revision}`}
        kind={kind}
        item={editing}
        parents={parents}
        busy={busy}
        onSave={save}
        onCancel={() => setEditing(null)}
      />
    </>
  );
}
