import type { RequestHandler } from 'express';
import type { UserInfo } from '@game/content/types';
import type { Queryable } from './db';
import { HttpError } from './errors';
import { bearerToken, hashToken, newToken } from './security';

export const USER_SESSION_MS = 90 * 24 * 3600 * 1000;
export const ADMIN_SESSION_MS = 12 * 3600 * 1000;
/** last_seen_at is written at most this often per player. */
const SEEN_EVERY_MS = 5 * 60 * 1000;

export interface SessionUser {
  id: number;
  username: string;
  /** null until the player picks a club. */
  teamId: number | null;
  createdAt: Date;
  token: string;
}

export interface SessionAdmin {
  id: number;
  username: string;
  token: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: SessionUser;
      admin?: SessionAdmin;
    }
  }
}

export type SessionKind = 'user' | 'admin';

export async function createSession(q: Queryable, kind: SessionKind, subjectId: number, now: Date): Promise<string> {
  const token = newToken();
  const ttl = kind === 'user' ? USER_SESSION_MS : ADMIN_SESSION_MS;
  await q.run('INSERT INTO sessions (token_hash, kind, subject_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)', [
    hashToken(token),
    kind,
    subjectId,
    now,
    new Date(now.getTime() + ttl),
  ]);
  return token;
}

export const deleteSession = (q: Queryable, kind: SessionKind, token: string): Promise<unknown> =>
  q.run('DELETE FROM sessions WHERE token_hash = ? AND kind = ?', [hashToken(token), kind]);

export const userInfo = (u: { id: number; username: string; team_id: number | null; created_at: Date }): UserInfo => ({
  id: u.id,
  username: u.username,
  teamId: u.team_id,
  createdAt: new Date(u.created_at).toISOString(),
});

interface UserSessionRow {
  id: number;
  username: string;
  team_id: number | null;
  banned: number;
  created_at: Date;
  last_seen_at: Date | null;
}

/** Signed-in player from the Bearer token. `required: false` lets anonymous requests through (and ignores bad tokens). */
export function userAuth(q: Queryable, required: boolean, now: () => Date, onError: (e: unknown) => void): RequestHandler {
  return async (req, _res, next) => {
    const token = bearerToken(req.headers.authorization);
    if (!token) {
      if (required) throw new HttpError(401, 'unauthorized', 'Sign in first.');
      return next();
    }
    const t = now();
    const u = await q.one<UserSessionRow>(
      `SELECT u.id, u.username, u.team_id, u.banned, u.created_at, u.last_seen_at
         FROM sessions s JOIN users u ON u.id = s.subject_id
        WHERE s.token_hash = ? AND s.kind = 'user' AND s.expires_at > ?`,
      [hashToken(token), t],
    );
    if (!u) {
      if (required) throw new HttpError(401, 'unauthorized', 'Your session has expired. Sign in again.');
      return next();
    }
    if (u.banned) throw new HttpError(403, 'banned', 'This account has been suspended.');
    if (!u.last_seen_at || t.getTime() - new Date(u.last_seen_at).getTime() > SEEN_EVERY_MS) {
      q.run('UPDATE users SET last_seen_at = ? WHERE id = ?', [t, u.id]).catch(onError);
    }
    req.user = { id: u.id, username: u.username, teamId: u.team_id, createdAt: u.created_at, token };
    next();
  };
}

/** The admin whose session `token` is, unless it has expired. */
export const findAdminSession = (q: Queryable, token: string, now: Date): Promise<{ id: number; username: string } | undefined> =>
  q.one<{ id: number; username: string }>(
    `SELECT a.id, a.username
       FROM sessions s JOIN admins a ON a.id = s.subject_id
      WHERE s.token_hash = ? AND s.kind = 'admin' AND s.expires_at > ?`,
    [hashToken(token), now],
  );

export function adminAuth(q: Queryable, now: () => Date): RequestHandler {
  return async (req, _res, next) => {
    const token = bearerToken(req.headers.authorization);
    if (!token) throw new HttpError(401, 'unauthorized', 'Sign in first.');
    const a = await findAdminSession(q, token, now());
    if (!a) throw new HttpError(401, 'unauthorized', 'Your session has expired. Sign in again.');
    req.admin = { id: a.id, username: a.username, token };
    next();
  };
}
