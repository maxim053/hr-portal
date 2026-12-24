'use client';

import { useState, type FormEvent } from 'react';
import { type DictionaryKind, type DictionaryRow, periodTypes, sides } from './dictionaries-panel';

export function DictionaryForm({
  kind,
  item,
  parents,
  busy,
  onSave,
  onCancel,
}: {
  kind: DictionaryKind;
  item: DictionaryRow | null;
  parents: DictionaryRow[];
  busy: boolean;
  onSave: (body: Record<string, unknown>) => Promise<void>;
  onCancel: () => void;
}) {
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const body: Record<string, unknown> = {
      name: values.get('name'),
      is_active: values.get('is_active') === 'on',
    };
    if (kind !== 'tags') body.code = values.get('code');
    if (kind === 'sources' || kind === 'reject-reasons')
      body.sort_order = Number(values.get('sort_order'));
    if (kind === 'reject-reasons') {
      body.side = values.get('side');
      body.parent_id = values.get('parent_id') || null;
    }
    if (kind === 'reporting-periods') {
      body.type = values.get('type');
      body.start_date = values.get('start_date');
      body.end_date = values.get('end_date');
    }
    setError('');
    try {
      await onSave(body);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Не удалось сохранить запись.');
    }
  }
  return (
    <section className="dictionary-editor">
      <h2>{item ? 'Редактировать запись' : 'Создать запись'}</h2>
      <form onSubmit={submit}>
        {kind !== 'tags' && (
          <label>
            Код
            <input
              name="code"
              required
              minLength={2}
              maxLength={64}
              pattern="[a-z0-9][a-z0-9_\-]*"
              defaultValue={item?.code ?? ''}
            />
          </label>
        )}
        <label>
          Название
          <input name="name" required maxLength={255} defaultValue={item?.name ?? ''} />
        </label>
        {(kind === 'sources' || kind === 'reject-reasons') && (
          <label>
            Порядок сортировки
            <input
              name="sort_order"
              type="number"
              step="1"
              min={-2147483648}
              max={2147483647}
              defaultValue={item?.sort_order ?? 0}
              required
            />
          </label>
        )}
        {kind === 'reject-reasons' && (
          <>
            <label>
              Сторона
              <select name="side" defaultValue={item?.side ?? 'company'}>
                {Object.entries(sides).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Родитель
              <select name="parent_id" defaultValue={item?.parent_id ?? ''}>
                <option value="">Без родителя</option>
                {parents
                  .filter((parent) => parent.id !== item?.id)
                  .map((parent) => (
                    <option key={parent.id} value={parent.id}>
                      {parent.name}
                      {parent.is_active ? '' : ' (неактивна)'}
                    </option>
                  ))}
              </select>
            </label>
          </>
        )}
        {kind === 'reporting-periods' && (
          <>
            <label>
              Тип периода
              <select name="type" defaultValue={item?.type ?? 'custom_4week'}>
                {Object.entries(periodTypes).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Дата начала
              <input type="date" name="start_date" required defaultValue={item?.start_date ?? ''} />
            </label>
            <label>
              Дата окончания (не включая)
              <input type="date" name="end_date" required defaultValue={item?.end_date ?? ''} />
            </label>
            <p>Периоды одного типа не могут пересекаться, включая неактивные.</p>
          </>
        )}
        <label className="checkbox">
          <input name="is_active" type="checkbox" defaultChecked={item?.is_active ?? true} />
          Активна
        </label>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="row-actions">
          <button disabled={busy} type="submit">
            {busy ? 'Сохранение…' : item ? 'Сохранить' : 'Создать'}
          </button>
          {item && (
            <button type="button" disabled={busy} onClick={onCancel}>
              Отмена
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
