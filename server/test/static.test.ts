/** Static hosting: Tarkib at /tarkib/, Jaddeh at /jaddeh/, the admin panel at /admin/, single-page fallbacks, cache headers and moved addresses. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '@game/content/defaults';
import { createApp } from '../src/app';
import { loadConfig } from '../src/config';
import { ContentCache } from '../src/content';
import { silentLogger } from '../src/log';
import { FakeDb } from './fakedb';
import { rowsFrom } from './helpers';

const root = mkdtempSync(path.join(os.tmpdir(), 'matchday-static-'));
const game = path.join(root, 'game');
const admin = path.join(root, 'admin');
const race = path.join(root, 'race');
for (const [dir, name] of [
  [game, 'GAME'],
  [admin, 'ADMIN'],
  [race, 'RACE'],
] as const) {
  mkdirSync(path.join(dir, 'assets'), { recursive: true });
  writeFileSync(path.join(dir, 'index.html'), `<!doctype html><title>${name}</title>`);
  writeFileSync(path.join(dir, 'assets', 'app-abc123.js'), `console.log(${JSON.stringify(name)})`);
}
writeFileSync(path.join(game, 'favicon.png'), 'png');

let base = '';
let close: () => Promise<void>;

beforeAll(async () => {
  const config = loadConfig({ GAME_DIR: game, RACE_DIR: race, ADMIN_DIR: admin, UPLOAD_DIR: path.join(root, 'uploads') });
  const app = createApp({ db: new FakeDb(), config, content: new ContentCache(async () => rowsFrom(DEFAULT_CONTENT)), log: silentLogger, now: () => new Date() });
  const server = app.listen(0);
  await new Promise<void>((r) => server.once('listening', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => new Promise((r) => server.close(() => r()));
});

afterAll(async () => {
  await close();
  rmSync(root, { recursive: true, force: true });
});

const get = (p: string) => fetch(base + p, { redirect: 'manual' });

describe('static hosting', () => {
  it('serves Tarkib at /tarkib/ and its hashed assets with long caching', async () => {
    const redirect = await get('/tarkib');
    expect(redirect.status).toBe(301);
    expect(redirect.headers.get('location')).toBe('/tarkib/');
    const page = await get('/tarkib/');
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('GAME');
    expect(page.headers.get('cache-control')).toBe('no-cache');
    const asset = await get('/tarkib/assets/app-abc123.js');
    expect(asset.status).toBe(200);
    expect(asset.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect((await get('/tarkib/favicon.png')).headers.get('cache-control')).toBe('no-cache');
  });

  it('falls back to the game page for app routes, but not for missing files', async () => {
    const route = await get('/tarkib/play/level/3');
    expect(route.status).toBe(200);
    expect(await route.text()).toContain('GAME');
    expect((await get('/tarkib/assets/missing.js')).status).toBe(404);
    // Outside the games' folders no page answers (the site's home page comes from the web server in front).
    expect((await get('/play/level/3')).status).toBe(404);
    expect((await get('/assets/app-abc123.js')).status).toBe(404);
  });

  it('serves the admin panel at /admin/ with its own fallback', async () => {
    const redirect = await get('/admin');
    expect(redirect.status).toBe(301);
    expect(redirect.headers.get('location')).toBe('/admin/');
    const page = await get('/admin/');
    expect(await page.text()).toContain('ADMIN');
    expect(page.headers.get('x-frame-options')).toBe('DENY');
    const deep = await get('/admin/levels/12');
    expect(deep.status).toBe(200);
    expect(await deep.text()).toContain('ADMIN');
    expect(await (await get('/admin/assets/app-abc123.js')).text()).toContain('ADMIN');
    expect((await get('/admin/assets/nope.js')).status).toBe(404);
  });

  it('serves Jaddeh at /jaddeh/ with its own fallback', async () => {
    const redirect = await get('/jaddeh');
    expect(redirect.status).toBe(301);
    expect(redirect.headers.get('location')).toBe('/jaddeh/');
    const page = await get('/jaddeh/');
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('RACE');
    expect(page.headers.get('cache-control')).toBe('no-cache');
    const asset = await get('/jaddeh/assets/app-abc123.js');
    expect(await asset.text()).toContain('RACE');
    expect(asset.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(await (await get('/jaddeh/garage')).text()).toContain('RACE');
    expect((await get('/jaddeh/assets/nope.js')).status).toBe(404);
    // Only /jaddeh itself, not a path that happens to start the same way.
    expect((await get('/jaddehs')).status).toBe(404);
  });

  it('sends old and spare addresses to the new ones', async () => {
    for (const [from, to] of [
      ['/race', '/jaddeh/'],
      ['/race/', '/jaddeh/'],
      ['/race/garage?x=1', '/jaddeh/garage?x=1'],
      ['/aadmin', '/admin/'],
      ['/aadmin/', '/admin/'],
    ]) {
      const res = await get(from);
      expect(res.status, from).toBe(301);
      expect(res.headers.get('location'), from).toBe(to);
    }
    // Without the home page in front (nginx serves it at /), / leads to Tarkib, for now only.
    const home = await get('/?from=x');
    expect(home.status).toBe(302);
    expect(home.headers.get('location')).toBe('/tarkib/?from=x');
    // Pages only: a form sent to an old address isn't redirected, and a path that merely starts the same way stays.
    expect((await fetch(`${base}/race/x`, { method: 'POST', redirect: 'manual' })).status).toBe(404);
    expect((await get('/racetrack')).status).toBe(404);
  });

  it('never answers API paths with a page', async () => {
    const res = await get('/api/whatever');
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toMatch(/json/);
    expect((await get('/uploads/none.png')).status).toBe(404);
  });
});

describe('android app links', () => {
  const serve = async (env: Record<string, string>): Promise<{ url: string; stop: () => Promise<void> }> => {
    const config = loadConfig({ GAME_DIR: game, RACE_DIR: race, ADMIN_DIR: admin, UPLOAD_DIR: path.join(root, 'uploads'), ...env });
    const app = createApp({ db: new FakeDb(), config, content: new ContentCache(async () => rowsFrom(DEFAULT_CONTENT)), log: silentLogger, now: () => new Date() });
    const server = app.listen(0);
    await new Promise<void>((r) => server.once('listening', () => r()));
    return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, stop: () => new Promise((r) => server.close(() => r())) };
  };

  it('publishes assetlinks.json only when an app is configured', async () => {
    const fp = Array.from({ length: 32 }, () => 'AB').join(':');
    const off = await serve({});
    expect((await fetch(`${off.url}/.well-known/assetlinks.json`)).status).toBe(404);
    await off.stop();
    const on = await serve({ ANDROID_PACKAGE: 'com.example.matchday', ANDROID_SHA256: fp });
    const res = await fetch(`${on.url}/.well-known/assetlinks.json`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { target: unknown }[];
    expect(body[0].target).toEqual({ namespace: 'android_app', package_name: 'com.example.matchday', sha256_cert_fingerprints: [fp] });
    await on.stop();
  });
});
