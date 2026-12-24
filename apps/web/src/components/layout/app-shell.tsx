'use client';
import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '../../auth/auth-provider';
import { Avatar, Button, EmptyState, Spinner } from '../ui';
export const roleNames = {
  admin: 'Администратор',
  hr: 'HR',
  manager: 'Руководитель',
  interviewer: 'Интервьюер',
};
const links = [
  ['/', 'Главная', 'home'],
  ['/candidates', 'Кандидаты', 'people'],
  ['/vacancies', 'Вакансии', 'briefcase'],
  ['/funnel', 'Воронка', 'columns'],
  ['/analytics', 'Аналитика', 'chart'],
  ['/integrations', 'Интеграции', 'plug'],
  ['/settings/dictionaries', 'Справочники', 'settings'],
];
function Icon({ name }: { name: string }) {
  const paths: Record<string, string> = {
    home: 'M3 10 12 3l9 7v10H3V10m6 10v-7h6v7',
    people:
      'M16 21v-3a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v3M15 3a4 4 0 0 1 0 8m4 10v-3a4 4 0 0 0-3-4M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
    briefcase: 'M3 7h18v13H3V7m5 0V3h8v4M3 12l9 3 9-3',
    columns: 'M3 4h5v16H3V4m7 0h5v11h-5V4m7 0h5v14h-5V4',
    chart: 'M4 3v18h18M8 16v-5m5 5V6m5 10V9',
    plug: 'M8 3v5m8-5v5M5 8h14v4a7 7 0 0 1-14 0V8m7 11v3',
    settings: 'M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-6 0v6',
  };
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function AppShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  if (path === '/login') return children;
  if (!user)
    return (
      <div className="login-wrap">
        <Spinner />
      </div>
    );
  return (
    <div className={`app-shell ${collapsed ? 'collapsed' : ''}`}>
      <aside className="sidebar">
        <Link href="/" className="brand">
          <span className="brand-mark">H</span>
          <span className="nav-label">HR Portal</span>
        </Link>
        <p className="nav-caption nav-label">РАБОЧЕЕ ПРОСТРАНСТВО</p>
        <nav aria-label="Основная навигация">
          {links
            .filter(([href]) =>
              user.role === 'interviewer'
                ? href === '/'
                : user.role === 'manager'
                  ? !['/integrations', '/settings/dictionaries'].includes(href)
                  : true,
            )
            .map(([href, label, icon]) => (
              <Link
                key={href}
                href={href}
                title={label}
                aria-current={
                  (href === '/' ? path === '/' : path.startsWith(href)) ? 'page' : undefined
                }
              >
                <Icon name={icon} />
                <span className="nav-label">{label}</span>
              </Link>
            ))}
        </nav>
        <div className="sidebar-bottom">
          <span className="status-dot" />
          <span className="nav-label">Подбор начинается с людей</span>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="row-actions">
            <Button
              variant="ghost"
              aria-label="Свернуть или раскрыть меню"
              aria-expanded={!collapsed}
              onClick={() => setCollapsed((v) => !v)}
            >
              ☰
            </Button>
            <span className="muted">
              HR Portal <span className="breadcrumb">/ Подбор персонала</span>
            </span>
          </div>
          <div className="row-actions user-menu">
            <Avatar name={user.name} />
            <div>
              <strong>{user.name}</strong>
              <small>{roleNames[user.role]}</small>
            </div>
            <Button variant="ghost" onClick={() => void logout()}>
              Выйти
            </Button>
          </div>
        </header>
        <div className="page-content">{children}</div>
        <footer className="app-footer">HR Portal · Рабочее пространство подбора</footer>
      </div>
    </div>
  );
}
export function Access({ children, write = false }: { children: ReactNode; write?: boolean }) {
  const { user } = useAuth();
  if (!user) return <Spinner />;
  if (user.role === 'interviewer' || (write && user.role === 'manager'))
    return (
      <EmptyState title="403 — Нет доступа" description="Недостаточно прав для этой страницы.">
        <Link href="/" className="button secondary">
          На главную
        </Link>
      </EmptyState>
    );
  return children;
}
