/** "Continue with Google": the code exchange with Google (src/google.ts) and the sign-in route (routes/google.ts), on in-memory tables. */
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONTENT } from '@game/content/defaults';
import type { AuthOptions, AuthResponse, GoogleUsernameRequired } from '@game/content/types';
import { createApp, type Deps } from '../src/app';
import { ConfigError, loadConfig, parseGoogle } from '../src/config';
import { ContentCache } from '../src/content';
import { HttpError } from '../src/errors';
import { GOOGLE_TOKEN_URL, createGoogleAuth, identityFrom, type GoogleAuth, type GoogleIdentity } from '../src/google';
import { silentLogger } from '../src/log';
import { codeLimits } from '../src/routes/codes';
import { googleLimits } from '../src/routes/google';
import { hashPassword } from '../src/security';
import { memoryDb } from './memorydb';

const CLIENT_ID = '1234-test.apps.googleusercontent.com';
const config = loadConfig({ GAME_DIR: '/nonexistent', RACE_DIR: '/nonexistent', ADMIN_DIR: '/nonexistent', UPLOAD_DIR: '/tmp/race-test-uploads', SMS_SIGN_IN: '1' });
let mem = memoryDb();
let clock = new Date('2026-12-06T12:00:00.000Z');

/** Google, played by the test: each code it knows stands for a Google account. */
const accounts = new Map<string, GoogleIdentity>();
const google: GoogleAuth = {
  clientId: CLIENT_ID,
  async exchange(code) {
    const who = accounts.get(code);
    if (!who) throw new HttpError(401, 'google_rejected', "Google didn't confirm the sign-in. Try again.");
    return who;
  },
};

/** The server with Google sign-in set up, and one without it; then both again, out of text messages for the day. */
let base = '';
let without = '';
let textsOut = '';
let textsOutWithout = '';
const closers: (() => Promise<void>)[] = [];

beforeAll(async () => {
  const { rowsFrom } = await import('./helpers');
  const content = new ContentCache(async () => rowsFrom(DEFAULT_CONTENT));
  // The apps read `mem.db` on every request, so each test gets fresh tables.
  const db = new Proxy({} as typeof mem.db, {
    get: (_t, key) => {
      const v = (mem.db as unknown as Record<string | symbol, unknown>)[key];
      return typeof v === 'function' ? v.bind(mem.db) : v;
    },
  });
  const serve = async (g: GoogleAuth | null, more: Partial<Deps> = {}): Promise<string> => {
    const server = createApp({ db, config, content, log: silentLogger, now: () => clock, google: g, ...more }).listen(0);
    await new Promise<void>((r) => server.once('listening', () => r()));
    closers.push(() => new Promise((r) => server.close(() => r())));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };
  base = await serve(google);
  without = await serve(null);
  const noTexts: Partial<Deps> = { config: { ...config, smsDailyLimit: 0 }, messenger: { delivers: () => true, sendCode: async () => undefined } };
  textsOut = await serve(google, noTexts);
  textsOutWithout = await serve(null, noTexts);
});

afterAll(() => Promise.all(closers.map((close) => close())));

beforeEach(() => {
  mem = memoryDb();
  accounts.clear();
  clock = new Date('2026-12-06T12:00:00.000Z');
  googleLimits.signIn.clear();
  codeLimits.send.clear();
});

const later = (seconds: number) => {
  clock = new Date(clock.getTime() + seconds * 1000);
};

async function call<T = Record<string, unknown>>(
  method: string,
  url: string,
  body?: unknown,
  opts: { server?: string; token?: string; lang?: string } = {},
): Promise<{ status: number; body: T }> {
  const res = await fetch((opts.server ?? base) + url, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.lang ? { 'accept-language': opts.lang } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as T };
}

