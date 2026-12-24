'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAuth } from '../auth/auth-provider';
import { api } from '../lib/api';

export default function Home() {
  const { user, logout } = useAuth();
  const [health, setHealth] = useState('Проверяем соединение с API…');

  useEffect(() => {
    let active = true;
    api<{ status: string; db: string }>('/health')
      .then((result) => {
        if (active)
          setHealth(
            result.status === 'ok' && result.db === 'ok'
              ? 'API доступен. PostgreSQL: соединение установлено.'
              : 'Сервис временно недоступен.',
          );
      })
      .catch(() => {
        if (active) setHealth('Не удалось проверить соединение с API и PostgreSQL.');
      });
    return () => {
      active = false;
    };
  }, []);

  if (!user)
    return (
      <main>
        <p role="status">Переходим на страницу входа…</p>
      </main>
    );

  return (
    <main>
      <h1>HR Portal — MVP</h1>
      <p>
        <Link href="/candidates">Кандидаты</Link>
      </p>
      {['admin', 'hr'].includes(user.role) && (
        <p>
          <Link href="/settings/dictionaries">Справочники и периоды</Link>
        </p>
      )}
      <dl>
        <dt>Имя</dt>
        <dd>{user.name}</dd>
        <dt>Email</dt>
        <dd>{user.email}</dd>
        <dt>Роль</dt>
        <dd>{user.role}</dd>
      </dl>
      <p role="status">{health}</p>
      <button type="button" onClick={() => void logout()}>
        Выйти
      </button>
    </main>
  );
}
