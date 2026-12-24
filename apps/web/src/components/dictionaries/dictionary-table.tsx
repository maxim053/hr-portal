'use client';

import { type DictionaryKind, type DictionaryRow, periodTypes, sides } from './dictionaries-panel';

export function DictionaryTable({
  kind,
  items,
  parents,
  busy,
  onEdit,
  onDeactivate,
}: {
  kind: DictionaryKind;
  items: DictionaryRow[];
  parents: DictionaryRow[];
  busy: boolean;
  onEdit: (item: DictionaryRow) => void;
  onDeactivate: (item: DictionaryRow) => void;
}) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {kind !== 'tags' && <th>Код</th>}
            <th>Название</th>
            {(kind === 'sources' || kind === 'reject-reasons') && <th>Порядок</th>}
            {kind === 'reject-reasons' && (
              <>
                <th>Сторона</th>
                <th>Родитель</th>
              </>
            )}
            {kind === 'reporting-periods' && (
              <>
                <th>Тип</th>
                <th>Начало</th>
                <th>Конец (не включая)</th>
              </>
            )}
            <th>Статус</th>
            <th>Действия</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id}>
              {kind !== 'tags' && <td>{item.code}</td>}
              <td>{item.name}</td>
              {(kind === 'sources' || kind === 'reject-reasons') && <td>{item.sort_order}</td>}
              {kind === 'reject-reasons' && (
                <>
                  <td>{sides[item.side as keyof typeof sides]}</td>
                  <td>{parents.find((parent) => parent.id === item.parent_id)?.name ?? '—'}</td>
                </>
              )}
              {kind === 'reporting-periods' && (
                <>
                  <td>{periodTypes[item.type as keyof typeof periodTypes]}</td>
                  <td>{item.start_date}</td>
                  <td>{item.end_date}</td>
                </>
              )}
              <td>{item.is_active ? 'Активна' : 'Неактивна'}</td>
              <td>
                <div className="row-actions">
                  <button disabled={busy} onClick={() => onEdit(item)}>
                    Изменить
                  </button>
                  <button disabled={busy || !item.is_active} onClick={() => onDeactivate(item)}>
                    Деактивировать
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!items.length && <p>Записей пока нет.</p>}
    </div>
  );
}