describe('signing in with Google', () => {
  it('tell the games whether it is set up', async () => {
    expect((await call<AuthOptions>('GET', '/api/auth/options')).body).toEqual({ googleClientId: CLIENT_ID, sms: true });
    expect((await call<AuthOptions>('GET', '/api/auth/options', undefined, { server: without })).body).toEqual({ googleClientId: null, sms: true });
    const off = await call('POST', '/api/auth/google', { code: 'any-code-at-all' }, { server: without });
    expect(off.status).toBe(503);
    expect(off.body.error).toBe('google_unavailable');
  });

  it('is offered in messages only when it is set up', async () => {
    const abroad = { channel: 'sms', to: '+447700900123' };
    expect((await call('POST', '/api/auth/code', abroad)).body.message).toBe('Codes by text message go to Iranian mobile numbers only. Sign in with Google instead.');
    expect((await call('POST', '/api/auth/code', abroad, { server: without })).body.message).toBe('Codes by text message go to Iranian mobile numbers only.');
    expect((await call('POST', '/api/auth/code', abroad, { server: without, lang: 'fa' })).body.message).toBe('کد پیامکی فقط به شماره‌های موبایل ایرانی فرستاده می‌شود.');

    const home = { channel: 'sms', to: '09121234567' };
    const out = await call('POST', '/api/auth/code', home, { server: textsOut });
    expect(out.status).toBe(503);
    expect(out.body).toMatchObject({ error: 'sms_unavailable', message: "Text messages can't be sent right now. Sign in with Google, or try again tomorrow." });
    expect((await call('POST', '/api/auth/code', home, { server: textsOutWithout })).body.message).toBe("Text messages can't be sent right now. Try again tomorrow.");
    expect((await call('POST', '/api/auth/code', home, { server: textsOutWithout, lang: 'fa' })).body.message).toBe('فعلاً امکان فرستادن پیامک نیست. فردا دوباره امتحان کن.');
  });

  it('make a new account once it has a username, then sign in to it again', async () => {
    accounts.set('code-one-1234', { sub: '1001', email: 'rider@gmail.com' });
    const first = await call<GoogleUsernameRequired>('POST', '/api/auth/google', { code: 'code-one-1234' });
    expect(first.status).toBe(409);
    expect(first.body).toMatchObject({ error: 'username_required', email: 'rider@gmail.com', ticket: expect.stringMatching(/^[\w-]{24}$/) });
    const { ticket } = first.body;

    // A taken name, or a bad one, keeps the ticket good.
    mem.users.push({ id: 1, username: 'Taken', password_hash: '', team_id: null, banned: 0, created_at: clock, last_seen_at: null });
    expect((await call('POST', '/api/auth/google', { ticket, username: 'taken' })).body.error).toBe('username_taken');
    expect((await call('POST', '/api/auth/google', { ticket, username: 'no spaces' })).status).toBe(400);
    const made = await call<AuthResponse>('POST', '/api/auth/google', { ticket, username: 'G_Rider' });
    expect(made.status).toBe(201);
    expect(made.body.user).toMatchObject({ id: 2, username: 'G_Rider', teamId: null });
    expect(mem.users[1]).toMatchObject({ username: 'G_Rider', email: 'rider@gmail.com', google_id: '1001', phone: null, password_hash: '' });
    expect((await call('GET', '/api/me', undefined, { token: made.body.token })).status).toBe(200);

    // A ticket makes one account.
    expect((await call('POST', '/api/auth/google', { ticket, username: 'G_Rider_2' })).body.error).toBe('google_expired');
    // The same Google account signs in to the same account, even once its address has changed.
    accounts.set('code-two-1234', { sub: '1001', email: 'new.address@gmail.com' });
    const again = await call<AuthResponse>('POST', '/api/auth/google', { code: 'code-two-1234' });
    expect(again.status).toBe(200);
    expect(again.body.user.id).toBe(made.body.user.id);
    expect(mem.users).toHaveLength(2);
  });

  it('give a new account ten minutes to pick its username', async () => {
    accounts.set('code-late-1234', { sub: '2002', email: 'late@gmail.com' });
    const { body } = await call<GoogleUsernameRequired>('POST', '/api/auth/google', { code: 'code-late-1234' });
    later(10 * 60 + 1);
    const late = await call('POST', '/api/auth/google', { ticket: body.ticket, username: 'late_one' });
    expect(late.status).toBe(401);
    expect(late.body.error).toBe('google_expired');
    const fa = await call('POST', '/api/auth/google', { ticket: body.ticket, username: 'late_one' }, { lang: 'fa' });
    expect(fa.body.message).toBe('مهلت ورود با Google تمام شد. دوباره با Google وارد شو.');
    expect(mem.users).toHaveLength(0);
  });

  it("join the account with the Google account's address, made before with an email code", async () => {
    mem.users.push({ id: 1, username: 'mail_rider', password_hash: '', email: 'rider@gmail.com', phone: null, team_id: 2, banned: 0, created_at: clock, last_seen_at: null });
    accounts.set('code-join-1234', { sub: '3003', email: 'rider@gmail.com' });
    const joined = await call<AuthResponse>('POST', '/api/auth/google', { code: 'code-join-1234' });
    expect(joined.status).toBe(200);
    expect(joined.body.user).toMatchObject({ id: 1, username: 'mail_rider', teamId: 2 });
    expect(mem.users[0].google_id).toBe('3003');

    // Another Google account that has that address now doesn't get in.
    accounts.set('code-other-1234', { sub: '3004', email: 'rider@gmail.com' });
    const other = await call('POST', '/api/auth/google', { code: 'code-other-1234' });
    expect(other.status).toBe(409);
    expect(other.body.error).toBe('email_taken');
  });

  it('leave an account made with a password alone: nobody has checked its address', async () => {
    // Made with an email address and a password on 2026-12-09 or 10, when sign-up asked for one.
    mem.users.push({ id: 1, username: 'early_bird', password_hash: await hashPassword('secret12'), email: 'victim@gmail.com', google_id: null, team_id: null, banned: 0, created_at: clock, last_seen_at: null });
    accounts.set('code-victim-1234', { sub: '5005', email: 'victim@gmail.com' });
    const google = await call('POST', '/api/auth/google', { code: 'code-victim-1234' });
    expect(google.status).toBe(409);
    expect(google.body).toEqual({ error: 'email_taken', message: 'That email address has an account with a password. Sign in with your username and password.' });
    expect(mem.users[0]).toMatchObject({ username: 'early_bird', email: 'victim@gmail.com', google_id: null });
    // Its owner signs in with the password, by email or username.
    expect((await call('POST', '/api/auth/login', { login: 'victim@gmail.com', password: 'secret12' })).status).toBe(200);
    expect((await call('POST', '/api/auth/login', { username: 'Early_Bird', password: 'secret12' })).status).toBe(200);
  });

  it("keep suspended players out, and pass on Google's answer", async () => {
    mem.users.push({ id: 1, username: 'banned_one', password_hash: '', google_id: '4004', team_id: null, banned: 1, created_at: clock, last_seen_at: null });
    mem.users.push({ id: 2, username: 'banned_two', password_hash: '', email: 'two@gmail.com', team_id: null, banned: 1, created_at: clock, last_seen_at: null });
    accounts.set('code-banned-1234', { sub: '4004', email: 'one@gmail.com' });
    accounts.set('code-banned-5678', { sub: '4005', email: 'two@gmail.com' });
    expect((await call('POST', '/api/auth/google', { code: 'code-banned-1234' })).status).toBe(403);
    expect((await call('POST', '/api/auth/google', { code: 'code-banned-5678' })).status).toBe(403);
    expect(mem.users[1].google_id).toBeUndefined();

    const turnedDown = await call('POST', '/api/auth/google', { code: 'unknown-code-1234' });
    expect(turnedDown.status).toBe(401);
    expect(turnedDown.body.error).toBe('google_rejected');
    expect((await call('POST', '/api/auth/google', {})).status).toBe(400);
    expect((await call('POST', '/api/auth/google', { ticket: 'not-a-ticket-it-gave-out', username: 'guesser' })).body.error).toBe('google_expired');
  });
});

