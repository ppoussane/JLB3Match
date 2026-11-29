import { currentAccount, type Account } from './session';
import type {
  RaceBoard,
  RaceProgress,
  RaceRunFinish,
  RaceRunResult,
  RaceRunStart,
  RaceRunStarted,
  RaceSaveResponse,
} from './types';

/**
 * The games server's API. The game is normally served by that server (at /race/), so requests go to the
 * same address; a build for an app store would set VITE_API_URL to the server instead.
 */
const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** The rest of the error body (e.g. the server's copy on a save conflict). */
    readonly body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** True when the server couldn't be reached at all (offline, or no server in development). */
export const isOffline = (e: unknown): boolean => e instanceof ApiFailure && e.status === 0;

async function call<T>(method: string, path: string, body?: unknown, opts: { timeoutMs?: number; token?: string | null; keepalive?: boolean } = {}): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 8000);
  const token = opts.token !== undefined ? opts.token : (currentAccount()?.token ?? null);
  try {
    const res = await fetch(`${BASE}/api${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
      keepalive: opts.keepalive,
    });
    const text = await res.text();
    // A proxy in front with nothing behind it (the Vite dev server without the games server, a restart).
    if (!text && res.status >= 500) throw new ApiFailure(0, 'offline', "Can't reach the server right now.");
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // The Vite dev server without the games server answers with a page or a proxy error.
      throw new ApiFailure(res.ok || res.status >= 500 ? 0 : res.status, 'bad_response', "Can't reach the server right now.");
    }
    if (!res.ok) {
      const err = (data ?? {}) as Record<string, unknown>;
      throw new ApiFailure(res.status, String(err.error ?? 'error'), String(err.message ?? `Request failed (${res.status}).`), err);
    }
    return data as T;
  } catch (e) {
    if (e instanceof ApiFailure) throw e;
    throw new ApiFailure(0, 'offline', "Can't reach the server. Check your connection.");
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  /** Road Atlas accounts start without a Matchday club; the player picks one there. */
  register: (username: string, password: string): Promise<Account> => call<Account>('POST', '/auth/register', { username, password }, { token: null }),
  login: (username: string, password: string): Promise<Account> => call<Account>('POST', '/auth/login', { username, password }, { token: null }),
  logout: (token: string): Promise<unknown> => call('POST', '/auth/logout', undefined, { token, timeoutMs: 4000 }),
  getSave: (): Promise<RaceSaveResponse> => call<RaceSaveResponse>('GET', '/race/save'),
  putSave: (progress: RaceProgress, revision: number, keepalive = false): Promise<RaceSaveResponse> =>
    call<RaceSaveResponse>('PUT', '/race/save', { progress, revision }, { keepalive }),
  startRun: (start: RaceRunStart): Promise<RaceRunStarted> => call<RaceRunStarted>('POST', '/race/runs', start, { timeoutMs: 5000 }),
  finishRun: (runId: number, finish: RaceRunFinish): Promise<RaceRunResult> => call<RaceRunResult>('POST', `/race/runs/${runId}/finish`, finish),
  leaderboard: (levelId: string): Promise<RaceBoard> => call<RaceBoard>('GET', `/race/leaderboard/${encodeURIComponent(levelId)}?limit=50`),
};
