/**
 * Jaddeh in the admin panel end to end, on in-memory tables: how much levels and vehicles are played, what each player
 * has done, the coins bought, what admins decide about players' levels, and the bugs players report from the game.
 */
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '@game/content/defaults';
import type { AuthResponse } from '@game/content/types';
import { CARS, fullName, getCar } from '@race/game/car/carData';
import { getFinish } from '@race/game/car/paints';
import { upgradeCost } from '@race/game/car/upgrades';
import { continuePrice } from '@race/game/continues';
import { getLevel, LEVELS } from '@race/game/levels';
import { DEFAULT_SETTINGS, type UserLevelSettings } from '@race/game/userLevels';
import { freshProgress } from '@race/net/progress';
import { LEVEL_REPORT_MAX, LEVEL_REPORTS_PER_HOUR, REPORT_MAX, REPORTS_PER_HOUR } from '@race/net/reportRules';
import type {
  RaceChallenge,
  RaceCreatorProfile,
  RaceLevelInfo,
  RaceLevelList,
  RaceNotificationList,
  RaceNotificationsUnread,
  RaceReportSent,
  RaceRunResult,
  RaceRunStarted,
  RaceSaveResponse,
  RaceSaveResult,
} from '@race/net/types';
import {
  MAX_REPORT_ANSWER,
  RACE_LEVEL_SORTS,
  RACE_PLAYER_FILTERS,
  RACE_PLAYER_SORTS,
  type AdminPurchasesResponse,
  type AdminRaceChecks,
  type AdminRaceChecksOpen,
  type AdminRaceLevel,
  type AdminRaceLevelDetails,
  type AdminRaceLevelsResponse,
  type AdminRaceOverview,
  type AdminRacePlayer,
  type AdminRacePlayerDetails,
  type AdminRacePlayersResponse,
  type AdminRaceReport,
  type AdminRaceReportsOpen,
  type AdminRaceReportsResponse,
  type AdminRaceVehicle,
  type AdminRaceVehiclesResponse,
} from '../src/admin-api';
import { createApp } from '../src/app';
import { loadConfig } from '../src/config';
import { ContentCache } from '../src/content';
import type { Logger } from '../src/log';
import { Pusher, type PushMessage } from '../src/push';
import { iranDays } from '../src/race-stats';
import { deviceName } from '../src/reports';
import { adminLimits } from '../src/routes/admin';
import { limits } from '../src/routes/public';
import { raceLimits } from '../src/routes/race';
import { challengeLimits } from '../src/routes/race-challenges';
import { levelLimits } from '../src/routes/race-levels';
import { reportLimits } from '../src/routes/race-reports';
import { storeLimits } from '../src/routes/race-store';
import { hashPassword } from '../src/security';
import { memoryDb } from './memorydb';

const config = loadConfig({ GAME_DIR: '/nonexistent', RACE_DIR: '/nonexistent', ADMIN_DIR: '/nonexistent', UPLOAD_DIR: '/tmp/race-admin-test-uploads', RACE_TEST_PURCHASES: '1' });
const START = '2026-12-20T12:00:00.000Z';
let mem = memoryDb();
let clock = new Date(START);
let base = '';
let close: () => Promise<void>;
/** What the server wrote to its log. */
const logged: string[] = [];
const line = (msg: string) => void logged.push(msg);
const log: Logger = { info: line, warn: line, error: line };

