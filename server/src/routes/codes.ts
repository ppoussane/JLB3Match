/**
 * Signing up and in with a one-time code sent by email or SMS (POST /api/auth/code and /api/auth/verify; see the
 * contract in @game/content/types). A new account still picks a username, which the games show; it has no
 * password. The same email address or phone number always signs in to the same account.
 */
import { createHash, randomBytes } from 'node:crypto';
import { Router, type Response } from 'express';
import type { AuthResponse, CodeChannel, CodeSent } from '@game/content/types';
import type { Deps } from '../app';
import { createSession, userInfo } from '../auth';
import { cleanCode, hashCode, masked, newCode, normalizeEmail, normalizePhone, sameHash } from '../contact';
import { HttpError, invalid, isDuplicateKey } from '../errors';
import { MessagingError, type Messenger } from '../messaging';
import { RateLimiter, clientKey, rateLimit } from '../ratelimit';
import { Serial } from '../serial';
import { USERNAME_RE, obj, oneOf, str } from '../validate';

export const codeLimits = {
  /** Codes asked for per address (IP). */
  send: new RateLimiter(10, 60 * 60 * 1000),
  /** Codes tried per address (IP). */
  verify: new RateLimiter(30, 10 * 60 * 1000),
};

export const CODE_MINUTES = 10;
/** Seconds before the same address or number can get another code. */
export const RESEND_SECONDS = 60;
/** Codes per address or number per hour and per day, and wrong tries per code. */
const PER_HOUR = 5;
const PER_DAY = 10;
const MAX_ATTEMPTS = 5;
const HOUR_MS = 3600 * 1000;
/** Text messages the server sends per day at most (they cost money): SMS_DAILY_LIMIT. */
const smsToday = { day: '', count: 0 };

const CHANNELS: readonly CodeChannel[] = ['email', 'sms'];

interface CodeRow {
  id: number;
  code_hash: string;
  attempts: number;
  expires_at: Date;
  used_at: Date | null;
}

interface UserRow {
  id: number;
  username: string;
  team_id: number | null;
  banned: number;
  created_at: Date;
}

function destination(channel: CodeChannel, raw: unknown): string {
  const to = channel === 'email' ? normalizeEmail(raw) : normalizePhone(raw);
  if (!to) throw invalid(channel === 'email' ? 'Enter a valid email address.' : 'Enter a valid mobile number, like 0912 345 6789.');
  // Texts go to Iranian mobile numbers only: abroad they cost more, and open numbers invite SMS fraud.
  if (channel === 'sms' && !to.startsWith('+989')) throw invalid('Codes by text message go to Iranian mobile numbers only. Use your email address instead.');
  return to;
}

/**
 * Each code comes with a challenge, a random id only the device that asked for the code gets: verifying needs
 * both, and wrong tries count against that one code. So nobody else can use up the tries of a code sent to you.
 */
const newChallenge = (): string => randomBytes(18).toString('base64url');
const hashChallenge = (challenge: string): string => createHash('sha256').update(challenge).digest('hex');

