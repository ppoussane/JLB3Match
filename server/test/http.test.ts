/** The Express app end to end, with a scripted database standing in for MySQL. */
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { winCoins } from '@game/content/coins';
import { DEFAULT_CONTENT } from '@game/content/defaults';
import type { AuthResponse, Content, RunFinishResponse, RunStartResponse } from '@game/content/types';
import { createApp } from '../src/app';
import { loadConfig } from '../src/config';
import { ContentCache } from '../src/content';
import { silentLogger } from '../src/log';
import { definitionOf } from '../src/model';
import { limits } from '../src/routes/public';
import { verifyRun } from '../src/runs';
import { hashPassword, hashToken, newToken } from '../src/security';
import { FakeDb } from './fakedb';
import { easyLevel, playLevel, rowsFrom } from './helpers';

const NOW = new Date('2026-11-28T12:00:00.000Z');
const uploadDir = mkdtempSync(path.join(os.tmpdir(), 'matchday-test-'));
const config = loadConfig({ UPLOAD_DIR: uploadDir, GAME_DIR: '/nonexistent', RACE_DIR: '/nonexistent', ADMIN_DIR: '/nonexistent', CORS_ORIGINS: 'capacitor://localhost' });

let db: FakeDb;
let base = '';
let close: () => Promise<void>;