/** An ID token with these claims (the signature isn't read). */
const idToken = (claims: Record<string, unknown>) => ['e30', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'signature'].join('.');
const GOOD = { iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: '1001', email: 'Rider@Gmail.com', email_verified: true, exp: Date.parse('2026-12-06T13:00:00Z') / 1000 };

describe("Google's ID token", () => {
  const verdict = (claims: Record<string, unknown>): string => {
    try {
      identityFrom(idToken(claims), CLIENT_ID, clock);
      return 'ok';
    } catch (e) {
      return (e as HttpError).code;
    }
  };

  it('gives the account when the token is for this client and still works', () => {
    expect(identityFrom(idToken(GOOD), CLIENT_ID, clock)).toEqual({ sub: '1001', email: 'rider@gmail.com' });
    expect(verdict({ ...GOOD, iss: 'accounts.google.com', email_verified: 'true' })).toBe('ok');
  });

  it('turns down tokens for another client or issuer, old ones, odd ids and unverified addresses', () => {
    expect(verdict({ ...GOOD, aud: 'other.apps.googleusercontent.com' })).toBe('google_rejected');
    expect(verdict({ ...GOOD, iss: 'https://accounts.example.com' })).toBe('google_rejected');
    expect(verdict({ ...GOOD, exp: clock.getTime() / 1000 })).toBe('google_rejected');
    expect(verdict({ ...GOOD, sub: '1'.repeat(65) })).toBe('google_rejected');
    expect(verdict({ ...GOOD, sub: 1001 })).toBe('google_rejected');
    expect(verdict({ ...GOOD, email_verified: false })).toBe('google_unverified');
    expect(verdict({ ...GOOD, email: undefined })).toBe('google_unverified');
    expect(() => identityFrom('not.a-token', CLIENT_ID, clock)).toThrow(HttpError);
  });
});

