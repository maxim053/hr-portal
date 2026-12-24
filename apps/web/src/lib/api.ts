import { readPublicEnv } from '../config/env';

const { apiUrl } = readPublicEnv();

export interface User {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'hr' | 'manager' | 'interviewer';
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export class ApiError extends Error {
  constructor(public readonly status: number) {
    super(`API returned HTTP ${status}`);
  }
}

export async function api<T>(
  path: string,
  options: { token?: string; body?: unknown; method?: string } = {},
): Promise<T> {
  const response = await fetch(`${apiUrl}/api${path}`, {
    method: options.method ?? 'GET',
    headers: {
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(7000),
  });
  if (!response.ok) throw new ApiError(response.status);
  return response.json() as Promise<T>;
}
