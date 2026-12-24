import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { AppShell } from '../components/layout/app-shell';
import { AuthProvider } from '../auth/auth-provider';

export const metadata: Metadata = {
  title: 'HR Portal — MVP',
  description: 'Рабочее пространство подбора персонала',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <body>
        <AuthProvider>
          <AppShell>{children}</AppShell>
        </AuthProvider>
      </body>
    </html>
  );
}