beforeAll(async () => {
  const content = new ContentCache(async () => rowsFrom(DEFAULT_CONTENT));
  // The app reads `db` on every request, so each test can script its own.
  const proxy = new Proxy({} as FakeDb, {
    get: (_t, key) => {
      const v = (db as unknown as Record<string | symbol, unknown>)[key];
      return typeof v === 'function' ? v.bind(db) : v;
    },
  });
  const app = createApp({ db: proxy, config, content, log: silentLogger, now: () => NOW });
  const server = app.listen(0);
  await new Promise<void>((r) => server.once('listening', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => new Promise((r) => server.close(() => r()));
});

afterAll(async () => {
  await close();
  rmSync(uploadDir, { recursive: true, force: true });
});

beforeEach(() => {
  db = new FakeDb();
  for (const l of Object.values(limits)) l.sweep();
});

const call = (method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> =>
  fetch(base + url, {
    method,
    headers: { ...(body !== undefined && typeof body !== 'string' && !(body instanceof Uint8Array) ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body === undefined ? undefined : typeof body === 'string' || body instanceof Uint8Array ? (body as RequestInit['body']) : JSON.stringify(body),
  });

/** A response body as JSON. */
type ErrorBody = { error: string; message: string; ok?: boolean; [key: string]: unknown };
const read = async <T = ErrorBody>(res: Response): Promise<T> => (await res.json()) as T;

const token = newToken();
const auth = { authorization: `Bearer ${token}` };
const signedIn = (d: FakeDb, user: Partial<{ id: number; team_id: number; banned: number }> = {}): FakeDb =>
  d.on(/FROM sessions s JOIN users u/, (params) =>
    params[0] === hashToken(token) ? [{ id: 7, username: 'kim', team_id: 1, banned: 0, created_at: new Date('2026-01-01T00:00:00Z'), last_seen_at: NOW, ...user }] : [],
  );
const signedInAdmin = (d: FakeDb): FakeDb => d.on(/FROM sessions s JOIN admins a/, (params) => (params[0] === hashToken(token) ? [{ id: 1, username: 'boss' }] : []));

describe('plumbing', () => {
  it('reports health from the database', async () => {
    db.on(/^SELECT 1 AS ok$/, [{ ok: 1 }]);
    expect(await read(await call('GET', '/api/health'))).toEqual({ ok: true });
    db = new FakeDb().on(/^SELECT 1/, () => Promise.reject(new Error('down')));
    const res = await call('GET', '/api/health');
    expect(res.status).toBe(503);
    expect((await read(res)).ok).toBe(false);
  });

  it('answers unknown endpoints and bad JSON with JSON errors', async () => {
    const res = await call('GET', '/api/nope');
    expect(res.status).toBe(404);
    expect(await read(res)).toMatchObject({ error: 'not_found' });
    const bad = await call('POST', '/api/auth/login', '{not json', { 'content-type': 'application/json' });
    expect(bad.status).toBe(400);
    expect(await read(bad)).toEqual({ error: 'invalid_json', message: 'The request body is not valid JSON.' });
    const missing = await call('GET', '/somewhere');
    expect(missing.status).toBe(404);
  });

  it('allows the configured origins only', async () => {
    const ok = await call('OPTIONS', '/api/content', undefined, { origin: 'capacitor://localhost', 'access-control-request-method': 'GET' });
    expect(ok.status).toBe(204);
    expect(ok.headers.get('access-control-allow-origin')).toBe('capacitor://localhost');
    expect(ok.headers.get('access-control-allow-headers')).toMatch(/Authorization/);
    const other = await call('GET', '/api/health', undefined, { origin: 'https://evil.example' });
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('serves content with an ETag and 304s', async () => {
    const res = await call('GET', '/api/content');
    expect(res.status).toBe(200);
    const content = (await res.json()) as Content;
    expect(content.teams).toHaveLength(8);
    expect(content.seasons.map((s) => s.levels.length)).toEqual(DEFAULT_CONTENT.seasons.map((s) => s.levels.length));
    const etag = res.headers.get('etag')!;
    expect(etag).toBeTruthy();
    // fetch() adds Cache-Control: no-cache to conditional requests unless one is set, as a browser revalidation would.
    expect((await call('GET', '/api/content', undefined, { 'if-none-match': etag, 'cache-control': 'max-age=0' })).status).toBe(304);
  });
});

describe('accounts', () => {
  it('signs in to an account made with a password, and keeps only a hash of the session token', async () => {
    db.on(/FROM users WHERE username = \?/, [{ id: 42, username: 'Kim_9', password_hash: await hashPassword('secret1'), team_id: 3, banned: 0, created_at: NOW }])
      .on(/^INSERT INTO sessions/, { insertId: 0, affectedRows: 1 })
      .on(/^UPDATE users SET last_seen_at/, { insertId: 0, affectedRows: 1 });
    const res = await call('POST', '/api/auth/login', { username: 'kim_9', password: 'secret1' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as AuthResponse;
    expect(body.user).toEqual({ id: 42, username: 'Kim_9', teamId: 3, createdAt: NOW.toISOString() });
    expect(body.token).toMatch(/^[\w-]{43}$/);
    const session = db.sqlMatching(/^INSERT INTO sessions/)[0];
    expect(session.params[0]).toBe(hashToken(body.token));
    expect(session.params.slice(1, 3)).toEqual(['user', 42]);
    expect((session.params[4] as Date).getTime() - NOW.getTime()).toBe(90 * 864e5);
  });

  it('signs in with an email address, in any case, and not to accounts that have no password', async () => {
    const hash = await hashPassword('secret12');
    db.on(/FROM users WHERE email = \?/, (params) =>
      params[0] === 'kim@example.com' ? [{ id: 42, username: 'Kim_9', password_hash: hash, team_id: 3, banned: 0, created_at: NOW }] : [],
    )
      .on(/^INSERT INTO sessions/, { insertId: 0, affectedRows: 1 })
      .on(/^UPDATE users SET last_seen_at/, { insertId: 0, affectedRows: 1 });
    const res = await call('POST', '/api/auth/login', { login: ' Kim@Example.com ', password: 'secret12' });
    expect(res.status).toBe(200);
    expect((await read<AuthResponse>(res)).user.id).toBe(42);
    expect((await call('POST', '/api/auth/login', { login: 'kim@example.com', password: 'secret13' })).status).toBe(401);

    // An account made with a texted code or Google has no password to sign in with.
    db = new FakeDb().on(/FROM users WHERE email = \?/, [{ id: 43, username: 'Code_9', password_hash: '', team_id: null, banned: 0, created_at: NOW }]);
    const none = await call('POST', '/api/auth/login', { login: 'code@example.com', password: '' }, { 'accept-language': 'fa' });
    expect(none.status).toBe(400);
    const empty = await call('POST', '/api/auth/login', { login: 'code@example.com', password: 'anything' }, { 'accept-language': 'fa' });
    expect(empty.status).toBe(401);
    expect((await read(empty)).message).toBe('نام کاربری یا رمز عبور اشتباه است.');
  });

  it('makes an account with a username and a password, and a mobile number if given, keeping only a hash of the password', async () => {
    db.on(/FROM users WHERE username = \?/, [])
      .on(/^INSERT INTO users/, { insertId: 51, affectedRows: 1 })
      .on(/^INSERT INTO sessions/, { insertId: 0, affectedRows: 1 });
    const res = await call('POST', '/api/auth/register', { username: 'Kim_9', password: 'secret12', phone: '0912 123 4567' });
    expect(res.status).toBe(201);
    const body = await read<AuthResponse>(res);
    expect(body.user).toEqual({ id: 51, username: 'Kim_9', teamId: null, createdAt: NOW.toISOString() });
    const insert = db.sqlMatching(/^INSERT INTO users/)[0];
    expect(insert.sql).toContain('(username, password_hash, phone, team_id, signup_game, created_at, last_seen_at)');
    const [username, hash, phone] = insert.params as string[];
    expect([username, phone]).toEqual(['Kim_9', '+989121234567']);
    expect(hash).toMatch(/^scrypt\$/);
    expect(hash).not.toContain('secret12');

    // The number is optional.
    expect((await call('POST', '/api/auth/register', { username: 'Kim_8', password: 'secret12', phone: '' })).status).toBe(201);
    expect(db.sqlMatching(/^INSERT INTO users/)[1].params[2]).toBeNull();
  });

  it("says when the username is taken, and checks the form, in the game's language", async () => {
    db.on(/FROM users WHERE username = \?/, [{ id: 1, username: 'kim_9', password_hash: '', team_id: null, banned: 0, created_at: NOW }]);
    const name = await call('POST', '/api/auth/register', { username: 'Kim_9', password: 'secret12' }, { 'accept-language': 'fa' });
    expect(name.status).toBe(409);
    expect(await read(name)).toEqual({ error: 'username_taken', message: 'این نام کاربری قبلاً گرفته شده. یکی دیگر امتحان کن.' });

    // Taken a moment ago, between the check and the insert.
    db = new FakeDb()
      .on(/FROM users WHERE username = \?/, [])
      .on(/^INSERT INTO users/, () => Promise.reject(Object.assign(new Error("Duplicate entry 'Kim_9' for key 'users.uq_users_username'"), { code: 'ER_DUP_ENTRY', errno: 1062 })));
    expect((await read(await call('POST', '/api/auth/register', { username: 'Kim_9', password: 'secret12' }))).error).toBe('username_taken');

    db = new FakeDb();
    const bad = async (body: unknown) => read(await call('POST', '/api/auth/register', body, { 'accept-language': 'fa' }));
    expect((await bad({ username: 'K', password: 'secret12' })).message).toBe('نام کاربری باید ۳ تا ۲۰ حرف انگلیسی، عدد یا _ باشد.');
    expect((await bad({ username: 'Kim_9', password: 'short' })).message).toBe('رمز عبور باید دست‌کم ۸ حرف باشد.');
    expect((await bad({ username: 'Kim_9', password: 'secret12', phone: '0912' })).message).toBe('یک شماره موبایل درست وارد کن، مثل ۰۹۱۲ ۳۴۵ ۶۷۸۹.');
    expect(db.sqlMatching(/^INSERT INTO users/)).toHaveLength(0);
  });

  it('keeps codes by text message off unless SMS_SIGN_IN is on, and tells the games', async () => {
    expect(await read(await call('GET', '/api/auth/options'))).toEqual({ googleClientId: null, sms: false });
    const code = await call('POST', '/api/auth/code', { channel: 'sms', to: '09121234567' });
    expect(code.status).toBe(403);
    expect(await read(code)).toEqual({ error: 'sms_off', message: 'Signing in by text message is off for now. Use your username and password.' });
    const verify = await call('POST', '/api/auth/verify', { channel: 'sms', to: '09121234567', code: '123456', challenge: 'x'.repeat(24) }, { 'accept-language': 'fa' });
    expect(verify.status).toBe(403);
    expect((await read(verify)).message).toBe('ورود با پیامک فعلاً خاموش است. با نام کاربری و رمز عبورت وارد شو.');
    expect(db.calls).toHaveLength(0);
  });

  it('refuses wrong passwords and banned players', async () => {
    db.on(/FROM users WHERE username = \?/, []);
    const res = await call('POST', '/api/auth/login', { username: 'ghost', password: 'whatever' });
    expect(res.status).toBe(401);
    expect((await read(res)).error).toBe('bad_credentials');
    const me = await call('GET', '/api/me');
    expect(me.status).toBe(401);
    signedIn(db, { banned: 1 });
    const banned = await call('GET', '/api/me', undefined, auth);
    expect(banned.status).toBe(403);
    expect((await read(banned)).error).toBe('banned');
  });
});

describe('runs', () => {
  const level = { ...easyLevel(), id: 1 };
  const seed = 31337;
  const startedAt = new Date(NOW.getTime() - 120_000);

  const scriptRun = (d: FakeDb, run: Partial<{ user_id: number; status: string }> = {}): FakeDb =>
    d
      .on(/^SELECT id, user_id, level_id, season_id, team_id, seed, level_snapshot, times, started_at, status FROM runs WHERE id = \?/, [
        { id: 5, user_id: 7, level_id: 1, season_id: 1, team_id: 1, seed, level_snapshot: level, times: level.times, started_at: startedAt, status: 'started', ...run },
      ])
      .on(/^SELECT starts_at, ends_at FROM seasons/, [{ starts_at: null, ends_at: null }])
      .on(/^UPDATE runs SET status = 'rejected'/, { insertId: 0, affectedRows: 1 })
      .on(/^UPDATE runs SET status = \?/, { insertId: 0, affectedRows: 1 })
      .on(/^SELECT best_score, stars, best_seconds FROM level_bests/, [])
      .on(/^INSERT INTO level_bests/, { insertId: 0, affectedRows: 1 })
      .on(/^SELECT points FROM season_points/, [])
      .on(/^INSERT INTO season_points/, { insertId: 0, affectedRows: 1 })
      .on(/^SELECT COUNT\(\*\) AS higher/, [{ higher: 2 }])
      .on(/^INSERT INTO tarkib_wallets/, { insertId: 0, affectedRows: 0 })
      .on(/^SELECT coins, revision FROM tarkib_wallets WHERE user_id = \? FOR UPDATE$/, [{ coins: 100, revision: 3 }])
      .on(/^INSERT INTO tarkib_coin_log/, { insertId: 1, affectedRows: 1 })
      .on(/^UPDATE tarkib_wallets SET coins = \?, revision = \?, updated_at = \? WHERE user_id = \?$/, { insertId: 0, affectedRows: 1 });

  it('starts a run with a fresh seed and the level as it is now', async () => {
    signedIn(db)
      .on(/^SELECT l.id, l.season_id, l.status, l.definition, l.version, s.status AS season_status/, [
        { id: 1, season_id: 1, status: 'published', definition: definitionOf(DEFAULT_CONTENT.seasons[0].levels[0]), version: 1, season_status: 'published' },
      ])
      .on(/^INSERT INTO runs/, { insertId: 555, affectedRows: 1 });
    const res = await call('POST', '/api/runs', { levelId: 1 }, auth);
    expect(res.status).toBe(201);
    const body = (await res.json()) as RunStartResponse;
    expect(body.runId).toBe(555);
    expect(body.times).toEqual(DEFAULT_CONTENT.seasons[0].levels[0].times);
    const insert = db.sqlMatching(/^INSERT INTO runs/)[0].params;
    expect(insert.slice(0, 5)).toEqual([7, 1, 1, 1, body.seed]);
    expect(JSON.parse(insert[6] as string)).toEqual(DEFAULT_CONTENT.seasons[0].levels[0]);
  });

  it('refuses levels that are not published', async () => {
    signedIn(db).on(/^SELECT l.id, l.season_id/, [{ id: 1, season_id: 1, status: 'draft', definition: {}, version: 1, season_status: 'published' }]);
    expect((await call('POST', '/api/runs', { levelId: 1 }, auth)).status).toBe(404);
  });

  it('verifies a finished run and records the win', async () => {
    const { history } = playLevel(level, seed);
    const expected = verifyRun({ level, seed, history, claimedSeconds: 25, wallSeconds: 120 });
    expect(expected.ok && expected.won).toBe(true);
    if (!expected.ok) return;
    signedIn(db);
    scriptRun(db).on(/^SELECT SUM\(points\) AS total_points FROM season_points/, [{ total_points: expected.score.total }]);

    const res = await call('POST', '/api/runs/5/finish', { history, seconds: 25 }, auth);
    expect(res.status).toBe(200);
    expect((await res.json()) as RunFinishResponse).toEqual({
      won: true,
      total: expected.score.total,
      stars: expected.score.stars,
      newBest: true,
      bestScore: expected.score.total,
      season: { id: 1, points: expected.score.total, rank: 3 },
      // The level's first win: 25 more coins.
      coins: { earned: winCoins(expected.score.stars, true), coins: 100 + winCoins(expected.score.stars, true), revision: 4 },
    });
    expect(db.sqlMatching(/^INSERT INTO tarkib_coin_log/)[0].params).toEqual([7, winCoins(expected.score.stars, true), 'win', 'run:5', NOW]);
    const saved = db.sqlMatching(/^UPDATE runs SET status = \?/)[0].params;
    expect(saved.slice(0, 5)).toEqual(['won', NOW, expected.score.total, expected.score.stars, 25]);
    expect(db.sqlMatching(/^INSERT INTO season_points/)[0].params.slice(0, 5)).toEqual([1, 7, 1, 1, expected.score.total]);
  });

  it('rejects a tampered history with 422 replay_mismatch', async () => {
    const { history } = playLevel(level, seed);
    signedIn(db);
    scriptRun(db);
    const res = await call('POST', '/api/runs/5/finish', { history: [...history, history[0]], seconds: 25 }, auth);
    expect(res.status).toBe(422);
    expect((await read(res)).error).toBe('replay_mismatch');
    expect(db.sqlMatching(/^UPDATE runs SET status = 'rejected'/)).toHaveLength(1);
    expect(db.sqlMatching(/^INSERT INTO level_bests/)).toHaveLength(0);
  });

  it("only lets the owner finish a run, and only once", async () => {
    signedIn(db);
    scriptRun(db, { user_id: 8 });
    expect((await call('POST', '/api/runs/5/finish', { history: [], seconds: 1 }, auth)).status).toBe(404);
    db = new FakeDb();
    signedIn(db);
    scriptRun(db, { status: 'won' });
    const again = await call('POST', '/api/runs/5/finish', { history: [], seconds: 1 }, auth);
    expect(again.status).toBe(409);
    expect((await read(again)).error).toBe('run_finished');
  });
});

describe('admin', () => {
  it('needs an admin token', async () => {
    const res = await call('GET', '/api/admin/stadiums');
    expect(res.status).toBe(401);
    expect((await read(res)).error).toBe('unauthorized');
  });

  it('stores real images only', async () => {
    signedInAdmin(db);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const ok = await call('POST', '/api/admin/uploads', png, { ...auth, 'content-type': 'image/png' });
    expect(ok.status).toBe(201);
    const { url } = (await ok.json()) as { url: string };
    expect(url).toMatch(/^\/uploads\/[0-9a-f]{32}\.png$/);
    expect(existsSync(path.join(uploadDir, path.basename(url)))).toBe(true);
    const served = await call('GET', url, undefined, { origin: 'capacitor://localhost' });
    expect(served.status).toBe(200);
    expect(served.headers.get('cache-control')).toMatch(/max-age=31536000/);
    expect(served.headers.get('access-control-allow-origin')).toBe('capacitor://localhost');

    const fake = await call('POST', '/api/admin/uploads', new TextEncoder().encode('<svg/>'), { ...auth, 'content-type': 'image/png' });
    expect(fake.status).toBe(415);
    const gif = await call('POST', '/api/admin/uploads', new TextEncoder().encode('GIF89a'), { ...auth, 'content-type': 'image/gif' });
    expect(gif.status).toBe(415);
    const big = await call('POST', '/api/admin/uploads', new Uint8Array(5 * 1024 * 1024 + 10), { ...auth, 'content-type': 'image/png' });
    expect(big.status).toBe(413);
  });

  it('refuses to publish a level with errors, listing them', async () => {
    signedInAdmin(db).on(/^SELECT id, season_id, sort_order, status, name, definition, version, updated_at FROM levels WHERE id = \?/, [
      { id: 3, season_id: 1, sort_order: 0, status: 'draft', name: '', definition: { ...definitionOf(DEFAULT_CONTENT.seasons[0].levels[0]), name: '', goals: [] }, version: 1, updated_at: NOW },
    ]);
    const res = await call('POST', '/api/admin/levels/3/publish', {}, auth);
    expect(res.status).toBe(422);
    const body = (await res.json()) as { error: string; errors: string[] };
    expect(body.error).toBe('level_invalid');
    expect(body.errors.some((e) => /name/i.test(e))).toBe(true);
    expect(body.errors.some((e) => /goal/i.test(e))).toBe(true);
    expect(db.sqlMatching(/^UPDATE levels/)).toHaveLength(0);
  });

  it('refuses to delete a stadium that is in use', async () => {
    signedInAdmin(db)
      .on(/FROM stadiums WHERE id = \?/, [{ ...DEFAULT_CONTENT.stadiums[8] }])
      .on(/^SELECT id, name, stadium_id FROM teams/, [])
      .on(/^SELECT id, name, venue, stadium_ids FROM seasons/, [{ id: 2, name: 'Away Days', venue: 'list', stadium_ids: [9, 10] }]);
    const res = await call('DELETE', '/api/admin/stadiums/9', undefined, auth);
    expect(res.status).toBe(409);
    const body = await read(res);
    expect(body.error).toBe('stadium_in_use');
    expect(body.message).toMatch(/Away Days/);
    expect(db.sqlMatching(/^DELETE FROM stadiums/)).toHaveLength(0);
  });
});
