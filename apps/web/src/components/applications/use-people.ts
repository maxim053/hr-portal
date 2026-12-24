'use client';
import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/auth-provider';
import type { Application } from '../../lib/portal';
import { errorText } from '../../lib/portal';
import type { Candidate } from '../candidates/candidate-types';
export function usePeople(items?: Application[]) {
  const { request } = useAuth();
  const [result, setResult] = useState<{
    items?: Application[];
    people: Record<string, Candidate>;
    error: string;
  }>({ people: {}, error: '' });
  useEffect(() => {
    if (!items) return;
    let active = true;
    async function load() {
      const ids = [...new Set(items!.map((a) => a.candidate_id))];
      const people: Record<string, Candidate> = {};
      let cursor = 0;
      let error = '';
      await Promise.all(
        Array.from({ length: Math.min(6, ids.length) }, async () => {
          while (cursor < ids.length) {
            const id = ids[cursor++];
            try {
              people[id] = await request<Candidate>('/candidates/' + id);
            } catch (e) {
              error = errorText(e);
            }
          }
        }),
      );
      if (active) setResult({ items, people, error });
    }
    void load();
    return () => {
      active = false;
    };
  }, [items, request]);
  return result.items === items ? result : { people: {}, error: '' };
}
