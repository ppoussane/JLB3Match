/** Road Atlas end to end: accounts without a club, cloud saves, runs and leaderboards, on in-memory tables. */
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '@game/content/defaults';
import type { AuthResponse, CodeSent, MeResponse } from '@game/content/types';
import { freshProgress } from '@race/net/progress';
import type { RaceBoard, RaceRunResult, RaceRunStarted, RaceSaveConflict, RaceSaveResponse } from '@race/net/types';
import { createApp } from '../src/app';
import { loadConfig } from '../src/config';
import { ContentCache } from '../src/content';
import { silentLogger } from '../src/log';
import type { Messenger } from '../src/messaging';
import { maxRunDistance } from '../src/race';
import { codeLimits } from '../src/routes/codes';
import { limits } from '../src/routes/public';
import { raceLimits } from '../src/routes/race';
import { hashPassword } from '../src/security';
import { memoryDb } from './memorydb';

const config = loadConfig({ GAME_DIR: '/nonexistent', RACE_DIR: '/nonexistent', ADMIN_DIR: '/nonexistent', UPLOAD_DIR: '/tmp/race-test-uploads', SMS_SIGN_IN: '1' });
let mem = memoryDb();
let clock = new Date('2026-11-29T12:00:00.000Z');
let base = '';
let close: () => Promise<void>;
/** The last code the server "texted". */
let lastCode = '';
const messenger: Messenger = {
  async sendCode(_channel, _to, code) {
    lastCode = code;
  },
  delivers: () => true,
};

beforeAll(async () => {
  const content = new ContentCache(async () => rowsFromDefaults());
  // The app reads `mem.db` on every request, so each test gets fresh tables.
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
  clock = new Date('2026-11-29T12:00:00.000Z');
  for (const l of [...Object.values(limits), ...Object.values(raceLimits), ...Object.values(codeLimits)]) l.clear();
});

async function rowsFromDefaults() {
  const { rowsFrom } = await import('./helpers');
  return rowsFrom(DEFAULT_CONTENT);
}

const later = (seconds: number) => {
  clock = new Date(clock.getTime() + seconds * 1000);
};

async function call<T = Record<string, unknown>>(method: string, url: string, body?: unknown, token?: string): Promise<{ status: number; body: T }> {
  const res = await fetch(base + url, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as T };
}

let phones = 0;

/** Signs up a player from Road Atlas (no club), with a code texted to a number of their own, and returns their token. */
async function signUp(username: string): Promise<string> {
  const to = `+98912${7000000 + ++phones}`;
  const asked = await call<CodeSent>('POST', '/api/auth/code', { channel: 'sms', to });
  expect(asked.status).toBe(200);
  const res = await call<AuthResponse>('POST', '/api/auth/verify', { channel: 'sms', to, code: lastCode, challenge: asked.body.challenge, username });
  expect(res.status).toBe(201);
  return res.body.token;
}

/** Starts and finishes a run `seconds` long. */
async function drive(token: string, levelId: string, distance: number, seconds = 120, carId = 'toyota-corolla-cross') {
  const start = await call<RaceRunStarted>('POST', '/api/race/runs', { levelId, carId }, token);
  expect(start.status).toBe(201);
  later(seconds);
  return call<RaceRunResult>('POST', `/api/race/runs/${start.body.runId}/finish`, { distance, coins: 40, reason: 'fuel' }, token);
}

describe('accounts made in Road Atlas', () => {
  it('sign up without a club', async () => {
    const token = await signUp('Rider_1');
    const me = await call<MeResponse>('GET', '/api/me', undefined, token);
    expect(me.body.user).toMatchObject({ username: 'Rider_1', teamId: null });
    expect(mem.users[0].team_id).toBeNull();
  });

  it('sign up with a username and a password, and sign in with them', async () => {
    const made = await call<AuthResponse>('POST', '/api/auth/register', { username: 'New_Rider', password: 'secret12', phone: '09121234567' });
    expect(made.status).toBe(201);
    expect(made.body.user).toMatchObject({ username: 'New_Rider', teamId: null });
    const login = await call<AuthResponse>('POST', '/api/auth/login', { login: 'new_rider', password: 'secret12' });
    expect(login.status).toBe(200);
    expect(login.body.user.id).toBe(made.body.user.id);
    const again = await call('POST', '/api/auth/register', { username: 'NEW_RIDER', password: 'secret12' });
    expect(again.status).toBe(409);
    expect(again.body.error).toBe('username_taken');
    expect(mem.users).toHaveLength(1);
  });

  it('sign in to accounts made with an email address (2026-12-09 and 10) with it, or with the username', async () => {
    mem.users.push({ id: 1, username: 'Mail_Rider', password_hash: await hashPassword('secret12'), email: 'rider@example.com', team_id: null, banned: 0, created_at: clock, last_seen_at: null });
    for (const login of ['RIDER@example.com', 'mail_rider']) {
      expect((await call<AuthResponse>('POST', '/api/auth/login', { login, password: 'secret12' })).body.user?.id).toBe(1);
    }
  });

  it('sign in to accounts made with a username and password before emails', async () => {
    mem.users.push({ id: 1, username: 'Old_Rider', password_hash: await hashPassword('secret1'), team_id: null, banned: 0, created_at: clock, last_seen_at: null });
    // As the games send it now, and as games from before emails did.
    for (const body of [{ login: 'old_rider', password: 'secret1' }, { username: 'old_rider', password: 'secret1' }]) {
      const login = await call<AuthResponse>('POST', '/api/auth/login', body);
      expect(login.status).toBe(200);
      expect(login.body.user).toMatchObject({ id: 1, username: 'Old_Rider', teamId: null });
    }
  });

  it('pick a club in Matchday before playing its levels', async () => {
    const token = await signUp('rider');
    const run = await call('POST', '/api/runs', { levelId: 1 }, token);
    expect(run.status).toBe(409);
    expect(run.body.error).toBe('team_required');
    const picked = await call<{ user: { teamId: number } }>('PUT', '/api/me', { teamId: DEFAULT_CONTENT.teams[0].id }, token);
    expect(picked.status).toBe(200);
    expect(picked.body.user.teamId).toBe(DEFAULT_CONTENT.teams[0].id);
  });
});

