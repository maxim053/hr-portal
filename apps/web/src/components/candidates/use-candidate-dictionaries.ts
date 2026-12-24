'use client';
import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/auth-provider';
import type { CandidateSource, CandidateTag } from './candidate-types';
import { ApiError } from '../../lib/api';

export function candidateError(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : 'Не удалось связаться с API. Попробуйте снова.';
}

export function useCandidateDictionaries() {
  const { request } = useAuth();
  const [sources, setSources] = useState<(CandidateSource & { is_active: boolean })[]>([]);
  const [tags, setTags] = useState<(CandidateTag & { is_active: boolean })[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    async function all<T>(path: string) {
      const items: T[] = [];
      for (let page = 1; ; page++) {
        const result = await request<{ items: T[]; total: number }>(
          `${path}?page=${page}&limit=100`,
        );
        items.push(...result.items);
        if (items.length >= result.total || !result.items.length) return items;
      }
    }
    Promise.all([
      all<CandidateSource & { is_active: boolean }>('/sources'),
      all<CandidateTag & { is_active: boolean }>('/tags'),
    ])
      .then(([sources, tags]) => {
        if (active) {
          setSources(sources);
          setTags(tags);
        }
      })
      .catch((error) => {
        if (active) setError(candidateError(error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [request]);
  return { sources, tags, error, loading };
}
