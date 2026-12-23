import { useCallback, useEffect, useState } from 'react';
import { BRAND } from '../brand.ts';

export class ApiError extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status; } }
export async function api<T>(path: string, options: { method?: string; body?: unknown; /** A 401 here is about the access code or the order, not about the owner's login. */ stay?: boolean } = {}): Promise<T> {
  const write = options.method && options.method !== 'GET';
  let res: Response;
  try {
    res = await fetch(path, { method: options.method, headers: write ? { 'Content-Type': 'application/json' } : undefined, body: write ? JSON.stringify(options.body ?? {}) : undefined });
  } catch {
    throw new ApiError(0, `The ${BRAND.name} server is not answering. Check that it is still running.`);
  }
  const body = await res.json().catch(() => ({ error: 'The server sent something unexpected.' }));
  if (res.status === 401 && !options.stay) location.assign('/login');
  if (!res.ok) throw new ApiError(res.status, body.error ?? 'Something went wrong.');
  return body as T;
}
export const post = <T,>(path: string, body?: unknown) => api<T>(path, { method: 'POST', body });

export function useApi<T>(path: string | null, stay = false) {
  const [state, set] = useState<{ data?: T; error?: string; path?: string | null }>({});
  const load = useCallback(async () => {
    if (!path) return;
    try { const data = await api<T>(path, { stay }); set({ data, path }); } catch (e) { set({ error: (e as Error).message, path }); }
  }, [path, stay]);
  useEffect(() => { void load(); }, [load]);
  // Never show one page's data under another page's address.
  return { data: state.path === path ? state.data : undefined, error: state.path === path ? state.error : undefined, reload: load, set: (data: T) => set({ data, path }) };
}