describe('cloud saves', () => {
  it('need an account', async () => {
    expect((await call('GET', '/api/race/save')).status).toBe(401);
    expect((await call('PUT', '/api/race/save', { progress: freshProgress(), revision: 0 })).status).toBe(401);
  });

  it('save, clean up and count revisions', async () => {
    const token = await signUp('saver');
    const empty = await call<RaceSaveResponse>('GET', '/api/race/save', undefined, token);
    expect(empty.body).toEqual({ progress: null, revision: 0, updatedAt: null });

    // Old car ids (from before the cars had brands) come back as the Toyotas they became.
    const progress = { ...freshProgress(), bank: 950, owned: ['crossover', 'sedan', 'rocket'], selected: 'sedan', levelBest: { alps: 1950, moon: 4 } };
    const first = await call<RaceSaveResponse>('PUT', '/api/race/save', { progress, revision: 0 }, token);
    expect(first.status).toBe(200);
    expect(first.body.revision).toBe(1);
    expect(first.body.progress).toEqual({
      ...freshProgress(),
      bank: 950,
      owned: ['toyota-corolla-cross', 'toyota-corolla'],
      selected: 'toyota-corolla',
      levelBest: { alps: 1950 },
    });

    const back = await call<RaceSaveResponse>('GET', '/api/race/save', undefined, token);
    expect(back.body.progress).toEqual(first.body.progress);
    expect(back.body.revision).toBe(1);

    const second = await call<RaceSaveResponse>('PUT', '/api/race/save', { progress: { ...progress, bank: 10 }, revision: 1 }, token);
    expect(second.body.revision).toBe(2);
  });

  it('tell a device that saved from an older copy to merge first', async () => {
    const token = await signUp('two_phones');
    await call('PUT', '/api/race/save', { progress: { ...freshProgress(), bank: 100 }, revision: 0 }, token);
    const stale = await call<RaceSaveConflict>('PUT', '/api/race/save', { progress: { ...freshProgress(), bank: 999 }, revision: 0 }, token);
    expect(stale.status).toBe(409);
    expect(stale.body.error).toBe('save_conflict');
    expect(stale.body.revision).toBe(1);
    expect(stale.body.progress?.bank).toBe(100);
  });

  it('refuse bodies that are not progress', async () => {
    const token = await signUp('broken');
    expect((await call('PUT', '/api/race/save', { progress: 'lots of coins', revision: 0 }, token)).status).toBe(400);
    expect((await call('PUT', '/api/race/save', { progress: freshProgress(), revision: -1 }, token)).status).toBe(400);
  });
});