beforeAll(async () => {
  const { rowsFrom } = await import('./helpers');
  const content = new ContentCache(async () => rowsFrom(DEFAULT_CONTENT));
  const db = new Proxy({} as typeof mem.db, {
    get: (_t, key) => {
      const v = (mem.db as unknown as Record<string | symbol, unknown>)[key];
      return typeof v === 'function' ? v.bind(mem.db) : v;
    },
  });
  const app = createApp({ db, config, content, log, now: () => clock });
  const server = app.listen(0);
  await new Promise<void>((r) => server.once('listening', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => new Promise((r) => server.close(() => r()));
});

afterAll(() => close());

beforeEach(() => {
  mem = memoryDb();
  clock = new Date(START);
  logged.length = 0;
  for (const l of [limits, raceLimits, levelLimits, storeLimits, adminLimits, challengeLimits, reportLimits].flatMap((x) => Object.values(x))) l.clear();
});

const later = (seconds: number) => {
  clock = new Date(clock.getTime() + seconds * 1000);
};
const DAY = 24 * 3600;

type Failed = { error?: string; message?: string };

async function call<T = Failed>(method: string, url: string, body?: unknown, token?: string, headers: Record<string, string> = {}): Promise<{ status: number; body: T }> {
  const res = await fetch(base + url, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  // (A 204 has no body.)
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
}

async function signUp(username: string, game: 'jaddeh' | 'tarkib' = 'jaddeh'): Promise<string> {
  const res = await call<AuthResponse>('POST', '/api/auth/register', { username, password: 'first-pass-1', game });
  expect(res.status).toBe(201);
  return res.body.token;
}

/** Signs the admin in (again: a session doesn't last as long as some of these tests wait). */
async function adminToken(): Promise<string> {
  if (mem.admins.length === 0) mem.admins.push({ id: 1, username: 'boss', password_hash: await hashPassword('admin-secret-1'), created_at: clock, last_login_at: null });
  const res = await call<{ token: string }>('POST', '/api/admin/login', { username: 'boss', password: 'admin-secret-1' });
  expect(res.status).toBe(200);
  return res.body.token;
}

/** Asks the admin panel's API for something it has. */
async function get<T>(admin: string, url: string): Promise<T> {
  const res = await call<T>('GET', `/api/admin/race${url}`, undefined, admin);
  expect(res.status, url).toBe(200);
  return res.body;
}

const userId = (username: string) => mem.users.find((u) => u.username === username)!.id;

/** Changes a player's cloud save. */
async function save(token: string, over: Partial<ReturnType<typeof freshProgress>>): Promise<void> {
  const now = await call<RaceSaveResponse>('GET', '/api/race/save', undefined, token);
  const res = await call('PUT', '/api/race/save', { progress: { ...(now.body.progress ?? freshProgress()), ...over }, revision: now.body.revision }, token);
  expect(res.status).toBe(200);
}

/** A new level, which waits for an admin's approval. */
async function newLevel(token: string, name: string, price = 100, over: Partial<UserLevelSettings> = {}): Promise<RaceLevelInfo> {
  const res = await call<RaceLevelInfo>('POST', '/api/race/levels', { name, price, settings: { ...DEFAULT_SETTINGS, theme: 'tehran', seed: 4242, ...over } }, token);
  expect(res.status).toBe(201);
  expect(res.body.status).toBe('pending');
  return res.body;
}

/** A level other players see: an admin has approved it. */
async function makeLevel(token: string, name: string, price = 100, over: Partial<UserLevelSettings> = {}): Promise<RaceLevelInfo> {
  const level = await newLevel(token, name, price, over);
  Object.assign(
    mem.levels.find((l) => `u${l.id}` === level.id)!,
    { status: 'published', approved_at: clock },
  );
  return { ...level, status: 'published' };
}

const unlock = (token: string, level: RaceLevelInfo) => call('POST', `/api/race/levels/${level.id}/unlock`, { price: level.price }, token);

/** What an admin decides about a level. */
const change = (admin: string, id: string, body: Record<string, unknown>) => call<{ level: AdminRaceLevel } & Failed>('PUT', `/api/admin/race/levels/${id}`, body, admin);
/** What its maker changes about it. */
const edit = (token: string, id: string, body: Record<string, unknown>) => call<RaceLevelInfo & Failed>('PUT', `/api/race/levels/${id}`, body, token);
/** The levels everyone sees, by name, and the ones a player made. */
const listed = async (sort = 'top') => (await call<RaceLevelList>('GET', `/api/race/levels?sort=${sort}`)).body.levels.map((l) => l.name);
const own = async (token: string) => (await call<RaceLevelList>('GET', '/api/race/levels?sort=mine', undefined, token)).body;
const notes = async (token: string, reports = true) => (await call<RaceNotificationList>('GET', `/api/race/notifications${reports ? '?reports=1' : ''}`, undefined, token)).body;

async function drive(token: string, levelId: string, distance: number, carId = 'toyota-corolla-cross', reason = 'fuel') {
  const start = await call<RaceRunStarted>('POST', '/api/race/runs', { levelId, carId }, token);
  expect(start.status).toBe(201);
  later(120);
  const end = await call<RaceRunResult>('POST', `/api/race/runs/${start.body.runId}/finish`, { distance, coins: 20, reason }, token);
  expect(end.status).toBe(200);
  return end;
}

describe("the levels' page", () => {
  it("shows the game's levels and players' together, the most or least played first, narrowed down by filters", async () => {
    const [maker, sara] = [await signUp('maker'), await signUp('sara')];
    const quiet = await makeLevel(maker, 'Quiet road');
    const busy = await makeLevel(maker, 'Busy road', 100, { theme: 'jungle' });
    const mine = await makeLevel(sara, 'Sara hill');
    await save(sara, { bank: 100 });
    expect((await unlock(sara, busy)).status).toBe(200);
    await drive(maker, busy.id, 500);
    await drive(sara, busy.id, 700);
    await drive(sara, busy.id, 300);
    await drive(sara, 'tehran', 900);
    await drive(sara, 'tehran', 400);
    await drive(maker, quiet.id, 200);
    // Started and never finished: not a play.
    await call('POST', '/api/race/runs', { levelId: 'rasht', carId: 'toyota-corolla-cross' }, sara);
    const admin = await adminToken();
    expect((await call('GET', '/api/admin/race/levels', undefined, sara)).status).toBe(401);

    const list = (query: string) => get<AdminRaceLevelsResponse>(admin, `/levels?limit=100&${query}`);
    const all = await list('');
    expect(all).toMatchObject({ total: LEVELS.length + 3, plays: 6, mostPlays: 3 });
    expect(all.levels.slice(0, 3).map((l) => [l.id, l.plays, l.players])).toEqual([
      [busy.id, 3, 2],
      ['tehran', 2, 1],
      [quiet.id, 1, 1],
    ]);
    expect(all.levels[0]).toMatchObject({
      name: 'Busy road',
      place: 'Rainforest',
      creator: { id: userId('maker'), username: 'maker', banned: false, levelsBanned: false },
      price: 100,
      status: 'published',
      unpublished: false,
      renamed: false,
      distance: 1500,
      seconds: 360,
      best: 700,
      opened: 1,
      earned: 50,
    });
    expect(all.levels[1]).toMatchObject({ creator: null, createdAt: null, name: LEVELS.find((l) => l.id === 'tehran')!.name });
    // Least played: the levels nobody has played, the game's own first and in its order.
    const least = await list('sort=least_played');
    expect(least.levels[0].plays).toBe(0);
    expect(least.levels.filter((l) => l.creator === null && l.plays === 0).map((l) => l.id)).toEqual(LEVELS.filter((l) => l.id !== 'tehran').map((l) => l.id));
    expect(least.levels.slice(-3).map((l) => l.id)).toEqual([quiet.id, 'tehran', busy.id]);

    expect((await list('kind=players')).levels.map((l) => l.id)).toEqual([busy.id, quiet.id, mine.id]);
    expect((await list('kind=game')).total).toBe(LEVELS.length);
    expect((await list('kind=players&sort=newest')).levels.map((l) => l.id)).toEqual([mine.id, busy.id, quiet.id]);
    expect((await list('kind=players&sort=oldest')).levels[0].id).toBe(quiet.id);
    expect((await list('kind=players&sort=most_earned')).levels[0].id).toBe(busy.id);
    // By name, place, maker or id.
    expect((await list('search=BUSY')).levels.map((l) => l.id)).toEqual([busy.id]);
    expect((await list('search=rainforest')).levels.map((l) => l.id)).toEqual([busy.id, 'amazon']);
    expect((await list('search=maker')).levels.map((l) => l.id)).toEqual([busy.id, quiet.id]);
    expect((await list(`search=${mine.id}`)).levels.map((l) => l.id)).toEqual([mine.id]);
    // One page of it: the totals are for all of them.
    expect(await get<AdminRaceLevelsResponse>(admin, '/levels?limit=1&offset=1')).toMatchObject({ total: LEVELS.length + 3, plays: 6, mostPlays: 3, levels: [{ id: 'tehran' }] });

    for (const sort of RACE_LEVEL_SORTS) expect((await list(`sort=${sort}`)).total, sort).toBe(LEVELS.length + 3);

    // Plays of the last week only.
    later(8 * DAY);
    await drive(sara, mine.id, 350);
    const back = await adminToken();
    const week = await get<AdminRaceLevelsResponse>(back, '/levels?period=7d');
    expect([week.plays, week.levels[0].id, week.levels[0].plays]).toEqual([1, mine.id, 1]);
    expect((await get<AdminRaceLevelsResponse>(back, '/levels?period=30d')).plays).toBe(7);
  });

  it('shows how one level does: its plays, who drove it and with what, how runs ended, and who opened it', async () => {
    const [maker, sara, reza] = [await signUp('maker'), await signUp('sara'), await signUp('reza')];
    const level = await makeLevel(maker, 'Plain road', 100, { theme: 'jungle' });
    await save(sara, { bank: 300 });
    await save(reza, { bank: 300 });
    await unlock(sara, level);
    later(60);
    await unlock(reza, level);
    await drive(sara, level.id, 500);
    await drive(sara, level.id, 800, 'toyota-corolla-cross', 'wreck');
    await drive(maker, level.id, 900, CARS[1].cls.id, 'flip');
    await call('POST', '/api/race/runs', { levelId: level.id, carId: 'toyota-corolla-cross' }, reza);
    await call('POST', `/api/race/levels/${level.id}/rate`, { stars: 4 }, sara);
    await call('POST', '/api/race/challenges', { username: 'reza', levelId: level.id }, sara);
    await call('POST', '/api/race/reports', { levelId: level.id, carId: null, message: 'The road ends here' }, reza);
    const admin = await adminToken();

    const d = await get<AdminRaceLevelDetails>(admin, `/levels/${level.id}`);
    expect(d.level).toMatchObject({ id: level.id, plays: 3, players: 2, distance: 2200, best: 900, opened: 2, rating: 4, ratings: 1, earned: 100 });
    // Starts count the run that was never finished too.
    expect(d.starts).toBe(4);
    expect(d.settings?.theme).toBe('jungle');
    expect(d.endings).toEqual({ fuel: 1, wreck: 1, flip: 1, quit: 0 });
    expect(d.vehicles.map((v) => [v.id, v.plays, v.players])).toEqual([
      ['toyota-corolla-cross', 2, 1],
      [CARS[1].cls.id, 1, 1],
    ]);
    expect(d.vehicles[0].name).toBe('Toyota Corolla Cross Hybrid');
    expect(d.drivers.map((x) => [x.username, x.plays, x.best])).toEqual([
      ['sara', 2, 800],
      ['maker', 1, 900],
    ]);
    expect(d.openers.map((x) => [x.username, x.price])).toEqual([
      ['reza', 100],
      ['sara', 100],
    ]);
    expect(d.recent.map((r) => [r.user.username, r.distance, r.reason, r.vehicle.id])).toEqual([
      ['maker', 900, 'flip', CARS[1].cls.id],
      ['sara', 800, 'wreck', 'toyota-corolla-cross'],
      ['sara', 500, 'fuel', 'toyota-corolla-cross'],
    ]);
    expect(d.challenges).toMatchObject([
      { challenger: { username: 'sara' }, opponent: { username: 'reza' }, target: 800, status: 'pending', level: { id: level.id, name: 'Plain road' } },
    ]);
    expect(d.reports).toMatchObject([{ user: { username: 'reza' }, message: 'The road ends here' }]);

    // One of the game's own: who has it open comes from their saves, which don't say when.
    const free = LEVELS.find((l) => l.id !== freshProgress().level && l.price > 0)!;
    await save(sara, { levels: [freshProgress().level, free.id] });
    const own = await get<AdminRaceLevelDetails>(admin, `/levels/${free.id}`);
    expect(own).toMatchObject({
      level: { id: free.id, creator: null, opened: 1, plays: 0, price: free.price },
      starts: null,
      settings: null,
      openers: [{ username: 'sara', at: null, price: null }],
      recent: [],
    });
    for (const id of ['atlantis', 'u99', 'u0']) expect((await call('GET', `/api/admin/race/levels/${id}`, undefined, admin)).status, id).toBe(404);
  });
});

describe("what admins decide about players' levels", () => {
  it('removes one for everyone, and puts it back', async () => {
    const [maker, buyer] = [await signUp('maker'), await signUp('buyer')];
    const plain = await makeLevel(maker, 'Plain road');
    const rude = await makeLevel(maker, 'Rude name');
    await save(buyer, { bank: 100 });
    await unlock(buyer, rude);
    const admin = await adminToken();
    const removed = await change(admin, rude.id, { status: 'removed' });
    expect(removed.status).toBe(200);
    expect(removed.body.level).toMatchObject({ status: 'removed', unpublished: false, opened: 1 });
    // Gone for everyone, the buyer and the creator too.
    expect((await call('GET', `/api/race/levels/${rude.id}`, undefined, buyer)).status).toBe(404);
    expect((await call('POST', '/api/race/runs', { levelId: rude.id, carId: 'toyota-corolla-cross' }, maker)).status).toBe(404);
    expect((await own(maker)).levels.map((l) => l.id)).toEqual([plain.id]);
    expect((await call('PUT', `/api/race/levels/${rude.id}`, { status: 'published' }, maker)).status).toBe(404);
    expect((await get<AdminRaceLevelsResponse>(admin, '/levels?status=removed')).levels.map((l) => l.id)).toEqual([rude.id]);

    expect((await change(admin, rude.id, { status: 'published' })).body.level.status).toBe('published');
    expect((await call('GET', `/api/race/levels/${rude.id}`, undefined, buyer)).status).toBe(200);
    expect((await change(admin, rude.id, { status: 'gone' })).status).toBe(400);
    expect((await change(admin, rude.id, {})).status).toBe(400);
    expect((await change(admin, 'u99', { status: 'removed' })).status).toBe(404);
    // The game's own levels stay as they are.
    expect((await change(admin, 'tehran', { status: 'removed' })).status).toBe(404);
  });

  it("unpublishes one: buyers keep it, and its maker can't list it again until an admin publishes it", async () => {
    const [maker, buyer] = [await signUp('maker'), await signUp('buyer')];
    const level = await makeLevel(maker, 'Plain road');
    await save(buyer, { bank: 100 });
    await unlock(buyer, level);
    const admin = await adminToken();
    expect((await change(admin, level.id, { status: 'hidden' })).body.level).toMatchObject({ status: 'hidden', unpublished: true });
    expect(await listed()).toEqual([]);
    expect((await call('GET', `/api/race/levels/${level.id}`, undefined, buyer)).status).toBe(200);
    await drive(buyer, level.id, 300);
    // Its maker sees who hid it, and can still drive it and change its price.
    expect((await own(maker)).levels).toMatchObject([{ id: level.id, status: 'hidden', unpublished: true }]);
    const back = await call('PUT', `/api/race/levels/${level.id}`, { status: 'published' }, maker);
    expect([back.status, back.body.error]).toEqual([409, 'level_unpublished']);
    expect((await call('PUT', `/api/race/levels/${level.id}`, { price: 300 }, maker)).status).toBe(200);
    // Only the maker is told, not a buyer.
    expect((await call<RaceLevelInfo>('GET', `/api/race/levels/${level.id}`, undefined, buyer)).body.unpublished).toBeUndefined();
    expect((await get<AdminRaceLevelsResponse>(admin, '/levels?status=unpublished')).levels.map((l) => l.id)).toEqual([level.id]);
    expect((await get<AdminRaceLevelsResponse>(admin, '/levels?status=hidden')).total).toBe(0);

    expect((await change(admin, level.id, { status: 'published' })).body.level).toMatchObject({ status: 'published', unpublished: false });
    expect(await listed()).toEqual(['Plain road']);
    // Their own hiding is theirs to undo.
    await call('PUT', `/api/race/levels/${level.id}`, { status: 'hidden' }, maker);
    expect((await get<AdminRaceLevelsResponse>(admin, '/levels?status=hidden')).levels).toMatchObject([{ id: level.id, unpublished: false }]);
    expect((await call('PUT', `/api/race/levels/${level.id}`, { status: 'published' }, maker)).status).toBe(200);
  });

  it("gives one another name, which its maker can't change", async () => {
    const maker = await signUp('maker');
    const level = await makeLevel(maker, 'Rude name');
    const admin = await adminToken();
    const renamed = await change(admin, level.id, { name: '  Green   valley ' });
    expect(renamed.body.level).toMatchObject({ name: 'Green valley', renamed: true, status: 'published' });
    expect(await listed()).toEqual(['Green valley']);
    const back = await call('PUT', `/api/race/levels/${level.id}`, { name: 'Rude name' }, maker);
    expect([back.status, back.body.error]).toEqual([409, 'level_renamed']);
    // The game sends the name along when only the price changes.
    expect((await call('PUT', `/api/race/levels/${level.id}`, { name: 'Green valley', price: 300 }, maker)).status).toBe(200);
    expect((await change(admin, level.id, { name: 'x' })).status).toBe(400);
    // A Persian name is fine too.
    expect((await change(admin, level.id, { name: 'دره‌ی سبز' })).body.level.name).toBe('دره‌ی سبز');
  });

  it('stops a player from making levels, and lets them again', async () => {
    const [maker, other] = [await signUp('maker'), await signUp('other')];
    await makeLevel(maker, 'Plain road');
    const admin = await adminToken();
    const id = userId('maker');
    const stop = await call<{ player: AdminRacePlayer }>('POST', `/api/admin/race/players/${id}/levels-ban`, undefined, admin);
    expect(stop.body.player).toMatchObject({ username: 'maker', levelsBanned: true, banned: false, levels: 1 });
    const body = { name: 'One more', price: 100, settings: DEFAULT_SETTINGS };
    const refused = await call('POST', '/api/race/levels', body, maker);
    expect([refused.status, refused.body.error]).toEqual([403, 'levels_banned']);
    expect((await call('POST', '/api/race/levels', body, maker, { 'accept-language': 'fa' })).body.message).toMatch(/مدیر بازی/);
    // The game knows before they build one; what they made stays, and they can still play.
    expect((await own(maker)).stopped).toBe(true);
    expect((await own(other)).stopped).toBeUndefined();
    expect(await listed()).toEqual(['Plain road']);
    await drive(maker, 'tehran', 300);
    expect((await get<AdminRacePlayersResponse>(admin, '/players?filter=stopped')).players.map((p) => p.username)).toEqual(['maker']);
    expect((await get<AdminRaceLevelsResponse>(admin, '/levels?kind=players')).levels[0].creator).toMatchObject({ levelsBanned: true });
    expect((await get<AdminRacePlayerDetails>(admin, `/players/${id}`)).account.levelsBannedAt).not.toBeNull();

    const again = await call<{ player: AdminRacePlayer }>('POST', `/api/admin/race/players/${id}/levels-unban`, undefined, admin);
    expect(again.body.player.levelsBanned).toBe(false);
    expect((await call('POST', '/api/race/levels', body, maker)).status).toBe(201);
    expect((await call('POST', '/api/admin/race/players/99/levels-ban', undefined, admin)).status).toBe(404);
  });
});

describe("players' new levels", () => {
  const open = (admin: string) => get<AdminRaceChecksOpen>(admin, '/checks/open');
  const waiting = async (admin: string) => (await get<AdminRaceChecks>(admin, '/checks')).waiting.map((l) => l.id);

  it('wait for an admin: only their maker sees them before that', async () => {
    const [maker, other] = [await signUp('maker'), await signUp('other')];
    const level = await newLevel(maker, 'Plain road');
    await save(other, { bank: 500 });
    // Not on the lists or its maker's profile, and not by its link either.
    for (const sort of ['top', 'new']) expect(await listed(sort), sort).toEqual([]);
    expect((await call<RaceCreatorProfile>('GET', `/api/race/creators/${userId('maker')}`)).body).toMatchObject({ levels: [], stats: { levels: 0 } });
    for (const who of [undefined, other]) expect((await call('GET', `/api/race/levels/${level.id}`, undefined, who)).status).toBe(404);
    expect((await unlock(other, level)).status).toBe(404);
    expect((await call('POST', '/api/race/runs', { levelId: level.id, carId: 'toyota-corolla-cross' }, other)).status).toBe(404);
    expect((await call('POST', `/api/race/levels/${level.id}/report`, { reason: 'name', message: '' }, other)).status).toBe(404);
    // Its maker has it and drives it, but can't dare anyone there yet.
    expect((await own(maker)).levels).toMatchObject([{ id: level.id, status: 'pending', mine: true, unlocked: true }]);
    expect((await call('GET', `/api/race/levels/${level.id}`, undefined, maker)).status).toBe(200);
    await drive(maker, level.id, 500);
    expect((await call('POST', '/api/race/challenges', { username: 'other', levelId: level.id }, maker)).status).toBe(404);

    const admin = await adminToken();
    expect((await call('GET', '/api/admin/race/checks', undefined, maker)).status).toBe(401);
    expect(await open(admin)).toEqual({ waiting: 1, reported: 0 });
    expect(await get<AdminRaceChecks>(admin, '/checks')).toMatchObject({
      open: { waiting: 1, reported: 0 },
      waiting: [{ id: level.id, name: 'Plain road', creator: { username: 'maker' }, status: 'pending', approved: false, unpublished: false, plays: 1 }],
      reported: [],
    });
    expect((await get<AdminRaceLevelsResponse>(admin, '/levels?status=pending')).levels.map((l) => l.id)).toEqual([level.id]);

    later(60);
    const approved = await change(admin, level.id, { name: 'Plain road', status: 'published' });
    expect(approved.body.level).toMatchObject({ status: 'published', approved: true, renamed: false });
    expect(await open(admin)).toEqual({ waiting: 0, reported: 0 });
    for (const sort of ['top', 'new']) expect(await listed(sort), sort).toEqual(['Plain road']);
    expect((await unlock(other, level)).status).toBe(200);
    expect((await call('POST', '/api/race/challenges', { username: 'other', levelId: level.id }, maker)).status).toBe(201);
    // Its maker hears about it, once.
    expect(await notes(maker)).toMatchObject({
      unread: 1,
      notifications: [{ kind: 'level_approved', actor: null, levelId: level.id, level: { name: 'Plain road', status: 'published', mine: true }, read: false }],
    });
    await change(admin, level.id, { status: 'published' });
    expect((await notes(maker)).notifications).toHaveLength(1);
  });

  it('are listed the last approved first', async () => {
    const maker = await signUp('maker');
    const [one, two, three] = [await newLevel(maker, 'Road one'), await newLevel(maker, 'Road two'), await newLevel(maker, 'Road three')];
    const admin = await adminToken();
    expect(await waiting(admin)).toEqual([one.id, two.id, three.id]);
    for (const l of [two, three, one]) {
      later(60);
      await change(admin, l.id, { status: 'published' });
    }
    expect(await listed('new')).toEqual(['Road one', 'Road three', 'Road two']);
  });

  it("change with their maker while they wait, and keep the name they're approved with", async () => {
    const maker = await signUp('maker');
    const level = await newLevel(maker, 'Plain road');
    expect((await edit(maker, level.id, { name: 'Green road', price: 300 })).body).toMatchObject({ name: 'Green road', price: 300, status: 'pending' });
    // Listing it doesn't get it past the admin; hidden, it isn't in line, and listed again it's back there.
    expect((await edit(maker, level.id, { status: 'published' })).body.status).toBe('pending');
    const admin = await adminToken();
    expect((await edit(maker, level.id, { status: 'hidden' })).body.status).toBe('hidden');
    expect(await waiting(admin)).toEqual([]);
    expect((await edit(maker, level.id, { status: 'published' })).body.status).toBe('pending');
    expect(await waiting(admin)).toEqual([level.id]);
    expect(await listed()).toEqual([]);

    // Renamed while the admin was looking at it: it goes out with the name the admin saw, and that one stays.
    await edit(maker, level.id, { name: 'Rude name' });
    expect((await change(admin, level.id, { name: 'Green road', status: 'published' })).body.level).toMatchObject({ name: 'Green road', approved: true, renamed: true });
    const other = await newLevel(maker, 'Blue road');
    await change(admin, other.id, { name: 'Blue road', status: 'published' });
    const late = await edit(maker, other.id, { name: 'Rude name' });
    expect([late.status, late.body.error]).toEqual([409, 'level_approved']);
    const inPersian = await call('PUT', `/api/race/levels/${other.id}`, { name: 'Rude name' }, maker, { 'accept-language': 'fa' });
    expect(inPersian.body.message).toMatch(/با همین اسم تأیید کرده/);
    expect((await listed()).sort()).toEqual(['Blue road', 'Green road']);
    // The price stays theirs, and so does hiding it: once approved, it's back on the list without asking again.
    expect((await edit(maker, other.id, { name: 'Blue road', price: 500 })).body.price).toBe(500);
    await edit(maker, other.id, { status: 'hidden' });
    expect(await listed()).toEqual(['Green road']);
    expect((await edit(maker, other.id, { status: 'published' })).body.status).toBe('published');
    expect(await open(admin)).toEqual({ waiting: 0, reported: 0 });
  });

  it("can be turned down: they stay their maker's own, unless an admin approves them after all", async () => {
    const [maker, other] = [await signUp('maker'), await signUp('other')];
    const level = await newLevel(maker, 'Rude name');
    const admin = await adminToken();
    expect((await change(admin, level.id, { status: 'hidden' })).body.level).toMatchObject({ status: 'hidden', approved: false, unpublished: true });
    expect(await open(admin)).toEqual({ waiting: 0, reported: 0 });
    expect(await notes(maker)).toMatchObject({ unread: 1, notifications: [{ kind: 'level_refused', level: { name: 'Rude name', refused: true, unpublished: true } }] });
    // Its maker can't put it back in line, nor give it a name that would pass.
    const back = await edit(maker, level.id, { status: 'published' });
    expect([back.status, back.body.error]).toEqual([409, 'level_refused']);
    expect((await call('PUT', `/api/race/levels/${level.id}`, { status: 'published' }, maker, { 'accept-language': 'fa' })).body.message).toMatch(/تأیید نکرده/);
    expect((await call('GET', `/api/race/levels/${level.id}`, undefined, other)).status).toBe(404);
    await drive(maker, level.id, 400);
    const states = async (status: string) => (await get<AdminRaceLevelsResponse>(admin, `/levels?status=${status}`)).levels.map((l) => l.id);
    expect([await states('refused'), await states('unpublished'), await states('hidden')]).toEqual([[level.id], [], []]);

    expect((await change(admin, level.id, { name: 'Good name', status: 'published' })).body.level).toMatchObject({ status: 'published', approved: true, unpublished: false });
    expect(await listed()).toEqual(['Good name']);
    expect((await notes(maker)).notifications.map((n) => n.kind)).toEqual(['level_approved', 'level_refused']);
    // Taken off the list later on, it isn't one that was never approved, and its maker reads it in Mine as before.
    await change(admin, level.id, { status: 'hidden' });
    expect([await states('refused'), await states('unpublished')]).toEqual([[], [level.id]]);
    expect((await own(maker)).levels[0]).toMatchObject({ unpublished: true });
    expect((await own(maker)).levels[0].refused).toBeUndefined();
    expect((await notes(maker)).notifications).toHaveLength(2);
  });

  it('can be removed without a word, and put back is approved', async () => {
    const maker = await signUp('maker');
    const level = await newLevel(maker, 'Plain road');
    const admin = await adminToken();
    expect((await change(admin, level.id, { status: 'removed' })).body.level).toMatchObject({ status: 'removed', approved: false });
    expect([await waiting(admin), (await own(maker)).levels, (await notes(maker)).notifications]).toEqual([[], [], []]);
    expect((await change(admin, level.id, { status: 'published' })).body.level).toMatchObject({ status: 'published', approved: true });
    expect((await notes(maker)).notifications.map((n) => n.kind)).toEqual(['level_approved']);
    expect((await change(admin, level.id, { status: 'pending' })).status).toBe(400);
  });

  it("don't wait while their maker is banned", async () => {
    const [maker, other] = [await signUp('maker'), await signUp('other')];
    await newLevel(maker, 'Plain road');
    const theirs = await newLevel(other, 'Other road');
    mem.users.find((u) => u.username === 'maker')!.banned = 1;
    const admin = await adminToken();
    expect(await open(admin)).toEqual({ waiting: 1, reported: 0 });
    expect(await waiting(admin)).toEqual([theirs.id]);
  });

  it("are news only to games that know them, and to the maker's phone in its language", async () => {
    const maker = await signUp('maker');
    const [good, bad] = [await newLevel(maker, 'Plain road'), await newLevel(maker, 'Rude name')];
    const admin = await adminToken();
    mem.pushSubscriptions.push({
      id: 1,
      user_id: userId('maker'),
      game: 'jaddeh',
      endpoint: 'https://push.example.com/1',
      p256dh: 'p',
      auth: 'a',
      lang: 'fa',
      created_at: clock,
    } as (typeof mem.pushSubscriptions)[number]);
    await change(admin, good.id, { status: 'published' });
    await change(admin, bad.id, { status: 'hidden' });
    expect(await notes(maker, false)).toEqual({ notifications: [], unread: 0 });
    // What such a game reads leaves them unread.
    const { body: read } = await call<RaceNotificationsUnread>('POST', '/api/race/notifications/read', { upTo: 99 }, maker);
    expect(read.unread).toBe(0);
    expect((await notes(maker)).unread).toBe(2);
    const out: PushMessage[] = [];
    const pusher = new Pusher(
      mem.db,
      async (_to, message) => {
        out.push(JSON.parse(message) as PushMessage);
        return 'sent';
      },
      () => clock,
    );
    expect(await pusher.drain()).toBe(2);
    expect(out.map((m) => m.tag)).toEqual([`level-${good.id}`, `level-${bad.id}`]);
    expect(out[0].body).toMatch(/Plain road.* تأیید شد/);
    expect(out[1].body).toMatch(/Rude name.* تأیید نشد/);
  });
});

describe("players' reports about levels", () => {
  const report = (token: string | undefined, id: string, body: Record<string, unknown>, headers?: Record<string, string>) =>
    call<Failed | null>('POST', `/api/race/levels/${id}/report`, { reason: 'name', message: '', ...body }, token, headers);
  const checks = (admin: string) => get<AdminRaceChecks>(admin, '/checks');
  const keep = (admin: string, id: string) => call<{ ok?: true } & Failed>('POST', `/api/admin/race/levels/${id}/reports/close`, undefined, admin);

  it('come from players and guests, and wait for an admin, who can say the level is fine', async () => {
    const [maker, sara] = [await signUp('maker'), await signUp('sara')];
    const [plain, rude] = [await makeLevel(maker, 'Plain road'), await makeLevel(maker, 'Rude name')];
    expect(await report(sara, rude.id, {}, { 'accept-language': 'fa' })).toEqual({ status: 204, body: null });
    later(60);
    expect((await report(undefined, plain.id, { reason: 'maker' })).status).toBe(204);
    expect((await report(undefined, rude.id, { reason: 'other', message: ' It says\r\nsomething bad\u0007 ' })).status).toBe(204);
    // Nothing changes for players until an admin has looked.
    expect((await listed()).sort()).toEqual(['Plain road', 'Rude name']);

    const admin = await adminToken();
    const c = await checks(admin);
    expect(c.open).toEqual({ waiting: 0, reported: 2 });
    expect(c.reported.map((x) => [x.level.id, x.count])).toEqual([
      [rude.id, 2],
      [plain.id, 1],
    ]);
    expect(c.reported[0].reports).toEqual([
      { id: 3, user: null, reason: 'other', message: 'It says\nsomething bad', lang: 'en', createdAt: clock.toISOString(), closedAt: null, closedBy: null },
      { id: 1, user: { id: userId('sara'), username: 'sara', banned: false }, reason: 'name', message: '', lang: 'fa', createdAt: START, closedAt: null, closedBy: null },
    ]);
    expect(await get<AdminRaceOverview>(admin, '/overview')).toMatchObject({ checks: { waiting: 0, reported: 2 } });

    later(60);
    expect((await keep(admin, plain.id)).body).toEqual({ ok: true });
    expect((await checks(admin)).reported.map((x) => x.level.id)).toEqual([rude.id]);
    expect((await get<AdminRaceLevelDetails>(admin, `/levels/${plain.id}`)).levelReports).toMatchObject([
      { user: null, reason: 'maker', closedAt: clock.toISOString(), closedBy: 'boss' },
    ]);
    expect((await listed()).sort()).toEqual(['Plain road', 'Rude name']);
    expect((await keep(admin, 'u99')).status).toBe(404);
    expect((await keep(admin, 'tehran')).status).toBe(404);
    // Reported again, it waits again.
    await report(sara, plain.id, {});
    expect((await checks(admin)).reported.map((x) => x.level.id)).toEqual([plain.id, rude.id]);
  });

  it('are dealt with by another name if that was it, and by taking the level off the list', async () => {
    const [maker, sara] = [await signUp('maker'), await signUp('sara')];
    const [one, two] = [await makeLevel(maker, 'Rude name'), await makeLevel(maker, 'Ruder name')];
    for (const l of [one, two]) for (const reason of ['name', 'maker']) await report(sara, l.id, { reason });
    const admin = await adminToken();
    await change(admin, one.id, { name: 'Good name' });
    const left = await checks(admin);
    expect(left.reported.map((x) => [x.level.id, x.reports.map((r) => r.reason)])).toEqual([
      [two.id, ['maker', 'name']],
      [one.id, ['maker']],
    ]);
    // Putting a level on the list leaves what's said about it.
    await change(admin, one.id, { status: 'published' });
    expect((await checks(admin)).open.reported).toBe(2);
    await change(admin, one.id, { status: 'hidden' });
    await change(admin, two.id, { status: 'removed' });
    expect((await checks(admin)).open).toEqual({ waiting: 0, reported: 0 });
    // Its maker hears nothing of the reports, or of who sent them.
    expect((await notes(maker)).notifications).toEqual([]);
  });

  it('count once per player and reason: sent again, the newer takes its place', async () => {
    const [maker, sara] = [await signUp('maker'), await signUp('sara')];
    const level = await makeLevel(maker, 'Plain road');
    await report(sara, level.id, { reason: 'other', message: 'Something bad' });
    later(60);
    await report(sara, level.id, { reason: 'other', message: 'Something worse' });
    // (Also when it's sent several times at once.)
    mem.db.ioDelay = 5;
    await Promise.all([1, 2, 3].map(() => report(sara, level.id, { reason: 'name' })));
    mem.db.ioDelay = 0;
    // Guests can't be told apart: each of theirs counts.
    await report(undefined, level.id, {});
    await report(undefined, level.id, {});
    const admin = await adminToken();
    const [{ count, reports }] = (await checks(admin)).reported;
    expect(count).toBe(4);
    expect(reports.map((r) => [r.user?.username ?? null, r.reason, r.message])).toEqual([
      [null, 'name', ''],
      [null, 'name', ''],
      ['sara', 'name', ''],
      ['sara', 'other', 'Something worse'],
    ]);
    // Once dealt with, the same thing said again is a new report.
    await keep(admin, level.id);
    await report(sara, level.id, { reason: 'name' });
    expect((await checks(admin)).reported).toMatchObject([{ count: 1 }]);
    expect((await get<AdminRaceLevelDetails>(admin, `/levels/${level.id}`)).levelReports).toHaveLength(5);
  });

  it("are about a level the player can see and didn't make, and say what it is when it's something else", async () => {
    const [maker, sara] = [await signUp('maker'), await signUp('sara')];
    const level = await makeLevel(maker, 'Plain road');
    const mine = await report(maker, level.id, {});
    expect([mine.status, mine.body?.error]).toEqual([409, 'own_level']);
    expect((await report(maker, level.id, {}, { 'accept-language': 'fa' })).body?.message).toMatch(/مرحله‌ی خودت/);
    expect((await report(sara, level.id, { reason: 'rude' })).status).toBe(400);
    expect((await report(sara, level.id, { reason: 'other', message: ' ab ' })).status).toBe(400);
    expect((await report(sara, level.id, { reason: 'other' }, { 'accept-language': 'fa' })).body?.message).toMatch(/چه چیزی نامناسب است/);
    expect((await report(sara, level.id, { reason: 'other', message: 'x'.repeat(LEVEL_REPORT_MAX + 1) })).status).toBe(400);
    expect((await report(sara, 'u99', {})).status).toBe(404);
    expect((await report(sara, 'tehran', {})).status).toBe(404);
    expect(mem.levelReports).toEqual([]);

    // Hidden, only those who opened it still see it; removed, nobody does.
    await save(sara, { bank: 100 });
    await unlock(sara, level);
    await edit(maker, level.id, { status: 'hidden' });
    expect((await report(undefined, level.id, {})).status).toBe(404);
    expect((await report(sara, level.id, {})).status).toBe(204);
    // A banned player's levels aren't seen by anyone, so there's nothing to look at.
    const admin = await adminToken();
    expect((await checks(admin)).open.reported).toBe(1);
    mem.users.find((u) => u.username === 'maker')!.banned = 1;
    expect(await checks(admin)).toMatchObject({ open: { waiting: 0, reported: 0 }, reported: [] });
    expect((await report(sara, level.id, {})).status).toBe(404);
  });

  it('ten an hour at most, guests by their connection', async () => {
    const [maker, sara] = [await signUp('maker'), await signUp('sara')];
    const level = await makeLevel(maker, 'Plain road');
    for (const who of [sara, undefined]) {
      for (let i = 0; i < LEVEL_REPORTS_PER_HOUR; i++) expect((await report(who, level.id, {})).status).toBe(204);
      expect((await report(who, level.id, {})).status).toBe(429);
    }
  });

  it('outlive the account they came from', async () => {
    const [maker, sara] = [await signUp('maker'), await signUp('sara')];
    const level = await makeLevel(maker, 'Plain road');
    await report(sara, level.id, {});
    mem.levelReports[0].user_id = null;
    const admin = await adminToken();
    expect((await checks(admin)).reported).toMatchObject([{ level: { id: level.id }, reports: [{ user: null, reason: 'name' }] }]);
  });
});

describe("the vehicles' page", () => {
  it('counts the plays of every vehicle, who owns it and who has it picked', async () => {
    const [ali, sara] = [await signUp('ali'), await signUp('sara')];
    const bike = CARS.find((c) => c.body.kind === 'bike')!;
    const first = freshProgress().selected;
    await save(ali, { owned: [first, bike.cls.id], selected: bike.cls.id });
    await save(sara, {});
    await drive(ali, 'tehran', 500, bike.cls.id);
    await drive(ali, 'tehran', 600, bike.cls.id);
    await drive(sara, 'tehran', 400, first);
    const admin = await adminToken();
    const all = (await get<AdminRaceVehiclesResponse>(admin, '/vehicles')).vehicles;
    expect(all.map((v) => v.id)).toEqual(CARS.map((c) => c.cls.id));
    const by = (list: AdminRaceVehicle[], id: string) => list.find((v) => v.id === id)!;
    expect(by(all, bike.cls.id)).toMatchObject({ kind: 'bike', plays: 2, players: 1, distance: 1100, seconds: 240, best: 600, owners: 1, picked: 1 });
    expect(by(all, first)).toMatchObject({ kind: 'car', plays: 1, players: 1, owners: 2, picked: 1 });
    expect(all.reduce((n, v) => n + v.plays, 0)).toBe(3);
    later(8 * DAY);
    await drive(sara, 'tehran', 400, first);
    const week = (await get<AdminRaceVehiclesResponse>(await adminToken(), '/vehicles?period=7d')).vehicles;
    expect([by(week, bike.cls.id).plays, by(week, first).plays]).toEqual([0, 1]);
  });
});

describe("the players' pages", () => {
  it('lists the players with what they have done, in any order, and leaves out who never played Jaddeh', async () => {
    const [ali, sara] = [await signUp('ali'), await signUp('sara')];
    const guest = await signUp('from_tarkib', 'tarkib');
    await signUp('only_tarkib', 'tarkib');
    await makeLevel(sara, 'One road');
    await makeLevel(sara, 'Two roads');
    await save(ali, { bank: 700 });
    await drive(ali, 'tehran', 900);
    await drive(ali, 'tehran', 500);
    await drive(guest, 'tehran', 300);
    await call('POST', '/api/race/challenges', { username: 'sara', levelId: 'tehran' }, ali);
    mem.purchases.push(
      { id: 1, user_id: userId('ali'), store: 'bazaar', product_id: 'coins_3000', token_hash: 'a', purchase_token: 'a', order_id: 'B1', coins: 3000, created_at: clock },
      { id: 2, user_id: userId('sara'), store: 'test', product_id: 'coins_3000', token_hash: 'b', purchase_token: 'b', order_id: null, coins: 3000, created_at: clock },
    );
    const admin = await adminToken();
    const list = async (query: string) => await get<AdminRacePlayersResponse>(admin, `/players?${query}`);
    const names = async (query: string) => (await list(query)).players.map((p) => p.username);
    const all = await list('');
    expect(all.total).toBe(3);
    expect(all.players[0]).toMatchObject({
      username: 'ali',
      plays: 2,
      distance: 1400,
      levels: 0,
      coins: 700,
      coinsBought: 3000,
      challengesSent: 1,
      challengesReceived: 0,
      challengesWon: 0,
      banned: false,
    });
    expect(await names('')).toEqual(['ali', 'from_tarkib', 'sara']);
    expect(await names('sort=least_played')).toEqual(['sara', 'from_tarkib', 'ali']);
    expect(await names('sort=most_levels')).toEqual(['sara', 'ali', 'from_tarkib']);
    expect(await names('sort=newest')).toEqual(['from_tarkib', 'sara', 'ali']);
    expect(await names('filter=makers')).toEqual(['sara']);
    // Coins from the test store cost nothing.
    expect(await names('filter=buyers')).toEqual(['ali']);
    expect(await names('filter=challengers')).toEqual(['ali', 'sara']);
    expect(await names('filter=banned')).toEqual([]);
    expect(await names('search=SAR')).toEqual(['sara']);
    expect(await names(`search=${userId('from_tarkib')}`)).toEqual(['from_tarkib']);
    expect(await names('search=only_tarkib')).toEqual([]);
    expect(await names('limit=1&offset=1')).toEqual(['from_tarkib']);
    for (const filter of RACE_PLAYER_FILTERS) for (const sort of RACE_PLAYER_SORTS) await list(`filter=${filter}&sort=${sort}&search=a`);
  });

  it('shows everything one player has done', async () => {
    const [ali, sara] = [await signUp('ali'), await signUp('sara')];
    const theirs = await makeLevel(sara, 'Sara hill');
    const made = await makeLevel(ali, 'Ali road');
    await save(ali, { bank: 500 });
    await unlock(ali, theirs);
    await drive(ali, 'tehran', 900);
    await drive(ali, theirs.id, 400, CARS[2].cls.id);
    await drive(ali, theirs.id, 600, CARS[2].cls.id);
    await call('POST', `/api/race/levels/${theirs.id}/rate`, { stars: 5 }, ali);
    await call('POST', '/api/race/challenges', { username: 'sara', levelId: 'tehran' }, ali);
    await call('POST', '/api/race/purchases', { store: 'test', productId: 'coins_3000', purchaseToken: 'test-one' }, ali);
    await call('POST', '/api/race/reports', { levelId: null, carId: CARS[2].cls.id, message: 'It flies too far' }, ali);
    await save(sara, { bank: 200 });
    await unlock(sara, made);
    await drive(sara, made.id, 250);
    const admin = await adminToken();
    const d = await get<AdminRacePlayerDetails>(admin, `/players/${userId('ali')}`);
    expect(d.player).toMatchObject({ username: 'ali', plays: 3, distance: 1900, levels: 1, challengesSent: 1, coinsBought: 0 });
    expect(d.account).toMatchObject({ signupGame: 'jaddeh', email: null, phone: null, levelsBannedAt: null });
    expect(d.played).toMatchObject({ plays: 3, players: 1, distance: 1900, seconds: 360, best: 900 });
    expect(d.byLevel.map((l) => [l.id, l.name, l.plays])).toEqual([
      [theirs.id, 'Sara hill', 2],
      ['tehran', 'Tehran', 1],
    ]);
    expect(d.byVehicle.map((v) => [v.id, v.plays])).toEqual([
      [CARS[2].cls.id, 2],
      ['toyota-corolla-cross', 1],
    ]);
    expect(d.recent.map((r) => r.distance)).toEqual([600, 400, 900]);
    // The plays on a level they made are everyone's.
    expect(d.made).toMatchObject([{ id: made.id, plays: 1, players: 1, opened: 1, earned: 50 }]);
    expect(d.challenges).toMatchObject([{ challenger: { username: 'ali' }, opponent: { username: 'sara' }, target: 900, status: 'pending' }]);
    expect(d.opened).toMatchObject([{ level: { id: theirs.id, name: 'Sara hill' }, price: 100 }]);
    expect(d.ratings).toMatchObject([{ level: { id: theirs.id }, stars: 5 }]);
    expect(d.coinLog.map((c) => [c.kind, c.coins, c.level?.name ?? null])).toEqual([
      ['level_earning', 50, 'Ali road'],
      ['purchase', 3000, null],
      ['level_unlock', -100, 'Sara hill'],
      // (From before the server kept the coins: this test saves the way games did then.)
      ['carried', 500, null],
    ]);
    expect(d.reports).toMatchObject([{ message: 'It flies too far', level: null, vehicle: { id: CARS[2].cls.id } }]);
    expect(d.garage).toMatchObject({ picked: { id: freshProgress().selected }, level: { id: freshProgress().level } });
    expect(d.garage!.owned.map((c) => [c.id, c.upgrades])).toEqual([[freshProgress().selected, 0]]);

    // Someone who has only an account, and nobody.
    await signUp('new_one');
    expect(await get<AdminRacePlayerDetails>(admin, `/players/${userId('new_one')}`)).toMatchObject({
      player: { plays: 0, coins: 0 },
      garage: null,
      played: { plays: 0, players: 0 },
      made: [],
      recent: [],
      coinLog: [],
    });
    expect((await call('GET', '/api/admin/race/players/99', undefined, admin)).status).toBe(404);
  });

  it("counts a guest's run once they sign up, and says what the coins of a player came from and went on", async () => {
    const [starter, other] = [CARS[0], CARS[1]].map((c) => c.cls.id);
    const guestKey = '0123456789abcdef0123456789abcdef';
    const started = await call<RaceRunStarted>('POST', '/api/race/runs', { levelId: 'tehran', carId: starter, guestKey });
    later(120);
    const end = { distance: 900, coins: 200, bonus: 30, reason: 'fuel' as const };
    expect((await call('POST', `/api/race/runs/${started.body.runId}/finish`, { ...end, guestKey })).status).toBe(200);
    const nothing = await get<AdminRaceOverview>(await adminToken(), '/overview');
    expect(nothing).toMatchObject({ players: 0, active7d: 0, plays7d: 0, played: { plays: 0, players: 0 }, recent: [] });
    expect((await get<AdminRaceLevelDetails>(await adminToken(), '/levels/tehran')).endings.fuel).toBe(0);

    const ali = await signUp('ali');
    const bought = {
      ...freshProgress(),
      owned: [starter, other],
      levels: [...freshProgress().levels, 'tokyo'],
      upgrades: { [other]: { engine: 1 } },
      finishes: { [other]: ['chrome' as const] },
    };
    const run = { key: 'claim-key-1', runId: started.body.runId, guestKey, levelId: 'tehran', carId: starter, ...end, seconds: 110, continues: [300] };
    const sent = await call<RaceSaveResult>('PUT', '/api/race/save', { progress: bought, revision: 0, runs: [run], carried: [{ key: 'carried-key-1', coins: 60_000 }] }, ali);
    expect(sent.body.refused).toEqual([]);

    const admin = await adminToken();
    expect(await get<AdminRaceOverview>(admin, '/overview')).toMatchObject({ players: 1, active7d: 1, plays7d: 1, played: { plays: 1, players: 1, distance: 900 } });
    const d = await get<AdminRacePlayerDetails>(admin, `/players/${userId('ali')}`);
    // What a run brought is its coins and its stunts together.
    expect(d.recent).toMatchObject([{ level: { id: 'tehran' }, distance: 900, coins: 230 }]);
    const { cls } = getCar(other);
    const name = fullName(CARS[1]);
    expect(d.coinLog.map((c) => [c.kind, c.coins, c.level?.name ?? null, c.item])).toEqual([
      ['shop', -getFinish('chrome').price, null, `Chrome paint for the ${name}`],
      ['shop', -upgradeCost(cls, 0), null, `Engine 1 for the ${name}`],
      ['shop', -getLevel('tokyo').price, 'Tokyo', null],
      ['shop', -cls.price, null, name],
      ['carried', 60_000, null, null],
      ['continue', -continuePrice(300, 0), null, null],
      ['run', 230, null, null],
    ]);
    expect(d.player.coins).toBe(d.coinLog.reduce((n, c) => n + c.coins, 0));
    // And in the sums of all players' coins.
    const { moved } = await get<AdminPurchasesResponse>(admin, '/purchases');
    expect(moved.find((m) => m.kind === 'shop')).toMatchObject({ times: 4 });
    expect(moved.find((m) => m.kind === 'run')).toEqual({ kind: 'run', times: 1, coins: 230 });
  });
});

describe('the coins bought', () => {
  it('are listed per store, with who bought the most, and stay when an account goes', async () => {
    const [a, b] = [await signUp('buyer_a'), await signUp('buyer_b')];
    await call('POST', '/api/race/purchases', { store: 'test', productId: 'coins_3000', purchaseToken: 'test-one' }, a);
    await call('POST', '/api/race/purchases', { store: 'test', productId: 'coins_20000', purchaseToken: 'test-two', orderId: 'GPA.1' }, b);
    const admin = await adminToken();
    const list = await get<AdminPurchasesResponse>(admin, '/purchases');
    expect(list.total).toBe(2);
    expect(list.purchases.map((x) => [x.user?.username, x.productId, x.coins])).toEqual([
      ['buyer_b', 'coins_20000', 20000],
      ['buyer_a', 'coins_3000', 3000],
    ]);
    expect(list.stores).toEqual([{ store: 'test', purchases: 2, coins: 23000 }]);
    // Nobody paid for those.
    expect(list.bought).toEqual({ coins: 0, purchases: 0, buyers: 0 });
    expect(list.buyers).toEqual([]);
    expect((await get<AdminPurchasesResponse>(admin, '/purchases?store=bazaar')).total).toBe(0);
    const bought = (id: number, user: string, store: string, coins: number) =>
      mem.purchases.push({ id, user_id: userId(user), store, product_id: 'coins_3000', token_hash: `h${id}`, purchase_token: `t${id}`, order_id: null, coins, created_at: clock });
    bought(3, 'buyer_a', 'bazaar', 3000);
    bought(4, 'buyer_b', 'myket', 3000);
    bought(5, 'buyer_b', 'bazaar', 3000);
    const level = await makeLevel(a, 'Plain road');
    await unlock(b, level);
    const now = await get<AdminPurchasesResponse>(admin, '/purchases');
    expect(now.bought).toEqual({ coins: 9000, purchases: 3, buyers: 2 });
    expect(now.buyers.map((x) => [x.username, x.purchases, x.coins])).toEqual([
      ['buyer_b', 2, 6000],
      ['buyer_a', 1, 3000],
    ]);
    // Other ways coins moved in the accounts.
    expect(now.moved.sort((x, y) => x.coins - y.coins)).toEqual([
      { kind: 'level_unlock', times: 1, coins: -100 },
      { kind: 'level_earning', times: 1, coins: 50 },
    ]);
    mem.purchases[0].user_id = null;
    expect((await get<AdminPurchasesResponse>(admin, '/purchases?store=test&limit=1&offset=1')).purchases).toEqual([
      expect.objectContaining({ user: null, productId: 'coins_3000' }),
    ]);
  });
});

describe('bug reports', () => {
  const report = (token: string | undefined, body: Record<string, unknown>, headers?: Record<string, string>) =>
    call<RaceReportSent & Failed>('POST', '/api/race/reports', body, token, headers);
  const list = (admin: string, query = '') => get<AdminRaceReportsResponse>(admin, `/reports${query}`);
  const reply = (admin: string, id: number, answer: unknown) => call<{ report: AdminRaceReport } & Failed>('POST', `/api/admin/race/reports/${id}/answer`, { answer }, admin);
  const PHONE = 'Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36';

  it('come from the game with a level and a vehicle, and the answer goes back as a notification', async () => {
    const [ali, maker] = [await signUp('ali'), await signUp('maker')];
    const level = await makeLevel(maker, 'Plain road');
    const sent = await report(
      ali,
      { levelId: level.id, carId: 'toyota-corolla-cross', message: '  The wheels go\r\nthrough the road\u0007 ' },
      { 'user-agent': PHONE, origin: 'https://localhost', 'accept-language': 'fa' },
    );
    expect(sent.status).toBe(201);
    const other = await report(ali, { levelId: 'tehran', carId: null, message: 'No sound at all' });
    const admin = await adminToken();
    expect((await call('GET', '/api/admin/race/reports', undefined, ali)).status).toBe(401);

    const open = await list(admin);
    expect(open).toMatchObject({ total: 2, open: 2 });
    expect(open.reports.map((r) => r.id)).toEqual([other.body.id, sent.body.id]);
    expect(open.reports[1]).toEqual({
      id: sent.body.id,
      user: { id: userId('ali'), username: 'ali', banned: false },
      level: { id: level.id, name: 'Plain road' },
      vehicle: { id: 'toyota-corolla-cross', name: 'Toyota Corolla Cross Hybrid' },
      message: 'The wheels go\nthrough the road',
      lang: 'fa',
      device: 'Android app · Android 14 · SM-A546E · WebView 131',
      status: 'open',
      answer: null,
      answeredAt: null,
      answeredBy: null,
      createdAt: clock.toISOString(),
    });
    expect(await get<AdminRaceReportsOpen>(admin, '/reports/open')).toEqual({ open: 2 });

    later(3600);
    expect((await notes(ali)).notifications).toEqual([]);
    const answered = await reply(admin, sent.body.id, ' Thank you, it is fixed.\nUpdate the game. ');
    expect(answered.status).toBe(200);
    expect(answered.body.report).toMatchObject({ status: 'answered', answer: 'Thank you, it is fixed.\nUpdate the game.', answeredAt: clock.toISOString(), answeredBy: 'boss' });
    expect(await notes(ali)).toMatchObject({
      unread: 1,
      notifications: [
        {
          kind: 'report_answered',
          actor: null,
          levelId: level.id,
          level: { name: 'Plain road' },
          report: { id: sent.body.id, carId: 'toyota-corolla-cross', message: 'The wheels go\nthrough the road', answer: 'Thank you, it is fixed.\nUpdate the game.' },
          read: false,
        },
      ],
    });
    expect((await notes(maker)).notifications).toEqual([]);
    expect(await list(admin, '?status=open')).toMatchObject({ total: 1, open: 1, reports: [{ id: other.body.id }] });
    expect(await list(admin, '?status=answered')).toMatchObject({ total: 1, open: 1, reports: [{ id: sent.body.id }] });

    // Another answer takes the place of the first, and is news again.
    const { body: read } = await call<RaceNotificationsUnread>('POST', '/api/race/notifications/read', { upTo: (await notes(ali)).notifications[0].id, reports: true }, ali);
    expect(read.unread).toBe(0);
    await reply(admin, sent.body.id, 'It is in version 2.');
    expect(await notes(ali)).toMatchObject({ unread: 1, notifications: [{ report: { answer: 'It is in version 2.' }, read: false }] });
    // Answers have to say something, and fit.
    expect((await reply(admin, sent.body.id, '   ')).status).toBe(400);
    expect((await reply(admin, sent.body.id, 'x'.repeat(MAX_REPORT_ANSWER + 1))).status).toBe(400);
    expect((await reply(admin, 99, 'Hello')).status).toBe(404);
  });

  it("stay out of sight in games from before them, which don't know what they are", async () => {
    const [ali, sara] = [await signUp('ali'), await signUp('sara')];
    await drive(sara, 'tehran', 900);
    const sent = await report(ali, { levelId: null, carId: null, message: 'No sound at all' });
    await call<RaceChallenge>('POST', '/api/race/challenges', { username: 'ali', levelId: 'tehran' }, sara);
    const admin = await adminToken();
    await reply(admin, sent.body.id, 'Turn the sound on.');
    const old = await notes(ali, false);
    expect([old.unread, old.notifications.map((n) => n.kind)]).toEqual([1, ['challenge_received']]);
    const both = await notes(ali);
    expect([both.unread, both.notifications.map((n) => n.kind)]).toEqual([2, ['report_answered', 'challenge_received']]);
    // An old game reads what it showed: the answer still waits.
    const { body: read } = await call<RaceNotificationsUnread>('POST', '/api/race/notifications/read', { upTo: both.notifications[0].id }, ali);
    expect(read.unread).toBe(0);
    expect((await notes(ali)).unread).toBe(1);
  });

  it("are sent as an alert to browsers with alerts on, in the player's language", async () => {
    const ali = await signUp('ali');
    const sent = await report(ali, { levelId: null, carId: null, message: 'No sound at all' });
    const admin = await adminToken();
    mem.pushSubscriptions.push({
      id: 1,
      user_id: userId('ali'),
      game: 'jaddeh',
      endpoint: 'https://push.example.com/1',
      p256dh: 'p',
      auth: 'a',
      lang: 'fa',
      created_at: clock,
    } as (typeof mem.pushSubscriptions)[number]);
    await reply(admin, sent.body.id, 'صدا را روشن کن.\nبعد دوباره امتحان کن.');
    const out: PushMessage[] = [];
    const pusher = new Pusher(
      mem.db,
      async (_to, message) => {
        out.push(JSON.parse(message) as PushMessage);
        return 'sent';
      },
      () => clock,
    );
    expect(await pusher.drain()).toBe(1);
    expect(out).toMatchObject([{ tag: `report-${sent.body.id}`, lang: 'fa', dir: 'rtl' }]);
    expect(out[0].body).toContain('صدا را روشن کن. بعد دوباره امتحان کن.');
  });

  it('can be put away without an answer, and taken out again', async () => {
    const ali = await signUp('ali');
    const sent = await report(ali, { levelId: null, carId: null, message: 'asdf asdf' });
    const admin = await adminToken();
    const mark = (status: string) => call<{ report: AdminRaceReport } & Failed>('PUT', `/api/admin/race/reports/${sent.body.id}`, { status }, admin);
    expect((await mark('closed')).body.report.status).toBe('closed');
    expect(await list(admin)).toMatchObject({ total: 1, open: 0 });
    expect((await list(admin, '?status=closed')).total).toBe(1);
    expect((await notes(ali)).notifications).toEqual([]);
    expect((await mark('open')).body.report.status).toBe('open');
    expect((await mark('answered')).status).toBe(400);
    await reply(admin, sent.body.id, 'What do you mean?');
    expect((await mark('closed')).body.error).toBe('report_answered');
  });

  it('need an account, a few words, and a level and vehicle of the game; ten an hour at most', async () => {
    const ali = await signUp('ali');
    const ok = { levelId: 'tehran', carId: 'toyota-corolla-cross', message: 'Something is wrong' };
    expect((await report(undefined, ok)).status).toBe(401);
    expect((await report(ali, { ...ok, message: ' ab ' })).status).toBe(400);
    expect((await report(ali, { ...ok, message: 7 })).status).toBe(400);
    expect((await report(ali, { ...ok, message: 'x'.repeat(REPORT_MAX + 1) })).status).toBe(400);
    expect((await report(ali, { ...ok, message: 'x'.repeat(REPORT_MAX + 1) }, { 'accept-language': 'fa' })).body.message).toMatch(/۱۰۰۰/);
    expect((await report(ali, { ...ok, levelId: 'atlantis' })).status).toBe(404);
    expect((await report(ali, { ...ok, levelId: 'u5' })).status).toBe(404);
    expect((await report(ali, { ...ok, carId: 'batmobile' })).status).toBe(400);
    expect(mem.reports).toEqual([]);
    reportLimits.sends.clear();
    for (let i = 0; i < REPORTS_PER_HOUR; i++) expect((await report(ali, ok)).status).toBe(201);
    expect((await report(ali, ok)).status).toBe(429);
  });

  it('say which phone or browser they came from', () => {
    expect(deviceName(`app ${PHONE}`)).toBe('Android app · Android 14 · SM-A546E · WebView 131');
    expect(deviceName(PHONE.replace('app ', ''))).toBe('Chrome 131 · Android 14 · SM-A546E');
    expect(deviceName('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36')).toBe('Chrome 131 · Android 10');
    expect(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0')).toBe('Edge 131 · Windows');
    expect(deviceName('Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0')).toBe('Firefox 133 · Linux');
    expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1')).toBe(
      'Safari 17 · iOS 17.5',
    );
    expect(deviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15')).toBe('Safari 17 · Mac');
    expect(deviceName('')).toBe('Unknown device');
  });
});

describe('the overview', () => {
  it('sums it all up, day by day in Iran', async () => {
    const [ali, sara] = [await signUp('ali'), await signUp('sara')];
    await signUp('only_tarkib', 'tarkib');
    const [a, b, c] = [await makeLevel(sara, 'One road'), await makeLevel(sara, 'Two roads'), await makeLevel(sara, 'Three roads')];
    const [d] = [await newLevel(sara, 'Four roads'), await newLevel(sara, 'Five roads')];
    await drive(ali, 'tehran', 900);
    await drive(ali, 'tehran', 500);
    // 20:31 UTC is past midnight in Iran.
    clock = new Date('2026-12-20T20:31:00.000Z');
    await drive(sara, 'rasht', 400);
    await call('POST', '/api/race/challenges', { username: 'sara', levelId: 'tehran' }, ali);
    await call('POST', '/api/race/reports', { levelId: null, carId: null, message: 'No sound at all' }, ali);
    await call('PUT', `/api/race/levels/${a.id}`, { status: 'hidden' }, sara);
    const admin = await adminToken();
    await call('PUT', `/api/admin/race/levels/${b.id}`, { status: 'hidden' }, admin);
    await call('PUT', `/api/admin/race/levels/${c.id}`, { status: 'removed' }, admin);
    await call('PUT', `/api/admin/race/levels/${d.id}`, { status: 'hidden' }, admin);
    const o = await get<AdminRaceOverview>(admin, '/overview');
    expect(o).toMatchObject({
      players: 2,
      newPlayers7d: 2,
      active7d: 2,
      plays7d: 3,
      played: { plays: 3, players: 2, distance: 1800, best: 900 },
      levels: { made: 5, pending: 1, published: 0, hidden: 1, unpublished: 1, refused: 1, removed: 1 },
      checks: { waiting: 1, reported: 0 },
      challenges: { sent: 1, going: 1 },
      bought: { coins: 0, purchases: 0, buyers: 0 },
      openReports: 1,
    });
    expect(o.days).toHaveLength(30);
    expect(o.days.slice(-3)).toEqual([
      { day: '2026-12-19', plays: 0, players: 0 },
      { day: '2026-12-20', plays: 2, players: 1 },
      { day: '2026-12-21', plays: 1, players: 1 },
    ]);
    expect(o.topLevels.map((l) => [l.name, l.plays])).toEqual([
      ['Tehran', 2],
      ['Rasht', 1],
    ]);
    expect(o.topVehicles.map((v) => [v.id, v.plays])).toEqual([['toyota-corolla-cross', 3]]);
    expect(o.recent.map((r) => r.distance)).toEqual([400, 500, 900]);
    // A week later nobody is active.
    later(8 * DAY);
    expect(await get<AdminRaceOverview>(await adminToken(), '/overview')).toMatchObject({ newPlayers7d: 0, active7d: 0, plays7d: 0, played: { plays: 3 } });
  });

  it('counts days that turn over at midnight in Iran', () => {
    expect(iranDays(new Date('2026-12-31T20:29:59.000Z'), 2)).toEqual(['2026-12-30', '2026-12-31']);
    expect(iranDays(new Date('2026-12-31T20:30:00.000Z'), 2)).toEqual(['2026-12-31', '2027-01-01']);
  });
});

describe("the server's log", () => {
  it('has the numbers of players and their levels, never the names: it outlives accounts', async () => {
    const [zoya, kaveh] = [await signUp('zoya_1367'), await signUp('kaveh_rider')];
    const [z, k] = [userId('zoya_1367'), userId('kaveh_rider')];
    const admin = await adminToken();
    const level = await newLevel(zoya, 'Zoya valley');
    await change(admin, level.id, { status: 'published' });
    await change(admin, level.id, { name: 'Green valley' });
    for (const who of [kaveh, undefined]) await call('POST', `/api/race/levels/${level.id}/report`, { reason: 'name', message: '' }, who);
    await call('POST', `/api/admin/race/levels/${level.id}/reports/close`, undefined, admin);
    await drive(zoya, 'tehran', 900);
    await call('POST', '/api/race/challenges', { username: 'kaveh_rider', levelId: 'tehran' }, zoya);
    await call('POST', '/api/race/reports', { levelId: null, carId: null, message: 'No sound at all' }, kaveh);
    await call('POST', '/api/race/purchases', { store: 'test', productId: 'coins_3000', purchaseToken: 'test-log' }, kaveh);
    await call('POST', `/api/admin/race/players/${z}/levels-ban`, undefined, admin);
    await call('POST', `/api/admin/race/players/${z}/levels-unban`, undefined, admin);
    expect(logged).toEqual([
      `Road Atlas level ${level.id} made by user ${z}: it waits for approval`,
      `Jaddeh level ${level.id} is now approved (by boss)`,
      `Jaddeh level ${level.id} has a new name (by boss)`,
      `Jaddeh level ${level.id} reported (name) by user ${k}`,
      `Jaddeh level ${level.id} reported (name) by a guest`,
      `Jaddeh level ${level.id} stays as it is: the reports about it are closed (by boss)`,
      `Road Atlas challenge 1: user ${z} dares user ${k} to beat 900 m on tehran`,
      `Jaddeh bug report 1 from user ${k}`,
      `Coins bought: 3000 (coins_3000) by user ${k} in test`,
      `User ${z} may not make Jaddeh levels any more (by boss)`,
      `User ${z} may make Jaddeh levels again (by boss)`,
    ]);
  });
});
