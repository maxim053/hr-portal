'use client';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { useAuth } from '../../auth/auth-provider';

export function CandidateAccess({
  children,
  writeOnly = false,
}: {
  children: ReactNode;
  writeOnly?: boolean;
}) {
  const { user } = useAuth();
  if (!user)
    return (
      <main>
        <p role="status">Переходим на страницу входа…</p>
      </main>
    );
  if (user.role === 'interviewer' || (writeOnly && !['admin', 'hr'].includes(user.role))) {
    return (
      <main>
        <h1>403 — Нет доступа</h1>
        <p>Недостаточно прав для работы с этой страницей.</p>
        <Link href="/">На главную</Link>
      </main>
    );
  }
  return children;
}