export function codeRoutes(deps: Deps & { messenger: Messenger }): Router {
  const { db, log, now, messenger, config } = deps;
  const r = Router();
  const byIp = (prefix: string) => (req: { ip?: string }) => `${prefix}:${clientKey(req.ip)}`;
  // One code request per address at a time, so two sent at once can't both pass the limits below.
  const perAddress = new Serial();

  /** Sends a new code to an address, if its limits allow one. */
  const issue = async (channel: CodeChannel, to: string, res: Response): Promise<CodeSent> => {
    const t = now();
    const recent = await db.rows<{ created_at: Date }>(
      'SELECT created_at FROM auth_codes WHERE channel = ? AND destination = ? AND created_at > ? ORDER BY created_at DESC',
      [channel, to, new Date(t.getTime() - 24 * HOUR_MS)],
    );
    const wait = recent.length ? RESEND_SECONDS - Math.floor((t.getTime() - new Date(recent[0].created_at).getTime()) / 1000) : 0;
    if (wait > 0) {
      res.setHeader('Retry-After', String(wait));
      throw new HttpError(429, 'rate_limited', `A code was just sent. You can ask for another one in ${wait} s.`, { retryAfter: wait });
    }
    const lastHour = recent.filter((c) => new Date(c.created_at).getTime() > t.getTime() - HOUR_MS).length;
    if (lastHour >= PER_HOUR) throw new HttpError(429, 'rate_limited', 'Too many codes for this address. Try again in an hour.');
    if (recent.length >= PER_DAY) throw new HttpError(429, 'rate_limited', 'Too many codes for this address today. Try again tomorrow.');
    if (channel === 'sms' && messenger.delivers('sms')) {
      const day = t.toISOString().slice(0, 10);
      if (smsToday.day !== day) Object.assign(smsToday, { day, count: 0 });
      if (smsToday.count >= config.smsDailyLimit) {
        log.warn(`SMS daily limit (${config.smsDailyLimit}) reached`);
        throw new HttpError(503, 'sms_unavailable', "Text messages can't be sent right now. Try email, or try again tomorrow.");
      }
      smsToday.count++;
    }

    const code = newCode();
    const challenge = newChallenge();
    const { insertId } = await db.run('INSERT INTO auth_codes (channel, destination, code_hash, challenge_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)', [
      channel,
      to,
      hashCode(code, to),
      hashChallenge(challenge),
      t,
      new Date(t.getTime() + CODE_MINUTES * 60 * 1000),
    ]);
    try {
      await messenger.sendCode(channel, to, code, CODE_MINUTES);
    } catch (e) {
      // Not sent: it mustn't count against the address.
      await db.run('DELETE FROM auth_codes WHERE id = ?', [insertId]).catch(() => undefined);
      if (e instanceof MessagingError) throw new HttpError(503, 'send_failed', e.message);
      throw e;
    }
    if (!messenger.delivers(channel)) log.info(`Sign-in code for ${to}: ${code}`);
    else log.info(`Sign-in code sent to ${masked(to)}`);
    return { to, challenge, expiresIn: CODE_MINUTES * 60, resendIn: RESEND_SECONDS };
  };

  r.post('/code', rateLimit(codeLimits.send, byIp('code')), async (req, res) => {
    const body = obj(req.body);
    const channel = oneOf(body.channel, 'channel', CHANNELS);
    const to = destination(channel, body.to);
    res.json(await perAddress.run(`${channel}:${to}`, () => issue(channel, to, res)));
  });

  r.post('/verify', rateLimit(codeLimits.verify, byIp('verify')), async (req, res) => {
    const body = obj(req.body);
    const channel = oneOf(body.channel, 'channel', CHANNELS);
    const to = destination(channel, body.to);
    const code = cleanCode(body.code);
    if (!code) throw invalid('Enter the 6-digit code.');
    const challenge = str(body.challenge, 'challenge', { min: 16, max: 64, pattern: /^[\w-]+$/ });
    const t = now();
    const row = await db.one<CodeRow>('SELECT id, code_hash, attempts, expires_at, used_at FROM auth_codes WHERE challenge_hash = ? AND channel = ? AND destination = ?', [
      hashChallenge(challenge),
      channel,
      to,
    ]);
    if (row?.used_at) throw new HttpError(401, 'code_expired', 'That code was already used. Ask for a new one.');
    if (!row || new Date(row.expires_at) <= t) throw new HttpError(401, 'code_expired', 'That code has expired. Ask for a new one.');
    // The try counts before the code is checked, so tries sent at once can't all get in under the limit.
    const tried = await db.run('UPDATE auth_codes SET attempts = attempts + 1 WHERE id = ? AND attempts < ? AND used_at IS NULL', [row.id, MAX_ATTEMPTS]);
    if (tried.affectedRows !== 1) throw new HttpError(401, 'code_expired', 'Too many wrong tries. Ask for a new code.');
    if (!sameHash(hashCode(code, to), row.code_hash)) throw new HttpError(401, 'bad_code', "That code isn't right. Check it and try again.");
    // The right code: that try doesn't count (picking a free username may take a few).
    await db.run('UPDATE auth_codes SET attempts = attempts - 1 WHERE id = ? AND attempts > 0', [row.id]);

    const column = channel === 'email' ? 'email' : 'phone';
    const user = await db.one<UserRow>(`SELECT id, username, team_id, banned, created_at FROM users WHERE ${column} = ?`, [to]);
    if (user?.banned) throw new HttpError(403, 'banned', 'This account has been suspended.');
    let username: string | null = null;
    if (!user) {
      // A new account needs a username. Until it has a free one, the code stays good.
      if (body.username === undefined || body.username === null || body.username === '') {
        throw new HttpError(409, 'username_required', 'Pick a username for your new account.');
      }
      username = str(body.username, 'Username', { pattern: USERNAME_RE, hint: 'Usernames are 3 to 20 letters, digits or underscores.' });
      const taken = await db.one('SELECT id, username, password_hash, team_id, banned, created_at FROM users WHERE username = ?', [username]);
      if (taken) throw new HttpError(409, 'username_taken', 'That username is taken. Try another one.');
    }
    // Each code signs in once.
    const used = await db.run('UPDATE auth_codes SET used_at = ? WHERE id = ? AND used_at IS NULL', [t, row.id]);
    if (used.affectedRows !== 1) throw new HttpError(401, 'code_expired', 'That code was already used. Ask for a new one.');

    let status = 200;
    let info: AuthResponse['user'];
    if (user) {
      info = userInfo(user);
      await db.run('UPDATE users SET last_seen_at = ? WHERE id = ?', [t, user.id]);
    } else {
      try {
        const { insertId } = await db.run(
          `INSERT INTO users (username, password_hash, email, phone, team_id, created_at, last_seen_at) VALUES (?, '', ?, ?, NULL, ?, ?)`,
          [username, channel === 'email' ? to : null, channel === 'sms' ? to : null, t, t],
        );
        info = { id: insertId, username: username!, teamId: null, createdAt: t.toISOString() };
        status = 201;
      } catch (e) {
        if (!isDuplicateKey(e)) throw e;
        // Someone took the name (or signed up with this address) a moment ago.
        throw new HttpError(409, 'username_taken', 'That username was just taken. Ask for a new code and pick another one.');
      }
    }
    const token = await createSession(db, 'user', info.id, t);
    const out: AuthResponse = { token, user: info };
    res.status(status).json(out);
  });

  return r;
}
