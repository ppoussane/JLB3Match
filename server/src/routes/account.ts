/**
 * A player's account settings: their mobile number and their password (GET /api/account, PUT /api/account/phone and
 * /api/account/password), and asking for a new password when they've forgotten theirs (POST /api/auth/forgot). See
 * the contract in @game/content/types. Until the server can send texts, an admin answers that request in the admin
 * panel (routes/admin.ts): they set a new password and send it to the number in the request, and the game then asks
 * the player to pick their own.
 */
import { Router } from 'express';
import type { AccountSettings } from '@game/content/types';
import type { Deps } from '../app';
import { userAuth } from '../auth';
import { HttpError } from '../errors';
import { RateLimiter, clientKey, rateLimit } from '../ratelimit';
import { hashPassword, hashToken, verifyPassword } from '../security';
import { obj, parseNewPassword, parsePhone, str } from '../validate';

export const accountLimits = {
  /** Forgotten-password requests per address (IP). */
  forgot: new RateLimiter(5, 60 * 60 * 1000),
  /** Password changes per player, so a stolen session can't try many current passwords. */
  password: new RateLimiter(10, 10 * 60 * 1000),
};

interface AccountRow {
  phone: string | null;
  phone_verified_at: Date | null;
  password_hash: string;
  password_reset_at: Date | null;
}

const settings = (u: AccountRow): AccountSettings => ({
  phone: u.phone,
  phoneVerified: u.phone !== null && u.phone_verified_at !== null,
  hasPassword: u.password_hash !== '',
  passwordReset: u.password_reset_at !== null,
});

export function accountRoutes(deps: Deps): Router {
  const { db, log, now } = deps;
  const r = Router();
  const signedIn = userAuth(db, true, now, (e) => log.error('last_seen_at update failed', e));

  const loadAccount = async (id: number): Promise<AccountRow> => {
    const u = await db.one<AccountRow>('SELECT phone, phone_verified_at, password_hash, password_reset_at FROM users WHERE id = ?', [id]);
    if (!u) throw new HttpError(401, 'unauthorized', 'Your session has expired. Sign in again.');
    return u;
  };

  /** A forgotten password: the account's username, and the number to send a new password to. One open request per account. */
  r.post('/auth/forgot', rateLimit(accountLimits.forgot, (req) => `forgot:${clientKey(req.ip)}`), async (req, res) => {
    const b = obj(req.body);
    const username = str(b.username, 'Username', { min: 1, max: 40 });
    const phone = parsePhone(b.phone, true);
    // Usernames are on the leaderboards anyway, so saying there's no such account gives nothing away.
    const user = await db.one<{ id: number; banned: number }>('SELECT id, banned FROM users WHERE username = ?', [username]);
    if (!user) throw new HttpError(404, 'no_account', "There's no account with that username.");
    if (user.banned) throw new HttpError(403, 'banned', 'This account has been suspended.');
    const t = now();
    const open = await db.one<{ id: number }>('SELECT id FROM password_requests WHERE user_id = ? AND closed_at IS NULL', [user.id]);
    if (open) await db.run('UPDATE password_requests SET phone = ?, created_at = ? WHERE id = ?', [phone, t, open.id]);
    else await db.run('INSERT INTO password_requests (user_id, phone, created_at) VALUES (?, ?, ?)', [user.id, phone, t]);
    res.status(201).json({ ok: true });
  });

  r.get('/account', signedIn, async (req, res) => {
    res.json(settings(await loadAccount(req.user!.id)));
  });

  /** Adds, changes or removes (null or '') the player's mobile number. A new number isn't checked yet. */
  r.put('/account/phone', signedIn, async (req, res) => {
    const id = req.user!.id;
    const phone = parsePhone(obj(req.body).phone);
    const u = await loadAccount(id);
    // A number a texted code proved stays proved; a different one isn't.
    if (phone !== u.phone) await db.run('UPDATE users SET phone = ?, phone_verified_at = NULL WHERE id = ?', [phone, id]);
    res.json(settings(await loadAccount(id)));
  });

  /**
   * A new password. It needs the current one, unless the account has none (made with a texted code or Google). After
   * a password an admin set, the player picks their own here. Signs the account out everywhere else.
   */
  r.put('/account/password', signedIn, rateLimit(accountLimits.password, (req) => `password:${req.user!.id}`), async (req, res) => {
    const { id, token } = req.user!;
    const b = obj(req.body);
    const next = parseNewPassword(b.newPassword);
    const u = await loadAccount(id);
    if (u.password_hash) {
      const current = str(b.currentPassword ?? '', 'Current password', { min: 1, max: 200, trim: false });
      if (!(await verifyPassword(current, u.password_hash))) throw new HttpError(403, 'bad_credentials', 'Your current password is wrong.');
    }
    await db.run('UPDATE users SET password_hash = ?, password_reset_at = NULL WHERE id = ?', [await hashPassword(next), id]);
    await db.run("DELETE FROM sessions WHERE kind = 'user' AND subject_id = ? AND token_hash <> ?", [id, hashToken(token)]);
    res.json(settings(await loadAccount(id)));
  });

  return r;
}
