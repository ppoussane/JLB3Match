/** Admin API client. The token lives in localStorage; any 401 signs the admin out. */
import type { AdminApiError } from '@server/admin-api';

const TOKEN_KEY = 'matchday.admin.token';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly body: Partial<AdminApiError> & Record<string, unknown> = {},
  ) {
    super(message);
  }
  /** checkLevel errors sent with level_invalid. */
  get errors(): string[] {
    return Array.isArray(this.body.errors) ? (this.body.errors as string[]) : [];
  }
}

type Listener = (token: string | null) => void;
const listeners = new Set<Listener>();

function readToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

let token = readToken();

export const auth = {
  get token(): string | null {
    return token;
  },
  set(t: string | null): void {
    token = t;
    try {
      if (t) localStorage.setItem(TOKEN_KEY, t);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      // storage blocked: the session lasts until the tab closes
    }
    for (const l of listeners) l(t);
  },
  subscribe(l: Listener): () => void {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

async function request<T>(method: string, path: string, body?: BodyInit, contentType?: string): Promise<T> {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (contentType) headers['content-type'] = contentType;
  let res: Response;
  try {
    res = await fetch(`/api/admin${path}`, { method, headers, body });
  } catch {
    throw new ApiError(0, 'network', "Can't reach the server. Check your connection.");
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = (data ?? {}) as Partial<AdminApiError> & Record<string, unknown>;
    if (res.status === 401 && path !== '/login') auth.set(null);
    throw new ApiError(res.status, err.error ?? 'error', err.message ?? `Request failed (${res.status}).`, err);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string): Promise<T> => request<T>('GET', path),
  post: <T>(path: string, body: unknown = {}): Promise<T> => request<T>('POST', path, JSON.stringify(body), 'application/json'),
  put: <T>(path: string, body: unknown): Promise<T> => request<T>('PUT', path, JSON.stringify(body), 'application/json'),
  del: <T = { ok: true }>(path: string): Promise<T> => request<T>('DELETE', path),
  /** Uploads an image file; returns its URL (/uploads/...). */
  async upload(file: File): Promise<string> {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new ApiError(415, 'unsupported_type', 'Choose a PNG, JPEG or WebP image.');
    if (file.size > 5 * 1024 * 1024) throw new ApiError(413, 'too_large', 'Images can be at most 5 MB.');
    const { url } = await request<{ url: string }>('POST', '/uploads', file, file.type);
    return url;
  },
};

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));
