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

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const router = useRouter();
  const pathname = usePathname();

  const clearSession = useCallback(() => {
    setSession(null);
    router.replace('/login');
  }, [router]);

  useEffect(() => {
    if (!session && pathname !== '/login') router.replace('/login');
    if (session && pathname === '/login') router.replace('/');
  }, [session, pathname, router]);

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
    const payload: { exp: number } = JSON.parse(
      atob(result.accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')),
    );
    if (!Number.isFinite(payload.exp) || payload.exp * 1000 <= Date.now())
      throw new Error('Session expired');
    setSession({ accessToken: result.accessToken, user, expiresAt: payload.exp * 1000 });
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
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('AuthProvider is required');
  return context;
}
