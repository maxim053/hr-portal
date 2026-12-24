'use client';

import { useState, type FormEvent } from 'react';
import { useAuth } from '../../auth/auth-provider';
import { ApiError } from '../../lib/api';

export default function LoginPage() {
  const { login, user } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(email, password);
      setPassword('');
    } catch (error) {
      setPassword('');
      setError(
        error instanceof ApiError && error.status === 401
          ? 'Неверный email или пароль.'
          : error instanceof ApiError && error.status === 429
            ? 'Слишком много попыток входа. Повторите через минуту.'
            : 'Не удалось войти. Проверьте соединение и попробуйте снова.',
      );
    } finally {
      setBusy(false);
    }
  }

  if (user)
    return (
      <main>
        <p role="status">Переходим в HR Portal…</p>
      </main>
    );

  return (
    <main>
      <h1>HR Portal — MVP</h1>
      <h2>Вход</h2>
      <form onSubmit={submit}>
        <label htmlFor="email">Email</label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          maxLength={320}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <label htmlFor="password">Пароль</label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          maxLength={1024}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy}>
          {busy ? 'Входим…' : 'Войти'}
        </button>
      </form>
    </main>
  );
}
