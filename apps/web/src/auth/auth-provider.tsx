'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { api, ApiError, type User, type RequestOptions } from '../lib/api';

interface Session {
  accessToken: string;
  user: User;
  expiresAt: number;
}

interface AuthContextValue {
  user: User | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  request: <T>(path: string, options?: Omit<RequestOptions, 'token'>) => Promise<T>;
}

const TOKEN_KEY = 'hr-portal.access-token';
const expiry = (token: string): number => {
  const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
  if (!Number.isFinite(payload.exp) || payload.exp * 1000 <= Date.now())
    throw new Error('Session expired');
  return payload.exp * 1000;
};
const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [restoreError, setRestoreError] = useState(false);
  const router = useRouter();
  const pathname = usePathname();

  const clearSession = useCallback(() => {
    sessionStorage.removeItem(TOKEN_KEY);
    setSession(null);
    router.replace('/login');
  }, [router]);

  useEffect(() => {
    let cancelled = false;
    async function restore() {
      const token = sessionStorage.getItem(TOKEN_KEY);
      if (!token) {
        setReady(true);
        return;
      }
      let expiresAt: number;
      try {
        expiresAt = expiry(token);
      } catch {
        clearSession();
        setReady(true);
        return;
      }
      try {
        const user = await api<User>('/auth/me', { token });
        if (!cancelled) {
          setSession({ accessToken: token, user, expiresAt });
          setReady(true);
        }
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401) {
          clearSession();
          setReady(true);
        } else setRestoreError(true);
      }
    }
    void restore();
    return () => {
      cancelled = true;
    };
  }, [clearSession]);

  useEffect(() => {
    if (!ready) return;
    if (!session && pathname !== '/login') router.replace('/login');
    if (session && pathname === '/login') router.replace('/');
  }, [session, pathname, router, ready]);

  useEffect(() => {
    if (!session) return;
    // This only schedules UI logout; signature and expiry are checked by the API.
    let timer: ReturnType<typeof setTimeout>;
    const checkExpiry = () => {
      clearTimeout(timer);
      const remaining = session.expiresAt - Date.now();
      if (remaining <= 0) clearSession();
      else timer = setTimeout(checkExpiry, Math.min(remaining, 2147483647));
    };
    checkExpiry();
    window.addEventListener('focus', checkExpiry);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', checkExpiry);
    };
  }, [session, clearSession]);

  const token = session?.accessToken;
  const request = useCallback(
    async <T,>(path: string, options: Omit<RequestOptions, 'token'> = {}): Promise<T> => {
      if (!token) {
        clearSession();
        throw new ApiError(401);
      }
      try {
        return await api<T>(path, { ...options, token });
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) clearSession();
        throw error;
      }
    },
    [token, clearSession],
  );

  const login = async (email: string, password: string) => {
    const result = await api<{ accessToken: string; user: User }>('/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    const user = await api<User>('/auth/me', { token: result.accessToken });
    const expiresAt = expiry(result.accessToken);
    sessionStorage.setItem(TOKEN_KEY, result.accessToken);
    setSession({ accessToken: result.accessToken, user, expiresAt });
    router.replace('/');
  };

  const logout = async () => {
    const token = session?.accessToken;
    clearSession();
    if (token) {
      try {
        await api('/auth/logout', { token, method: 'POST' });
      } catch {
        // Local logout succeeds even if the API is unavailable or the token expired.
      }
    }
  };

  return (
    <AuthContext.Provider value={{ user: session?.user ?? null, login, logout, request }}>
      {!ready ? (
        <main>
          <p>
            {restoreError
              ? 'Не удалось восстановить сессию. Проверьте соединение с API.'
              : 'Восстанавливаем сессию…'}
          </p>
          {restoreError && <button onClick={() => window.location.reload()}>Повторить</button>}
        </main>
      ) : (
        children
      )}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('AuthProvider is required');
  return context;
}