describe('the code exchange with Google', () => {
  const settings = { clientId: CLIENT_ID, clientSecret: 'test-secret' };
  const answer = (status: number, body: unknown) =>
    vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));
  const outcome = (fetchFn: typeof fetch) =>
    createGoogleAuth(settings, silentLogger, () => clock, fetchFn)
      .exchange('the-code')
      .then(
        () => 'ok',
        (e: HttpError) => `${e.status} ${e.code}`,
      );

  it('sends the code with the client secret, and reads the account from the answer', async () => {
    const fetchFn = answer(200, { access_token: 'ya29.x', expires_in: 3599, id_token: idToken(GOOD) });
    expect(await createGoogleAuth(settings, silentLogger, () => clock, fetchFn).exchange('the-code')).toEqual({ sub: '1001', email: 'rider@gmail.com' });
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(GOOGLE_TOKEN_URL);
    expect(init?.method).toBe('POST');
    expect(Object.fromEntries(new URLSearchParams(String(init?.body)))).toEqual({
      code: 'the-code',
      client_id: CLIENT_ID,
      client_secret: 'test-secret',
      redirect_uri: 'postmessage',
      grant_type: 'authorization_code',
    });
  });

  it('tells a turned-down code from Google being out of reach', async () => {
    expect(await outcome(answer(400, { error: 'invalid_grant', error_description: 'Bad Request' }))).toBe('401 google_rejected');
    expect(await outcome(answer(401, { error: 'invalid_client', error_description: 'Unauthorized' }))).toBe('401 google_rejected');
    expect(await outcome(answer(200, { access_token: 'ya29.x' }))).toBe('401 google_rejected');
    expect(await outcome(answer(500, { error: 'internal_failure' }))).toBe('502 google_unreachable');
    // Google's error page, as it answers this server's requests for its signing keys.
    expect(await outcome(answer(403, '<!DOCTYPE html><title>Error 403 (Forbidden)!!1</title>'))).toBe('502 google_unreachable');
    expect(
      await outcome(
        vi.fn(async () => {
          throw new TypeError('fetch failed');
        }),
      ),
    ).toBe('502 google_unreachable');
  });
});

describe('the Google settings', () => {
  it('take both the client id and the secret, or neither', () => {
    expect(parseGoogle({})).toBeNull();
    expect(parseGoogle({ GOOGLE_CLIENT_ID: ` ${CLIENT_ID} `, GOOGLE_CLIENT_SECRET: 'GOCSPX-test' })).toEqual({ clientId: CLIENT_ID, clientSecret: 'GOCSPX-test' });
    expect(() => parseGoogle({ GOOGLE_CLIENT_ID: CLIENT_ID })).toThrow(ConfigError);
    expect(() => parseGoogle({ GOOGLE_CLIENT_SECRET: 'GOCSPX-test' })).toThrow(ConfigError);
    // Swapped when pasted in.
    expect(() => parseGoogle({ GOOGLE_CLIENT_ID: 'GOCSPX-test', GOOGLE_CLIENT_SECRET: CLIENT_ID })).toThrow(/apps\.googleusercontent\.com/);
  });
});
