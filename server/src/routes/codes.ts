/**
 * Signing up and in with a one-time code texted to an Iranian mobile number (POST /api/auth/code and
 * /api/auth/verify; see the contract in @game/content/types). Off unless SMS_SIGN_IN is on: the games then
 * hide it (GET /api/auth/options) and these answer 403 sms_off. A new account still picks a username, which the
 * games show; it has no password. A number a code proved always signs in to the same account (users.verified_phone);
 * numbers players type in for their account aren't proved, so a code never signs in to those accounts. Players
 * without an Iranian number sign in with Google (google.ts), when the server has it set up; the messages say so only then.
 */
import { createHash, randomBytes } from 'node:crypto';
import { Router, type RequestHandler, type Response } from 'express';
import type { AuthResponse, CodeChannel, CodeSent } from '@game/content/types';
import type { Deps } from '../app';
import { createSession, userInfo } from '../auth';
import { cleanCode, hashCode, masked, newCode, normalizePhone, sameHash } from '../contact';
import { HttpError, invalid, isDuplicateKey } from '../errors';
import type { GoogleAuth } from '../google';
import { MessagingError, type Messenger } from '../messaging';
import { RateLimiter, clientKey, rateLimit } from '../ratelimit';
import { Serial } from '../serial';
import { obj, oneOf, parseUsername, signupGame, str } from '../validate';

export const codeLimits = {
  /** Codes asked for per address (IP). */
  send: new RateLimiter(10, 60 * 60 * 1000),
  /** Codes tried per address (IP). */
  verify: new RateLimiter(30, 10 * 60 * 1000),
};

export const CODE_MINUTES = 10;
/** Seconds before the same number can get another code. */
export const RESEND_SECONDS = 60;
/** Codes per number per hour and per day, and wrong tries per code. */
const PER_HOUR = 5;
const PER_DAY = 10;
const MAX_ATTEMPTS = 5;
const HOUR_MS = 3600 * 1000;
/** Text messages the server sends per day at most (they cost money): SMS_DAILY_LIMIT. */
const smsToday = { day: '', count: 0 };

const CHANNELS: readonly CodeChannel[] = ['sms'];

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

/** The number a code goes to. `google`: the server offers Google sign-in, so other numbers can use that. */
function destination(raw: unknown, google: boolean): string {
  const to = normalizePhone(raw);
  if (!to) throw invalid('Enter a valid mobile number, like 0912 345 6789.');
  // Texts go to Iranian mobile numbers only: abroad they cost more, and open numbers invite SMS fraud.
  if (!to.startsWith('+989')) {
    throw invalid(google ? 'Codes by text message go to Iranian mobile numbers only. Sign in with Google instead.' : 'Codes by text message go to Iranian mobile numbers only.');
  }
  return to;
}

/**
 * Each code comes with a challenge, a random id only the device that asked for the code gets: verifying needs
 * both, and wrong tries count against that one code. So nobody else can use up the tries of a code sent to you.
 */
const newChallenge = (): string => randomBytes(18).toString('base64url');
const hashChallenge = (challenge: string): string => createHash('sha256').update(challenge).digest('hex');

export function codeRoutes(deps: Deps & { messenger: Messenger; google: GoogleAuth | null }): Router {
  const { db, log, now, messenger, config } = deps;
  const google = !!deps.google;
  const r = Router();
  const byIp = (prefix: string) => (req: { ip?: string }) => `${prefix}:${clientKey(req.ip)}`;
  // One code request per number at a time, so two sent at once can't both pass the limits below.
  const perAddress = new Serial();
  const smsOn: RequestHandler = (_req, _res, next) =>
    next(config.smsSignIn ? undefined : new HttpError(403, 'sms_off', 'Signing in by text message is off for now. Use your username and password.'));

  /** Sends a new code to a number, if its limits allow one. */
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
    if (lastHour >= PER_HOUR) throw new HttpError(429, 'rate_limited', 'Too many codes for this number. Try again in an hour.');
    if (recent.length >= PER_DAY) throw new HttpError(429, 'rate_limited', 'Too many codes for this number today. Try again tomorrow.');
    if (messenger.delivers(channel)) {
      const day = t.toISOString().slice(0, 10);
      if (smsToday.day !== day) Object.assign(smsToday, { day, count: 0 });
      if (smsToday.count >= config.smsDailyLimit) {
        log.warn(`SMS daily limit (${config.smsDailyLimit}) reached`);
        throw new HttpError(
          503,
          'sms_unavailable',
          google ? "Text messages can't be sent right now. Sign in with Google, or try again tomorrow." : "Text messages can't be sent right now. Try again tomorrow.",
        );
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
      // Not sent: it mustn't count against the number.
      await db.run('DELETE FROM auth_codes WHERE id = ?', [insertId]).catch(() => undefined);
      if (e instanceof MessagingError) throw new HttpError(503, 'send_failed', e.message);
      throw e;
    }
    if (!messenger.delivers(channel)) log.info(`Sign-in code for ${to}: ${code}`);
    else log.info(`Sign-in code sent to ${masked(to)}`);
    return { to, challenge, expiresIn: CODE_MINUTES * 60, resendIn: RESEND_SECONDS };
  };

  r.post('/code', smsOn, rateLimit(codeLimits.send, byIp('code')), async (req, res) => {
    const body = obj(req.body);
    const channel = oneOf(body.channel, 'channel', CHANNELS);
    const to = destination(body.to, google);
    res.json(await perAddress.run(`${channel}:${to}`, () => issue(channel, to, res)));
  });

  r.post('/verify', smsOn, rateLimit(codeLimits.verify, byIp('verify')), async (req, res) => {
    const body = obj(req.body);
    const channel = oneOf(body.channel, 'channel', CHANNELS);
    const to = destination(body.to, google);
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

    const user = await db.one<UserRow>('SELECT id, username, team_id, banned, created_at FROM users WHERE verified_phone = ?', [to]);
    if (user?.banned) throw new HttpError(403, 'banned', 'This account has been suspended.');
    let username: string | null = null;
    if (!user) {
      // A new account needs a username. Until it has a free one, the code stays good.
      if (body.username === undefined || body.username === null || body.username === '') {
        throw new HttpError(409, 'username_required', 'Pick a username for your new account.');
      }
      username = parseUsername(body.username);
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
          `INSERT INTO users (username, password_hash, phone, phone_verified_at, team_id, signup_game, created_at, last_seen_at) VALUES (?, '', ?, ?, NULL, ?, ?, ?)`,
          [username, to, t, signupGame(body, req.get('referer')), t, t],
        );
        info = { id: insertId, username: username!, teamId: null, createdAt: t.toISOString() };
        status = 201;
      } catch (e) {
        if (!isDuplicateKey(e)) throw e;
        // Someone took the name (or signed up with this number) a moment ago.
        throw new HttpError(409, 'username_taken', 'That username was just taken. Ask for a new code and pick another one.');
      }
    }
    const token = await createSession(db, 'user', info.id, t);
    const out: AuthResponse = { token, user: info };
    res.status(status).json(out);
  });

  return r;
}
