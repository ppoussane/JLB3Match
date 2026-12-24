/**
 * Accounts end to end, on in-memory tables: signing up with a username and a password (and a mobile number if the
 * player gives one), the account settings, and a forgotten password answered by an admin.
 */
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '@game/content/defaults';
import { MAX_TARKIB_COINS } from '@game/content/coins';
import type { AccountSettings, AuthResponse, CodeChannel, CodeSent, CoinsResponse } from '@game/content/types';
import { MAX_BANK } from '@race/net/progress';
import type { RaceSaveResponse } from '@race/net/types';
import { MAX_JADDEH_COINS, type AdminUser, type PasswordRequestsResponse } from '../src/admin-api';
import { createApp } from '../src/app';
import { loadConfig } from '../src/config';
import { ContentCache } from '../src/content';
import { silentLogger } from '../src/log';
import type { Messenger } from '../src/messaging';
import { accountLimits } from '../src/routes/account';
import { adminLimits } from '../src/routes/admin';
import { codeLimits } from '../src/routes/codes';
import { limits } from '../src/routes/public';
import { hashPassword } from '../src/security';
import { memoryDb } from './memorydb';

const config = loadConfig({ GAME_DIR: '/nonexistent', RACE_DIR: '/nonexistent', ADMIN_DIR: '/nonexistent', UPLOAD_DIR: '/tmp/accounts-test-uploads', SMS_SIGN_IN: '1' });
let mem = memoryDb();
let clock = new Date('2026-12-10T12:00:00.000Z');
let base = '';
let close: () => Promise<void>;
let sent: { to: string; code: string }[] = [];
const messenger: Messenger = {
  async sendCode(_channel, to, code) {
    sent.push({ to, code });
  },
  delivers: () => true,
};

