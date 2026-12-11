/**
 * Signing in and up with Google (POST /api/auth/google), and the ways to sign in the server offers
 * (GET /api/auth/options); see the contract in @game/content/types.
 *
 * A Google account signs in to the account it made. Failing that, it signs in to the account with its email
 * address, if that account has no Google account yet, and joins it; but not an account made with a password,
 * whose address nobody has checked (it might be someone else's, waiting for the owner's Google account). A new account picks a username first: the
 * popup's code works only once, so the player gets a ticket to send with the name.
 */
import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import type { AuthOptions, AuthResponse, GoogleUsernameRequired } from '@game/content/types';
import type { Deps } from '../app';
import { createSession, userInfo } from '../auth';
import { HttpError, isDuplicateKey } from '../errors';
import type { GoogleAuth, GoogleIdentity } from '../google';
import { RateLimiter, clientKey, rateLimit } from '../ratelimit';
import { obj, parseUsername, signupGame, str } from '../validate';

export const googleLimits = {
  /** Google sign-ins per address (IP). */
  signIn: new RateLimiter(30, 10 * 60 * 1000),
};

/** Minutes a new Google account has to pick its username. */
export const TICKET_MINUTES = 10;
/** New accounts waiting for a username, at most (the oldest go first). */
const MAX_TICKETS = 5000;

interface UserRow {
  id: number;
  username: string;
  team_id: number | null;
  banned: number;
  created_at: Date;
  google_id?: string | null;
  password_hash?: string;
}

/** New Google accounts waiting for a username, by ticket. Kept in memory: after a restart, the player signs in with Google again. */
class Tickets {
  private readonly waiting = new Map<string, GoogleIdentity & { expires: number }>();

  add(who: GoogleIdentity, now: Date): string {
    // Oldest first: drop the expired ones, and the oldest while there are too many.
    for (const [ticket, w] of this.waiting) {
      if (w.expires > now.getTime() && this.waiting.size < MAX_TICKETS) break;
      this.waiting.delete(ticket);
    }
    const ticket = randomBytes(18).toString('base64url');
    this.waiting.set(ticket, { sub: who.sub, email: who.email, expires: now.getTime() + TICKET_MINUTES * 60 * 1000 });
    return ticket;
  }

  get(ticket: string, now: Date): GoogleIdentity | null {
    const w = this.waiting.get(ticket);
    return w && w.expires > now.getTime() ? { sub: w.sub, email: w.email } : null;
  }

  delete(ticket: string): void {
    this.waiting.delete(ticket);
  }
}

export function googleRoutes(deps: Deps & { google: GoogleAuth | null }): Router {
  const { db, now, google } = deps;
  const r = Router();
  const tickets = new Tickets();

  r.get('/options', (_req, res) => {
    const out: AuthOptions = { googleClientId: google?.clientId ?? null, sms: deps.config.smsSignIn };
    res.setHeader('Cache-Control', 'no-cache');
    res.json(out);
  });

  r.post('/google', rateLimit(googleLimits.signIn, (req) => `google:${clientKey(req.ip)}`), async (req, res) => {
    if (!google) throw new HttpError(503, 'google_unavailable', "Signing in with Google isn't available yet.");
    const body = obj(req.body);
    const t = now();
    let ticket: string | null = null;
    let who: GoogleIdentity;
    if (body.ticket !== undefined) {
      ticket = str(body.ticket, 'ticket', { min: 16, max: 64, pattern: /^[\w-]+$/ });
      const waiting = tickets.get(ticket, t);
      if (!waiting) throw new HttpError(401, 'google_expired', 'That Google sign-in has expired. Sign in with Google again.');
      who = waiting;
    } else {
      who = await google.exchange(str(body.code, 'code', { min: 10, max: 512 }));
    }

    let user = await db.one<UserRow>('SELECT id, username, team_id, banned, created_at FROM users WHERE google_id = ?', [who.sub]);
    if (!user) {
      const byEmail = await db.one<UserRow>('SELECT id, username, team_id, banned, created_at, google_id, password_hash FROM users WHERE email = ?', [who.email]);
      // Another Google account had this address before (addresses can move between Google accounts).
      if (byEmail?.google_id) throw new HttpError(409, 'email_taken', "That Google account's email address belongs to another account.");
      if (byEmail?.password_hash) throw new HttpError(409, 'email_taken', 'That email address has an account with a password. Sign in with your username and password.');
      if (byEmail && !byEmail.banned) await db.run('UPDATE users SET google_id = ? WHERE id = ? AND google_id IS NULL', [who.sub, byEmail.id]);
      user = byEmail;
    }
    if (user?.banned) throw new HttpError(403, 'banned', 'This account has been suspended.');
    if (user) {
      if (ticket) tickets.delete(ticket);
      await db.run('UPDATE users SET last_seen_at = ? WHERE id = ?', [t, user.id]);
      const out: AuthResponse = { token: await createSession(db, 'user', user.id, t), user: userInfo(user) };
      res.json(out);
      return;
    }

    // A new account, which needs a username.
    if (!ticket) {
      const wait: Omit<GoogleUsernameRequired, 'error' | 'message'> = { ticket: tickets.add(who, t), email: who.email };
      throw new HttpError(409, 'username_required', 'Pick a username for your new account.', wait);
    }
    const username = parseUsername(body.username);
    const taken = await db.one('SELECT id, username, password_hash, team_id, banned, created_at FROM users WHERE username = ?', [username]);
    if (taken) throw new HttpError(409, 'username_taken', 'That username is taken. Try another one.');
    let id: number;
    try {
      ({ insertId: id } = await db.run(
        `INSERT INTO users (username, password_hash, email, google_id, team_id, signup_game, created_at, last_seen_at) VALUES (?, '', ?, ?, NULL, ?, ?, ?)`,
        [username, who.email, who.sub, signupGame(body, req.get('referer')), t, t],
      ));
    } catch (e) {
      if (!isDuplicateKey(e)) throw e;
      // Someone took the name a moment ago (or the same ticket was sent twice at once).
      throw new HttpError(409, 'username_taken', 'That username is taken. Try another one.');
    }
    tickets.delete(ticket);
    const out: AuthResponse = { token: await createSession(db, 'user', id, t), user: { id, username, teamId: null, createdAt: t.toISOString() } };
    res.status(201).json(out);
  });

  return r;
}
