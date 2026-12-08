/** Admin-only mode (ADMIN_ONLY): the games, their files and their API need the admin panel's sign-in cookie. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '@game/content/defaults';
import { createApp } from '../src/app';
import { ConfigError, loadConfig } from '../src/config';
import { ContentCache } from '../src/content';
import { readCookie } from '../src/gate';
import { silentLogger } from '../src/log';
import { ensureAdmin } from '../src/seed';
import { rowsFrom } from './helpers';
import { memoryDb } from './memorydb';

const root = mkdtempSync(path.join(os.tmpdir(), 'games-gate-'));
const dirs = { GAME_DIR: path.join(root, 'game'), RACE_DIR: path.join(root, 'race'), ADMIN_DIR: path.join(root, 'admin') };
for (const [name, dir] of Object.entries(dirs)) {
  mkdirSync(path.join(dir, 'assets'), { recursive: true });
  mkdirSync(path.join(dir, 'icons'), { recursive: true });
  writeFileSync(path.join(dir, 'index.html'), `<!doctype html><title>${name}</title>`);
  writeFileSync(path.join(dir, 'assets', 'app-abc123.js'), 'console.log(1)');
  writeFileSync(path.join(dir, 'manifest.webmanifest'), `{"name":"${name}"}`);
  writeFileSync(path.join(dir, 'sw.js'), '// worker');
  writeFileSync(path.join(dir, 'icons', 'icon-192.png'), 'png');
}
afterAll(() => rmSync(root, { recursive: true, force: true }));

const ADMIN = { username: 'admin@example.test', password: 'test-admin-password' };
const page = { accept: 'text/html,application/xhtml+xml' };

async function start(env: Record<string, string>) {
  const config = loadConfig({ ...dirs, UPLOAD_DIR: path.join(root, 'uploads'), ...env });
  const { db } = memoryDb();
  await ensureAdmin(db, ADMIN.username, ADMIN.password, new Date(), silentLogger);
  const app = createApp({ db, config, content: new ContentCache(async () => rowsFrom(DEFAULT_CONTENT)), log: silentLogger, now: () => new Date() });
  const server = app.listen(0);
  await new Promise<void>((r) => server.once('listening', () => r()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    get: (p: string, headers: Record<string, string> = {}) => fetch(base + p, { headers, redirect: 'manual' }),
    post: (p: string, body: unknown, headers: Record<string, string> = {}) =>
      fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }),
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

const gamesCookie = (res: Response): string => res.headers.getSetCookie().find((c) => c.startsWith('games_admin=')) ?? '';

describe('admin-only mode', () => {
  let s: Awaited<ReturnType<typeof start>>;
  beforeAll(async () => {
    s = await start({ ADMIN_ONLY: '1' });
  });
  afterAll(() => s.close());

  it('sends visitors to the admin sign-in, to come back afterwards', async () => {
    for (const [p, next] of [
      ['/tarkib/', '%2Ftarkib%2F'],
      ['/jaddeh/', '%2Fjaddeh%2F'],
      ['/jaddeh/?x=1', '%2Fjaddeh%2F%3Fx%3D1'],
    ]) {
      const res = await s.get(p, page);
      expect(res.status, p).toBe(302);
      expect(res.headers.get('location')).toBe(`/admin/?next=${next}`);
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('leads old addresses to the new ones first', async () => {
    for (const [p, status, to] of [
      ['/race/?x=1', 301, '/jaddeh/?x=1'],
      ['/aadmin', 301, '/admin/'],
      ['/', 302, '/tarkib/'],
    ] as const) {
      const res = await s.get(p, page);
      expect(res.status, p).toBe(status);
      expect(res.headers.get('location'), p).toBe(to);
    }
  });

  it("refuses the games' files and API without the cookie", async () => {
    expect((await s.get('/tarkib/assets/app-abc123.js')).status).toBe(401);
    expect((await s.get('/jaddeh/assets/app-abc123.js')).status).toBe(401);
    const api = await s.get('/api/race/leaderboard/alps');
    expect(api.status).toBe(401);
    expect(((await api.json()) as { error: string }).error).toBe('admin_only');
    expect((await s.post('/api/login', { username: 'someone', password: 'whatever1' })).status).toBe(401);
  });

  it('keeps the admin panel, its API and the health check open', async () => {
    expect((await s.get('/admin/', page)).status).toBe(200);
    expect((await s.get('/api/health')).status).toBe(200);
    expect((await s.get('/api/admin/me')).status).toBe(401); // the panel's own sign-in
  });

  it("lets phones fetch what installing a game needs (Chrome sends no cookies for it), and nothing else", async () => {
    for (const p of ['/tarkib/manifest.webmanifest', '/tarkib/sw.js', '/tarkib/icons/icon-192.png', '/jaddeh/manifest.webmanifest', '/jaddeh/sw.js', '/jaddeh/icons/icon-192.png']) {
      expect((await s.get(p)).status, p).toBe(200);
    }
    for (const p of ['/jaddeh/index.html', '/tarkib/icons/../index.html', '/jaddeh/icons/sub/x.png', '/jaddeh/assets/app-abc123.js', '/manifest.webmanifest', '/sw.js']) {
      expect((await s.get(p)).status, p).toBe(401);
    }
  });

  it('ignores a cookie that is not a session', async () => {
    const res = await s.get('/tarkib/', { ...page, cookie: 'games_admin=made-up' });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/?next=%2Ftarkib%2F');
  });

  it('opens everything to a signed-in admin, until they sign out', async () => {
    const res = await s.post('/api/admin/login', ADMIN);
    expect(res.status).toBe(200);
    const { token } = (await res.json()) as { token: string };
    const set = gamesCookie(res);
    expect(set).toMatch(/HttpOnly/i);
    expect(set).toMatch(/SameSite=Lax/i);
    expect(set).toMatch(/Path=\//);
    expect(set).not.toMatch(/Secure/i); // plain HTTP here; HTTPS gets Secure
    const cookie = set.split(';')[0];

    expect(await (await s.get('/tarkib/', { ...page, cookie })).text()).toContain('GAME_DIR');
    expect(await (await s.get('/jaddeh/', { ...page, cookie })).text()).toContain('RACE_DIR');
    expect((await s.get('/jaddeh/assets/app-abc123.js', { cookie })).status).toBe(200);
    expect((await s.get('/api/race/leaderboard/alps', { cookie })).status).toBe(200);
    // While the games are being tested, the admin's wallet gets topped up (routes/race.ts).
    expect(await (await s.get('/api/race/perks', { cookie })).json()).toEqual({ testCoins: 10_000_000 });
    // Opening the panel (its sign-in check) renews the cookie.
    expect(gamesCookie(await s.get('/api/admin/me', { authorization: `Bearer ${token}` }))).toMatch(/^games_admin=[^;]+/);

    const out = await s.post('/api/admin/logout', {}, { authorization: `Bearer ${token}` });
    expect(gamesCookie(out)).toMatch(/^games_admin=;/);
    expect((await s.get('/tarkib/', { ...page, cookie })).status).toBe(302); // the session is gone
  });
});

describe('without admin-only mode', () => {
  it('serves the games to everyone and sets no cookie', async () => {
    const s = await start({});
    try {
      expect((await s.get('/tarkib/', page)).status).toBe(200);
      const res = await s.post('/api/admin/login', ADMIN);
      expect(res.status).toBe(200);
      expect(res.headers.getSetCookie()).toEqual([]);
      // No admin cookie, no testing coins (and a made-up one doesn't count).
      expect(await (await s.get('/api/race/perks')).json()).toEqual({ testCoins: 0 });
      expect(await (await s.get('/api/race/perks', { cookie: 'games_admin=made-up' })).json()).toEqual({ testCoins: 0 });
    } finally {
      await s.close();
    }
  });
});

describe('settings and cookies', () => {
  it('reads ADMIN_ONLY', () => {
    expect(loadConfig({}).adminOnly).toBe(false);
    expect(loadConfig({ ADMIN_ONLY: 'true' }).adminOnly).toBe(true);
    expect(loadConfig({ ADMIN_ONLY: ' 1 ' }).adminOnly).toBe(true);
    expect(loadConfig({ ADMIN_ONLY: 'off' }).adminOnly).toBe(false);
    expect(() => loadConfig({ ADMIN_ONLY: 'maybe' })).toThrow(ConfigError);
  });

  it('finds one cookie in the header', () => {
    expect(readCookie('a=1; games_admin=abc%20d; b=2', 'games_admin')).toBe('abc d');
    expect(readCookie('games_admin_old=x', 'games_admin')).toBeNull();
    expect(readCookie('games_admin=%E0%A4%A', 'games_admin')).toBeNull();
    expect(readCookie(undefined, 'games_admin')).toBeNull();
  });
});
