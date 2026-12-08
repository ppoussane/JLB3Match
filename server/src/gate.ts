/**
 * Admin-only mode (ADMIN_ONLY): before the games open to everyone, only a signed-in admin can play them.
 * Signing in to the admin panel also sets an HttpOnly cookie holding the admin session, and every page, file and
 * API call of the games needs it. Without it, pages go to the admin panel's sign-in (and come back afterwards)
 * and everything else gets 401. The admin panel, its API and the health check stay open, so an admin can sign in.
 */
import type { Request, RequestHandler, Response } from 'express';
import { ADMIN_SESSION_MS, findAdminSession } from './auth';
import type { Queryable } from './db';
import { localized } from './i18n';

export const ADMIN_COOKIE = 'games_admin';

const cookieOptions = (req: Request) => ({ httpOnly: true, secure: req.secure, sameSite: 'lax' as const, path: '/' });

export function setAdminCookie(req: Request, res: Response, token: string): void {
  res.cookie(ADMIN_COOKIE, token, { ...cookieOptions(req), maxAge: ADMIN_SESSION_MS });
}

export function clearAdminCookie(req: Request, res: Response): void {
  res.clearCookie(ADMIN_COOKIE, cookieOptions(req));
}

export function readCookie(header: string | undefined, name: string): string | null {
  for (const part of header?.split(';') ?? []) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim()) || null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * What a phone needs to install a game: its manifest, icons and service worker (names and pictures, not the
 * game). Chrome fetches the manifest and icons without cookies, so they can't wait for the admin's.
 */
const INSTALL_FILES = /^\/(tarkib|jaddeh)\/(manifest\.webmanifest|sw\.js|icons\/[\w.-]+\.png)$/;

/** Paths anyone may use while the games are admin-only. */
const isOpen = (p: string): boolean =>
  p === '/admin' ||
  p.startsWith('/admin/') ||
  p === '/api/admin' ||
  p.startsWith('/api/admin/') ||
  p === '/api/health' ||
  p.startsWith('/.well-known/') ||
  INSTALL_FILES.test(p);

/** A browser asking for a page (not a script, image or API call). */
const wantsPage = (req: Request): boolean =>
  (req.method === 'GET' || req.method === 'HEAD') && (req.headers['sec-fetch-dest'] === 'document' || (req.headers.accept ?? '').includes('text/html'));

export function adminOnly(q: Queryable, now: () => Date): RequestHandler {
  return async (req, res, next) => {
    if (isOpen(req.path)) return next();
    const token = readCookie(req.headers.cookie, ADMIN_COOKIE);
    if (token && (await findAdminSession(q, token, now()))) return next();
    res.setHeader('Cache-Control', 'no-store');
    if (wantsPage(req)) {
      res.redirect(302, `/admin/?next=${encodeURIComponent(req.originalUrl)}`);
      return;
    }
    res.status(401).json({ error: 'admin_only', message: localized(req, 'The games are not open to everyone yet: sign in to the admin panel first.') });
  };
}
