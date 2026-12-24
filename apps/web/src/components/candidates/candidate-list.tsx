'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { PageHeader, Card, Badge, Avatar } from '../ui';
import { useAuth } from '../../auth/auth-provider';
import { type CandidatesPage, workFormats } from './candidate-types';
import { candidateError, useCandidateDictionaries } from './use-candidate-dictionaries';

export function CandidateList() {
  const { request, user } = useAuth();
  const dictionaries = useCandidateDictionaries();
  const [filters, setFilters] = useState({
    search: '',
    source_id: '',
    tag_id: '',
    city: '',
    work_format: '',
  });
  const [page, setPage] = useState(1);
  const [data, setData] = useState<CandidatesPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({ page: String(page), limit: '20' });
    for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value);
    request<CandidatesPage>(`/candidates?${query}`)
      .then((result) => {
        if (active) {
          setData(result);
          setError('');
        }
      })
      .catch((error) => {
        if (active) {
          setError(candidateError(error));
          setData(null);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filters, page, request, revision]);
  function filter(key: keyof typeof filters, value: string) {
    setFilters({ ...filters, [key]: value });
    setPage(1);
    setLoading(true);
  }
  return (
    <main className="candidates">
      <PageHeader
        title="Кандидаты"
        description="Ваша база талантов. Найдите подходящего человека для команды."
      />
      {user && ['admin', 'hr'].includes(user.role) && (
        <p>
          <Link className="button" href="/candidates/new">
            + Добавить кандидата
          </Link>
        </p>
      )}
      <Card>
        <div className="dictionary-filters">
          <label>
            Поиск
            <input
              type="search"
              value={filters.search}
              onChange={(event) => filter('search', event.target.value)}
              placeholder="ФИО, email или телефон"
            />
          </label>
          <label>
            Источник
            <select
              value={filters.source_id}
              onChange={(event) => filter('source_id', event.target.value)}
            >
              <option value="">Все источники</option>
              {dictionaries.sources.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Тег
            <select
              value={filters.tag_id}
              onChange={(event) => filter('tag_id', event.target.value)}
            >
              <option value="">Все теги</option>
              {dictionaries.tags.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Город
            <input value={filters.city} onChange={(event) => filter('city', event.target.value)} />
          </label>
          <label>
            Формат работы
            <select
              value={filters.work_format}
              onChange={(event) => filter('work_format', event.target.value)}
            >
              <option value="">Все форматы</option>
              {Object.entries(workFormats).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {(error || dictionaries.error) && (
          <p role="alert" className="error">
            {error || dictionaries.error}
          </p>
        )}
        {loading ? (
          <p role="status">Загрузка кандидатов…</p>
        ) : (
          data && (
            <>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>ФИО</th>
                      <th>Контакты</th>
                      <th>Город</th>
                      <th>Источник</th>
                      <th>Теги</th>
                      <th>ПДн</th>
                      <th>Создан</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((candidate) => (
                      <tr key={candidate.id}>
                        <td>
                          <div className="person">
                            <Avatar name={candidate.full_name} />
                            <Link href={`/candidates/${candidate.id}`}>{candidate.full_name}</Link>
                          </div>
                        </td>
                        <td>
                          {candidate.email ?? '—'}
                          <br />
                          {candidate.phone ?? '—'}
                        </td>
                        <td>{candidate.city ?? '—'}</td>
                        <td>{candidate.source?.name ?? '—'}</td>
                        <td>{candidate.tags.map((tag) => tag.name).join(', ') || '—'}</td>
                        <td>
                          <Badge
                            tone={
                              candidate.is_anonymized
                                ? 'neutral'
                                : candidate.consent_pd
                                  ? 'success'
                                  : 'warning'
                            }
                          >
                            {candidate.is_anonymized
                              ? 'Обезличен'
                              : candidate.consent_pd
                                ? 'Согласие'
                                : 'Нет согласия'}
                          </Badge>
                        </td>
                        <td>{new Date(candidate.created_at).toLocaleDateString('ru-RU')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!data.items.length && <p>Кандидаты не найдены.</p>}
              </div>
              <div className="pagination">
                <button
                  disabled={page === 1}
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
                  disabled={page * data.limit >= data.total}
                  onClick={() => {
                    setPage(page + 1);
                    setLoading(true);
                  }}
                >
                  Далее
                </button>
              </div>
            </>
          )
        )}
        <p>
          <button
            onClick={() => {
              setLoading(true);
              setRevision((value) => value + 1);
            }}
          >
            Обновить список
          </button>
        </p>
      </Card>
    </main>
  );
}