describe('runs and leaderboards', () => {
  it('count a believable run, keep the best and rank it', async () => {
    const kim = await signUp('kim');
    const first = await drive(kim, 'alps', 900);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ best: 900, newBest: true, rank: 1 });
    expect(mem.runs[0]).toMatchObject({ status: 'finished', distance: 900, coins: 40, reason: 'fuel' });

    // A shorter run keeps the best.
    const worse = await drive(kim, 'alps', 400);
    expect(worse.body).toEqual({ best: 900, newBest: false, rank: 1 });

    const ana = await signUp('ana');
    // An older game version sends the starter car's old id: it counts, under the car's id today.
    const better = await drive(ana, 'alps', 1500, 120, 'crossover');
    expect(better.body).toEqual({ best: 1500, newBest: true, rank: 1 });

    const board = await call<RaceBoard>('GET', '/api/race/leaderboard/alps', undefined, kim);
    expect(board.status).toBe(200);
    expect(board.body.rows.map((r) => [r.rank, r.username, r.distance, r.carId])).toEqual([
      [1, 'ana', 1500, 'toyota-corolla-cross'],
      [2, 'kim', 900, 'toyota-corolla-cross'],
    ]);
    expect(board.body.me).toMatchObject({ rank: 2, username: 'kim' });

    // Below the listed rows, the viewer still gets their own row.
    const top1 = await call<RaceBoard>('GET', '/api/race/leaderboard/alps?limit=1', undefined, kim);
    expect(top1.body.rows).toHaveLength(1);
    expect(top1.body.me).toMatchObject({ rank: 2, distance: 900 });

    // Guests see the table without a row of their own; other levels are separate.
    expect((await call<RaceBoard>('GET', '/api/race/leaderboard/alps')).body.me).toBeNull();
    expect((await call<RaceBoard>('GET', '/api/race/leaderboard/tokyo', undefined, kim)).body).toEqual({ levelId: 'tokyo', rows: [], me: null });
  });

  it('share a place on equal distances, and hide banned players', async () => {
    const a = await signUp('ann');
    const b = await signUp('bob');
    const c = await signUp('cat');
    await drive(a, 'rio', 700);
    await drive(b, 'rio', 700);
    await drive(c, 'rio', 500);
    let board = (await call<RaceBoard>('GET', '/api/race/leaderboard/rio')).body;
    expect(board.rows.map((r) => r.rank)).toEqual([1, 1, 3]);
    mem.users[0].banned = 1;
    board = (await call<RaceBoard>('GET', '/api/race/leaderboard/rio')).body;
    expect(board.rows.map((r) => [r.rank, r.username])).toEqual([
      [1, 'bob'],
      [2, 'cat'],
    ]);
  });

  it("refuse distances the car can't drive in the time, without touching the best", async () => {
    const kim = await signUp('speedy');
    await drive(kim, 'alps', 300);
    const limit = maxRunDistance('crossover', 20);
    const fake = await drive(kim, 'alps', Math.ceil(limit) + 1, 20);
    expect(fake.status).toBe(422);
    expect(fake.body).toMatchObject({ error: 'implausible_run' });
    expect(mem.runs[1].status).toBe('rejected');
    expect(mem.bests).toHaveLength(1);
    expect(mem.bests[0].distance).toBe(300);
    // Just inside the limit counts.
    const fair = await drive(kim, 'alps', Math.floor(limit), 20);
    expect(fair.status).toBe(200);
  });

  it('allow the faster vehicles more distance in the same time', async () => {
    expect(maxRunDistance('ducati-panigale-v4', 60)).toBeGreaterThan(maxRunDistance('toyota-corolla-cross', 60));
    expect(maxRunDistance('bmw-m4', 60)).toBeGreaterThan(maxRunDistance('toyota-lc300', 60));
    const rider = await signUp('rider');
    const limit = maxRunDistance('kawasaki-klx300', 30);
    expect((await drive(rider, 'deylaman', Math.floor(limit), 30, 'kawasaki-klx300')).status).toBe(200);
    expect(mem.runs[0]).toMatchObject({ car_id: 'kawasaki-klx300', level_id: 'deylaman' });
  });

  it('only let the owner finish a run, once, with real levels and cars', async () => {
    const kim = await signUp('owner');
    const other = await signUp('other');
    expect((await call('POST', '/api/race/runs', { levelId: 'moon', carId: 'crossover' }, kim)).status).toBe(404);
    expect((await call('POST', '/api/race/runs', { levelId: 'alps', carId: 'rocket' }, kim)).status).toBe(400);
    expect((await call('POST', '/api/race/runs', { levelId: 'alps', carId: 'crossover' })).status).toBe(401);

    const start = await call<RaceRunStarted>('POST', '/api/race/runs', { levelId: 'alps', carId: 'crossover' }, kim);
    later(60);
    const finish = { distance: 200, coins: 5, reason: 'wreck' };
    expect((await call('POST', `/api/race/runs/${start.body.runId}/finish`, finish, other)).status).toBe(404);
    expect((await call('POST', `/api/race/runs/${start.body.runId}/finish`, { ...finish, reason: 'bored' }, kim)).status).toBe(400);
    expect((await call('POST', `/api/race/runs/${start.body.runId}/finish`, finish, kim)).status).toBe(200);
    // Sent again (its answer got lost): the same answer. One that says something else comes too late.
    const again = await call('POST', `/api/race/runs/${start.body.runId}/finish`, finish, kim);
    expect(again.status).toBe(200);
    expect(again.body).toEqual({ best: 200, newBest: true, rank: 1 });
    const changed = await call('POST', `/api/race/runs/${start.body.runId}/finish`, { ...finish, distance: 400 }, kim);
    expect(changed.status).toBe(409);
    expect(changed.body.error).toBe('run_finished');
    expect(mem.bests).toMatchObject([{ distance: 200 }]);
    expect((await call('GET', '/api/race/leaderboard/moon')).status).toBe(404);
  });

  it('give no place for a run that went nowhere', async () => {
    const kim = await signUp('stalled');
    const res = await drive(kim, 'alps', 0, 10);
    expect(res.body).toEqual({ best: 0, newBest: false, rank: null });
  });
});