beforeAll(async () => {
  const { rowsFrom } = await import('./helpers');
  const content = new ContentCache(async () => rowsFrom(DEFAULT_CONTENT));
  const db = new Proxy({} as typeof mem.db, {
    get: (_t, key) => {
      const v = (mem.db as unknown as Record<string | symbol, unknown>)[key];
      return typeof v === 'function' ? v.bind(mem.db) : v;
    },
  });
  const app = createApp({ db, config, content, log: silentLogger, now: () => clock, messenger });
  const server = app.listen(0);
  await new Promise<void>((r) => server.once('listening', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => new Promise((r) => server.close(() => r()));
});

afterAll(() => close());

beforeEach(() => {
  mem = memoryDb();
  sent = [];
  clock = new Date('2026-12-10T12:00:00.000Z');
  for (const l of [...Object.values(limits), ...Object.values(accountLimits), ...Object.values(adminLimits), ...Object.values(codeLimits)]) l.clear();
});

type Body = Record<string, unknown> & { error?: string; message?: string };

async function call<T = Body>(method: string, url: string, body?: unknown, token?: string, lang?: string): Promise<{ status: number; body: T }> {
  const res = await fetch(base + url, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(lang ? { 'accept-language': lang } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as T };
}

async function signUp(username: string, extra: Record<string, unknown> = {}): Promise<string> {
  const res = await call<AuthResponse>('POST', '/api/auth/register', { username, password: 'first-pass-1', ...extra });
  expect(res.status).toBe(201);
  return res.body.token;
}

const signIn = (login: string, password: string) => call<AuthResponse & Body>('POST', '/api/auth/login', { login, password });
const settingsOf = async (token: string) => (await call<AccountSettings>('GET', '/api/account', undefined, token)).body;

async function adminToken(): Promise<string> {
  mem.admins.push({ id: 1, username: 'boss', password_hash: await hashPassword('admin-secret-1'), created_at: clock, last_login_at: null });
  const res = await call<{ token: string }>('POST', '/api/admin/login', { username: 'boss', password: 'admin-secret-1' });
  expect(res.status).toBe(200);
  return res.body.token;
}

describe('signing up with a username', () => {
  it('needs only a unique username and a password; a mobile number is optional, unchecked, and may repeat', async () => {
    const kim = await signUp('Kim_9', { phone: '۰۹۱۲ ۱۲۳ ۴۵۶۷' });
    expect(await settingsOf(kim)).toEqual({ phone: '+989121234567', phoneVerified: false, hasPassword: true, passwordReset: false });
    // Someone else may give the same number (a family's phone, say); only the username has to be free.
    await signUp('kim_sister', { phone: '09121234567' });
    const plain = await signUp('no_phone');
    expect(await settingsOf(plain)).toMatchObject({ phone: null });
    expect(mem.users.map((u) => [u.username, u.phone])).toEqual([
      ['Kim_9', '+989121234567'],
      ['kim_sister', '+989121234567'],
      ['no_phone', null],
    ]);

    const taken = await call('POST', '/api/auth/register', { username: 'KIM_9', password: 'another-pass' }, undefined, 'fa');
    expect(taken).toEqual({ status: 409, body: { error: 'username_taken', message: 'این نام کاربری قبلاً گرفته شده. یکی دیگر امتحان کن.' } });
    const badPhone = await call('POST', '/api/auth/register', { username: 'new_one', password: 'another-pass', phone: '12345' }, undefined, 'fa');
    expect(badPhone.body.message).toBe('یک شماره موبایل درست وارد کن، مثل ۰۹۱۲ ۳۴۵ ۶۷۸۹.');
    // Games from before send an email address too: it's left out.
    await signUp('old_game', { email: 'old@example.com' });
    expect(mem.users.find((u) => u.username === 'old_game')?.email).toBeNull();

    expect((await signIn('kim_9', 'first-pass-1')).status).toBe(200);
    const wrong = await call('POST', '/api/auth/login', { login: 'kim_9', password: 'nope-nope' }, undefined, 'fa');
    expect(wrong).toEqual({ status: 401, body: { error: 'bad_credentials', message: 'نام کاربری یا رمز عبور اشتباه است.' } });
  });

  it('records the game the account is made in, which the admin panel shows and filters by', async () => {
    await signUp('from_tarkib', { game: 'tarkib' });
    await signUp('from_jaddeh', { game: 'jaddeh' });
    // A game from before says nothing: the page the request came from tells.
    const old = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', referer: 'https://charehco.ir/jaddeh/l/u4?d=120' },
      body: JSON.stringify({ username: 'old_jaddeh', password: 'first-pass-1' }),
    });
    expect(old.status).toBe(201);
    await signUp('unknown', { game: 'chess' });
    expect(mem.users.map((u) => [u.username, u.signup_game])).toEqual([
      ['from_tarkib', 'tarkib'],
      ['from_jaddeh', 'jaddeh'],
      ['old_jaddeh', 'jaddeh'],
      ['unknown', null],
    ]);

    // What each has done in Jaddeh: a save, finished runs, levels.
    const id = mem.users.find((u) => u.username === 'from_jaddeh')!.id;
    mem.saves.set(id, { progress: '{}', revision: 1, updated_at: clock });
    for (const status of ['finished', 'finished', 'rejected'] as const)
      mem.runs.push({
        id: mem.runs.length + 1,
        user_id: id,
        guest_hash: null,
        level_id: 'tehran',
        car_id: 'toyota-corolla-cross',
        started_at: clock,
        finished_at: clock,
        status,
        distance: 100,
        coins: 0,
        bonus: 0,
        credit: null,
        reason: 'fuel',
      });
    const admin = await adminToken();
    const list = async (query: string) => (await call<{ users: AdminUser[]; total: number }>('GET', `/api/admin/users?${query}`, undefined, admin)).body;
    const all = await list('');
    expect(all.users.map((u) => [u.username, u.signupGame, u.jaddeh])).toEqual([
      ['unknown', null, { played: false, runs: 0, levels: 0, coins: 0 }],
      ['old_jaddeh', 'jaddeh', { played: false, runs: 0, levels: 0, coins: 0 }],
      ['from_jaddeh', 'jaddeh', { played: true, runs: 2, levels: 0, coins: 0 }],
      ['from_tarkib', 'tarkib', { played: false, runs: 0, levels: 0, coins: 0 }],
    ]);
    const jaddeh = await list('game=jaddeh');
    expect([jaddeh.total, jaddeh.users.map((u) => u.username)]).toEqual([2, ['old_jaddeh', 'from_jaddeh']]);
    const search = await list('game=jaddeh&search=from');
    expect([search.total, search.users.map((u) => u.username)]).toEqual([1, ['from_jaddeh']]);
    expect((await list('game=tarkib')).users.map((u) => u.username)).toEqual(['from_tarkib']);
  });
});

describe('account settings', () => {
  it('add, change and remove the mobile number', async () => {
    const kim = await signUp('kim');
    expect((await call<AccountSettings>('PUT', '/api/account/phone', { phone: '0935 111 2233' }, kim)).body).toMatchObject({ phone: '+989351112233', phoneVerified: false });
    expect((await call<AccountSettings>('PUT', '/api/account/phone', { phone: '+44 7700 900123' }, kim)).body.phone).toBe('+447700900123');
    expect((await call('PUT', '/api/account/phone', { phone: '0935' }, kim)).status).toBe(400);
    expect((await call<AccountSettings>('PUT', '/api/account/phone', { phone: '' }, kim)).body.phone).toBeNull();
    expect((await call('GET', '/api/account')).status).toBe(401);
  });

  it('change the password with the current one, which signs the account out everywhere else', async () => {
    const here = await signUp('kim');
    const phone = (await signIn('kim', 'first-pass-1')).body.token;
    const wrong = await call('PUT', '/api/account/password', { currentPassword: 'not-it-at-all', newPassword: 'second-pass-2' }, here, 'fa');
    expect(wrong).toEqual({ status: 403, body: { error: 'bad_credentials', message: 'رمز عبور فعلی‌ات اشتباه است.' } });
    const missing = await call('PUT', '/api/account/password', { newPassword: 'second-pass-2' }, here, 'fa');
    expect(missing.body.message).toBe('رمز عبور فعلی‌ات را وارد کن.');
    expect((await call('PUT', '/api/account/password', { currentPassword: 'first-pass-1', newPassword: 'short' }, here)).status).toBe(400);

    const changed = await call<AccountSettings>('PUT', '/api/account/password', { currentPassword: 'first-pass-1', newPassword: 'second-pass-2' }, here);
    expect(changed.status).toBe(200);
    expect((await call('GET', '/api/account', undefined, here)).status).toBe(200);
    expect((await call('GET', '/api/account', undefined, phone)).status).toBe(401);
    expect((await signIn('kim', 'first-pass-1')).status).toBe(401);
    expect((await signIn('kim', 'second-pass-2')).status).toBe(200);
  });
});

describe('a forgotten password', () => {
  it('goes to the admins, who set a new one; the player signs in with it and picks their own', async () => {
    const kim = await signUp('kim', { phone: '09121234567' });
    const asked = await call('POST', '/api/auth/forgot', { username: 'KIM', phone: '0912 123 4567' });
    expect(asked).toEqual({ status: 201, body: { ok: true } });
    // Asking again keeps one request, with the newest number.
    clock = new Date(clock.getTime() + 60_000);
    await call('POST', '/api/auth/forgot', { username: 'kim', phone: '09351112233' });
    expect(mem.passwordRequests).toHaveLength(1);

    const admin = await adminToken();
    expect((await call('GET', '/api/admin/password-requests', undefined, kim)).status).toBe(401);
    const open = await call<PasswordRequestsResponse>('GET', '/api/admin/password-requests', undefined, admin);
    expect(open.body.requests).toEqual([
      { id: 1, userId: 1, username: 'kim', phone: '+989351112233', accountPhone: '+989121234567', banned: false, createdAt: clock.toISOString() },
    ]);

    expect((await call('PUT', '/api/admin/users/1/password', { password: 'short' }, admin)).status).toBe(400);
    const reset = await call<{ user: AdminUser }>('PUT', '/api/admin/users/1/password', { password: 'Temp-4821' }, admin);
    expect(reset.status).toBe(200);
    expect(reset.body.user).toMatchObject({ username: 'kim', phone: '+989121234567', phoneVerified: false, hasPassword: true, passwordReset: true });
    expect((await call<PasswordRequestsResponse>('GET', '/api/admin/password-requests', undefined, admin)).body.requests).toEqual([]);
    expect(mem.passwordRequests[0]).toMatchObject({ outcome: 'reset', closed_by: 1 });
    // Signed out everywhere: from now on it's the new password.
    expect((await call('GET', '/api/account', undefined, kim)).status).toBe(401);
    expect((await signIn('kim', 'first-pass-1')).status).toBe(401);

    const back = await signIn('kim', 'Temp-4821');
    expect(back.status).toBe(200);
    expect(back.body.passwordReset).toBe(true);
    expect(await settingsOf(back.body.token)).toMatchObject({ passwordReset: true });
    await call('PUT', '/api/account/password', { currentPassword: 'Temp-4821', newPassword: 'my-own-pass-3' }, back.body.token);
    expect(await settingsOf(back.body.token)).toMatchObject({ passwordReset: false });
    const again = await signIn('kim', 'my-own-pass-3');
    expect(again.status).toBe(200);
    expect(again.body).not.toHaveProperty('passwordReset');
  });

  it("says when there's no such account, refuses suspended ones, and lets admins close a request", async () => {
    const none = await call('POST', '/api/auth/forgot', { username: 'ghost', phone: '09121234567' }, undefined, 'fa');
    expect(none).toEqual({ status: 404, body: { error: 'no_account', message: 'حسابی با این نام کاربری نیست.' } });
    await signUp('kim');
    expect((await call('POST', '/api/auth/forgot', { username: 'kim' })).status).toBe(400);
    expect((await call('POST', '/api/auth/forgot', { username: 'kim', phone: '' })).status).toBe(400);
    await signUp('rude');
    mem.users[1].banned = 1;
    expect((await call('POST', '/api/auth/forgot', { username: 'rude', phone: '09121234567' })).body.error).toBe('banned');

    await call('POST', '/api/auth/forgot', { username: 'kim', phone: '09121234567' });
    const admin = await adminToken();
    expect((await call('POST', '/api/admin/password-requests/1/dismiss', undefined, admin)).status).toBe(200);
    expect((await call('POST', '/api/admin/password-requests/1/dismiss', undefined, admin)).status).toBe(404);
    expect((await call<PasswordRequestsResponse>('GET', '/api/admin/password-requests', undefined, admin)).body.requests).toEqual([]);
    expect(mem.passwordRequests[0].outcome).toBe('dismissed');
  });
});

describe('coins from the admins', () => {
  const give = (admin: string, userId: number, body: unknown) => call<{ user: AdminUser } & Body>('POST', `/api/admin/users/${userId}/coins`, body, admin);

  it('go into a Jaddeh save at once, within what the bank holds', async () => {
    expect(MAX_JADDEH_COINS).toBe(MAX_BANK);
    const kim = await signUp('kim');
    const admin = await adminToken();
    expect((await give(kim, 1, { game: 'jaddeh', coins: 500 })).status).toBe(401);
    expect((await give(admin, 99, { game: 'jaddeh', coins: 500 })).status).toBe(404);
    for (const bad of [{ game: 'chess', coins: 5 }, { game: 'jaddeh', coins: 0 }, { game: 'jaddeh', coins: 2.5 }, { game: 'jaddeh', coins: MAX_BANK + 1 }, { game: 'jaddeh' }]) {
      expect((await give(admin, 1, bad)).status).toBe(400);
    }

    const before = await call<{ users: AdminUser[] }>('GET', '/api/admin/users?search=kim', undefined, admin);
    expect(before.body.users[0]).toMatchObject({ jaddeh: { played: false, coins: 0 }, tarkibCoins: { coins: 0, syncedAt: null } });
    const gift = await give(admin, 1, { game: 'jaddeh', coins: 500, note: 'Sorry about the crash' });
    expect(gift.status).toBe(200);
    expect(gift.body.user).toMatchObject({ jaddeh: { played: true, coins: 500 }, tarkibCoins: { coins: 0 } });
    expect(mem.coinGrants).toEqual([
      { id: 1, user_id: 1, game: 'jaddeh', coins: 500, admin_id: 1, note: 'Sorry about the crash', created_at: clock, delivered_at: clock, seen_at: null },
    ]);
    expect(mem.wallet).toEqual([{ user_id: 1, delta: 500, kind: 'admin_grant', ref: 'grant:1', created_at: clock }]);
    // The player's devices take it in at their next sync.
    const saved = await call<RaceSaveResponse>('GET', '/api/race/save', undefined, kim);
    expect(saved.body).toMatchObject({ revision: 1, progress: { bank: 500 } });

    expect((await give(admin, 1, { game: 'jaddeh', coins: MAX_BANK - 400 })).body).toMatchObject({
      error: 'invalid',
      message: 'They have 500 coins in Jaddeh, which holds at most 100,000,000: give at most 99,999,500.',
    });
    expect((await give(admin, 1, { game: 'jaddeh', coins: MAX_BANK - 500 })).body.user.jaddeh.coins).toBe(MAX_BANK);
    expect((await give(admin, 1, { game: 'jaddeh', coins: 1 })).body.message).toBe('They already have the most coins Jaddeh holds (100,000,000).');
    expect(mem.coinGrants).toHaveLength(2);
  });

  it('go into a Tarkib account at once, where the coins its game sends count once each', async () => {
    const kim = await signUp('kim');
    const lee = await signUp('lee');
    const admin = await adminToken();
    expect((await give(admin, 1, { game: 'tarkib', coins: 300 })).body.user.tarkibCoins).toEqual({ coins: 300, syncedAt: null });
    expect(mem.coinGrants[0]).toMatchObject({ game: 'tarkib', coins: 300, delivered_at: clock, seen_at: null });

    const sync = (token: string | undefined, body: unknown) => call<CoinsResponse & Body>('POST', '/api/coins', body, token);
    expect((await sync(undefined, { ops: [], seen: [] })).status).toBe(401);
    for (const bad of [{ ops: [] }, { ops: 'x', seen: [] }, { ops: [{ kind: 'spend', delta: -1 }], seen: [] }, { ops: [], seen: [0] }]) {
      expect((await sync(kim, bad)).status).toBe(400);
    }

    // The game's first sync moves in the coins the phone had, and gets the gift to show.
    const moved = { id: 'import-aaaa-1111', kind: 'import', delta: 40 };
    expect((await sync(kim, { ops: [moved], seen: [] })).body).toEqual({ coins: 340, revision: 2, done: [moved.id], gifts: [{ id: 1, coins: 300 }] });
    // Sent again (an answer that got lost), it counts once; the gift, shown now, isn't sent again.
    expect((await sync(kim, { ops: [moved], seen: [1] })).body).toEqual({ coins: 340, revision: 2, done: [moved.id], gifts: [] });
    expect(mem.coinGrants[0].seen_at).toEqual(clock);

    // Spending stops at nothing left; a change the server can't take is done, and changes nothing.
    const spend = { id: 'spend-bbbb-2222', kind: 'spend', delta: -500, ref: 'pack' };
    const odd = { id: 'odd-cccc-3333', kind: 'steal', delta: 1000 };
    const short = { id: 'short', kind: 'import', delta: 1000 };
    expect((await sync(kim, { ops: [spend, odd, short], seen: [] })).body).toMatchObject({ coins: 0, revision: 3, done: [spend.id, odd.id, short.id] });
    expect(mem.tarkibCoinLog.map((l) => [l.kind, l.delta, l.op, l.ref])).toEqual([
      ['admin_grant', 300, null, 'grant:1'],
      ['import', 40, moved.id, null],
      ['spend', -340, spend.id, 'pack'],
    ]);

    // Wins whose result didn't reach the server count, up to 50 a day (and no more than a win earns).
    for (let i = 0; i < 49; i++) mem.tarkibCoinLog.push({ id: 100 + i, user_id: 1, op: `win-old-${1000 + i}`, delta: 10, kind: 'win', ref: 'level:1', created_at: clock });
    const wins = [1, 2].map((i) => ({ id: `win-dddd-000${i}`, kind: 'win', delta: 55, ref: `level:${i}` }));
    expect((await sync(kim, { ops: wins, seen: [] })).body).toMatchObject({ coins: 55, revision: 4 });
    expect((await sync(kim, { ops: [{ id: 'win-eeee-0003', kind: 'win', delta: 56 }], seen: [] })).body).toMatchObject({ coins: 55, revision: 4 });

    const users = (await call<{ users: AdminUser[] }>('GET', '/api/admin/users', undefined, admin)).body.users;
    expect(users.find((u) => u.id === 1)?.tarkibCoins).toEqual({ coins: 55, syncedAt: clock.toISOString() });
    expect(users.find((u) => u.id === 2)?.tarkibCoins).toEqual({ coins: 0, syncedAt: null });
    expect((await sync(lee, { ops: [], seen: [] })).body).toEqual({ coins: 0, revision: 0, done: [], gifts: [] });

    // An account holds at most 100,000,000.
    expect((await give(admin, 2, { game: 'tarkib', coins: MAX_TARKIB_COINS })).status).toBe(200);
    expect((await give(admin, 2, { game: 'tarkib', coins: 1 })).body.message).toBe('They already have the most coins Tarkib holds (100,000,000).');
  });
});

describe('numbers and texted codes (SMS_SIGN_IN)', () => {
  async function askCode(to: string): Promise<{ code: string; challenge: string }> {
    const asked = await call<CodeSent>('POST', '/api/auth/code', { channel: 'sms' as CodeChannel, to });
    expect(asked.status).toBe(200);
    return { code: sent.pop()!.code, challenge: asked.body.challenge };
  }
  const verify = (to: string, c: { code: string; challenge: string }, username?: string) =>
    call<AuthResponse & Body>('POST', '/api/auth/verify', { channel: 'sms', to, ...c, ...(username ? { username } : {}) });

  it("never signs in to an account whose number was only typed in, and lets a code's account set a password", async () => {
    await signUp('typed_it', { phone: '09121234567' });
    // The code proves the number, but not that typed_it belongs to its owner: it makes a new account instead.
    const first = await askCode('09121234567');
    expect((await verify('09121234567', first)).body.error).toBe('username_required');
    const made = await verify('09121234567', first, 'real_owner');
    expect(made.status).toBe(201);
    expect(mem.users.find((u) => u.username === 'real_owner')?.phone_verified_at).toEqual(clock);
    clock = new Date(clock.getTime() + 120_000);
    expect((await verify('09121234567', await askCode('09121234567'))).body.user?.username).toBe('real_owner');

    expect(await settingsOf(made.body.token)).toEqual({ phone: '+989121234567', phoneVerified: true, hasPassword: false, passwordReset: false });
    const set = await call<AccountSettings>('PUT', '/api/account/password', { newPassword: 'now-i-have-one' }, made.body.token);
    expect(set.body.hasPassword).toBe(true);
    expect((await signIn('real_owner', 'now-i-have-one')).status).toBe(200);
  });
});
