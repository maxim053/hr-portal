'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Card, PageHeader } from '../../../components/ui';
import { useAuth } from '../../../auth/auth-provider';
import {
  DictionariesPanel,
  type DictionaryKind,
} from '../../../components/dictionaries/dictionaries-panel';

const tabs: { kind: DictionaryKind; label: string }[] = [
  { kind: 'sources', label: 'Источники' },
  { kind: 'reject-reasons', label: 'Причины отказов' },
  { kind: 'tags', label: 'Теги' },
  { kind: 'reporting-periods', label: 'Периоды' },
];

export default function DictionariesPage() {
  const { user } = useAuth();
  const [kind, setKind] = useState<DictionaryKind>('sources');
  if (!user)
    return (
      <main>
        <p role="status">Переходим на страницу входа…</p>
      </main>
    );
  if (!['admin', 'hr'].includes(user.role))
    return (
      <main>
        <h1>403 — Доступ запрещён</h1>
        <p>Настройки доступны только администратору и HR.</p>
        <Link href="/">На главную</Link>
      </main>
    );
  return (
    <main className="dictionaries">
      <PageHeader
        title="Справочники"
        description="Источники, причины отказа, теги и отчётные периоды."
      />
      <Card>
        <div role="tablist" aria-label="Справочники" className="tabs">
          {tabs.map((tab) => (
            <button
              key={tab.kind}
              type="button"
              role="tab"
              aria-selected={kind === tab.kind}
              aria-controls="dictionary-content"
              onClick={() => setKind(tab.kind)}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <section
          id="dictionary-content"
          role="tabpanel"
          aria-label={tabs.find((tab) => tab.kind === kind)?.label}
        >
          <DictionariesPanel key={kind} kind={kind} />
        </section>
      </Card>
    </main>
  );
}
