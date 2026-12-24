/**
 * Jaddeh's coins are the server's (race-coins.ts): a save's own coin number never counts. The server counts the runs a
 * save brings (once each, capped by their road and time, those it didn't see within the allowances) and charges what it
 * bought. Offline play, two devices, a guest joining an account and games from before this still work.
 */
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '@game/content/defaults';
import type { AuthResponse } from '@game/content/types';
import { CARS, getCar } from '@race/game/car/carData';
import { upgradeCost } from '@race/game/car/upgrades';
import { continuePrice } from '@race/game/continues';
import { getLevel } from '@race/game/levels';
import { DEFAULT_SETTINGS, trackFor } from '@race/game/userLevels';
import { freshProgress, mergeSave } from '@race/net/progress';
import type {
  RaceCarryClaim,
  RaceLevelInfo,
  RacePerks,
  RaceProgress,
  RaceRunClaim,
  RaceRunResult,
  RaceRunStarted,
  RaceSaveConflict,
  RaceSaveResponse,
  RaceSaveResult,
} from '@race/net/types';
import { bonusCap, CARRIED_ALLOWANCE, CARRIED_UNTIL, coinCap, OFFLINE_ALLOWANCE, runValue } from '@race/net/wallet';
import { createApp } from '../src/app';
import { loadConfig } from '../src/config';
import { ContentCache } from '../src/content';
import { silentLogger } from '../src/log';
import { ADMIN_TEST_COINS, maxRunDistance } from '../src/race';
import { adminLimits } from '../src/routes/admin';
import { limits } from '../src/routes/public';
import { raceLimits } from '../src/routes/race';
import { challengeLimits } from '../src/routes/race-challenges';
import { levelLimits } from '../src/routes/race-levels';
import { hashPassword, hashToken } from '../src/security';
import { rowsFrom } from './helpers';
import { memoryDb } from './memorydb';

const config = loadConfig({ GAME_DIR: '/nonexistent', RACE_DIR: '/nonexistent', ADMIN_DIR: '/nonexistent', UPLOAD_DIR: '/tmp/race-coins-test-uploads' });
const START = '2026-12-25T12:00:00.000Z';
let mem = memoryDb();
let clock = new Date(START);
let base = '';
let close: () => Promise<void>;

const STARTER = 'toyota-corolla-cross';
const PRIDE = 'saipa-pride-111';
const TIBA = 'saipa-tiba';
const PEUGEOT = 'peugeot-206';
const price = (car: string) => getCar(car).cls.price;
const engineStep = (car: string, level: number) => upgradeCost(getCar(car).cls, level);
const ALPS = getLevel('alps').track;
const DAY = 24 * 3600;
const WEEK = 7 * DAY;

beforeAll(async () => {
  const content = new ContentCache(async () => rowsFrom(DEFAULT_CONTENT));
  // The app reads `mem.db` on every request, so each test gets fresh tables.
  const db = new Proxy({} as typeof mem.db, {
    get: (_t, key) => {
      const v = (mem.db as unknown as Record<string | symbol, unknown>)[key];
      return typeof v === 'function' ? v.bind(mem.db) : v;
    },
  });
  const app = createApp({ db, config, content, log: silentLogger, now: () => clock });
  const server = app.listen(0);
  await new Promise<void>((r) => server.once('listening', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => new Promise((r) => server.close(() => r()));
});

afterAll(() => close());

beforeEach(() => {
  mem = memoryDb();
  clock = new Date(START);
  for (const l of [limits, raceLimits, adminLimits, levelLimits, challengeLimits].flatMap((x) => Object.values(x))) l.clear();
});

const later = (seconds: number) => {
  clock = new Date(clock.getTime() + seconds * 1000);
};

async function call<T = Record<string, unknown>>(method: string, url: string, body?: unknown, token?: string, cookie?: string): Promise<{ status: number; body: T }> {
  const res = await fetch(base + url, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as T };
}

async function signUp(username: string): Promise<string> {
  const res = await call<AuthResponse>('POST', '/api/auth/register', { username, password: 'first-pass-1', game: 'jaddeh' });
  expect(res.status).toBe(201);
  return res.body.token;
}

const userIdOf = (token: string) => mem.sessions.find((s) => s.token_hash === hashToken(token))!.subject_id;

/** Coins put on the server's copy the way the server's own changes do (coins bought, a gift from an admin). */
function setCoins(token: string, bank: number): void {
  const id = userIdOf(token);
  const save = mem.saves.get(id);
  const progress = { ...(save ? (JSON.parse(save.progress) as RaceProgress) : freshProgress()), bank };
  mem.saves.set(id, { progress: JSON.stringify(progress), revision: (save?.revision ?? 0) + 1, updated_at: clock });
}

const getSave = async (token: string) => (await call<RaceSaveResponse>('GET', '/api/race/save', undefined, token)).body;
const bankOf = async (token: string) => (await getSave(token)).progress?.bank ?? 0;

function put(token: string, progress: RaceProgress, revision: number, runs: RaceRunClaim[] = [], carried: RaceCarryClaim[] = []) {
  return call<RaceSaveResult & RaceSaveConflict>('PUT', '/api/race/save', { progress, revision, runs, carried }, token);
}

let keys = 0;
/** A run the way a device banks it; offline unless it has a runId. */
const claim = (patch: Partial<RaceRunClaim> = {}): RaceRunClaim => ({
  key: `claim-key-${++keys}`,
  levelId: 'alps',
  carId: STARTER,
  distance: 1000,
  coins: 300,
  bonus: 50,
  reason: 'fuel',
  seconds: 100,
  ...patch,
});
/** A long run full of stunts, worth 20,000. */
const longRun = () => claim({ distance: 6000, coins: 2000, bonus: 18_000, seconds: 900 });

const GUEST = '0123456789abcdef0123456789abcdef';
const OTHER_GUEST = 'ffffffffffffffffffffffffffffffff';

async function openRun(levelId: string, auth: { token?: string; guestKey?: string }, carId = STARTER): Promise<number> {
  const res = await call<RaceRunStarted>('POST', '/api/race/runs', { levelId, carId, ...(auth.guestKey ? { guestKey: auth.guestKey } : {}) }, auth.token);
  expect(res.status).toBe(201);
  return res.body.runId;
}

const finish = (runId: number, body: Record<string, unknown>, token?: string) => call<RaceRunResult & { error?: string }>('POST', `/api/race/runs/${runId}/finish`, body, token);

/** Every change to a player's coins: why, and how many. */
const changes = (token: string) => mem.wallet.filter((w) => w.user_id === userIdOf(token)).map((w) => [w.kind, w.delta]);
/** Coins the player got (or lost) for these reasons. */
const total = (token: string, ...kinds: string[]) => mem.wallet.filter((w) => w.user_id === userIdOf(token) && kinds.includes(w.kind)).reduce((n, w) => n + w.delta, 0);

describe('a tampered save', () => {
  it("can't raise its own coins", async () => {
    const kim = await signUp('kim');
    const res = await put(kim, { ...freshProgress(), bank: 99_999_999 }, 0);
    expect(res.status).toBe(200);
    expect(res.body.progress?.bank).toBe(0);
    expect(await bankOf(kim)).toBe(0);
    setCoins(kim, 500);
    expect((await put(kim, { ...freshProgress(), bank: 99_999_999 }, 2)).body.progress?.bank).toBe(500);
    // Nor lower them: a device that shows fewer doesn't take any away.
    expect((await put(kim, { ...freshProgress(), bank: 0 }, 3)).body.progress?.bank).toBe(500);
    expect(mem.wallet).toEqual([]);
  });

  it("can't bring cars and upgrades the coins don't pay for: they're refused and left out", async () => {
    const kim = await signUp('kim');
    setCoins(kim, price(PRIDE) + engineStep(STARTER, 0));
    const wish = { ...freshProgress(), bank: 1_000_000, owned: [STARTER, PRIDE, PEUGEOT], selected: PEUGEOT, upgrades: { [STARTER]: { engine: 2 } } };
    const res = await put(kim, wish, 1);
    expect(res.status).toBe(200);
    // Cars first, the cheapest first: the Pride fits, the Peugeot doesn't; then the first engine step fits.
    expect(res.body.refused).toEqual([
      { kind: 'car', car: PEUGEOT, price: price(PEUGEOT) },
      { kind: 'upgrade', car: STARTER, upgrade: 'engine', level: 2, price: engineStep(STARTER, 1) },
    ]);
    expect(res.body.progress).toMatchObject({ bank: 0, owned: [STARTER, PRIDE], selected: STARTER, upgrades: { [STARTER]: { engine: 1 } } });
    expect(mem.wallet.map((w) => [w.kind, w.delta, w.ref])).toEqual([
      ['shop', -price(PRIDE), `car:${PRIDE}`],
      ['shop', -engineStep(STARTER, 0), `upgrade:${STARTER}:engine:1`],
    ]);
    // Sending the same wish again charges nothing twice and still can't get the rest.
    const again = await put(kim, wish, 2);
    expect(again.body.progress).toMatchObject({ bank: 0, owned: [STARTER, PRIDE] });
    expect(mem.wallet).toHaveLength(2);
  });

  it("can't sell anything back, nor lose it", async () => {
    const kim = await signUp('kim');
    setCoins(kim, price(PRIDE));
    await put(kim, { ...freshProgress(), owned: [STARTER, PRIDE], levelBest: { alps: 500 } }, 1);
    const res = await put(kim, freshProgress(), 2);
    expect(res.body.progress).toMatchObject({ bank: 0, owned: [STARTER, PRIDE], levelBest: { alps: 500 } });
  });

  it('gets a run counted for no more than its road holds, and only once', async () => {
    const kim = await signUp('kim');
    const runId = await openRun('alps', { token: kim });
    later(120);
    expect((await finish(runId, { distance: 900, coins: 40, bonus: 0, reason: 'fuel' }, kim)).status).toBe(200);
    const greedy = claim({ runId, distance: 900, coins: 5_000_000, bonus: 5_000_000, seconds: 120 });
    const most = coinCap(ALPS, 900) + bonusCap(120, 900);
    const res = await put(kim, freshProgress(), 0, [greedy]);
    expect(res.body).toMatchObject({ settled: [greedy.key], waiting: [], progress: { bank: most } });
    expect(changes(kim)).toEqual([['run', most]]);

    // The same claim again, or the same run under another key: nothing more.
    const other = claim({ runId, distance: 900, coins: 500, seconds: 120 });
    const again = await put(kim, freshProgress(), 1, [greedy, other]);
    expect(again.body).toMatchObject({ settled: [greedy.key, other.key], waiting: [], progress: { bank: most } });
    expect(changes(kim)).toHaveLength(1);
  });

  it("gets nothing for a distance the run's time doesn't allow, on the server's clock or its own", async () => {
    const kim = await signUp('kim');
    const runId = await openRun('alps', { token: kim });
    later(20);
    const tooFar = Math.ceil(maxRunDistance(STARTER, 20)) + 50;
    expect((await finish(runId, { distance: tooFar, coins: 300, bonus: 0, reason: 'fuel' }, kim)).status).toBe(422);
    expect(mem.runs[0].status).toBe('rejected');
    const res = await put(kim, freshProgress(), 0, [claim({ runId, distance: tooFar, seconds: 20 }), claim({ distance: 100_000, seconds: 60 })]);
    expect(res.body.settled).toHaveLength(2);
    expect(res.body.progress?.bank).toBe(0);
    // One that says it took longer than the server saw is a run the server didn't see: it counts in the allowance only.
    const longer = await put(kim, freshProgress(), 1, [claim({ runId, distance: 3000, coins: 300, bonus: 0, seconds: 3600 })]);
    expect(longer.body.progress?.bank).toBe(300);
    expect(changes(kim)).toEqual([['offline_run', 300]]);
    expect(mem.bests).toEqual([]);
  });

  it("can't count someone else's run as its own, nor make up runs beyond the offline allowance", async () => {
    const kim = await signUp('kim');
    const ana = await signUp('ana');
    const anasRun = await openRun('alps', { token: ana });
    later(1000);
    const stolen = { ...longRun(), runId: anasRun };
    const madeUp = Array.from({ length: 9 }, longRun);
    const res = await put(kim, freshProgress(), 0, [stolen, ...madeUp]);
    expect(res.body.progress?.bank).toBe(OFFLINE_ALLOWANCE);
    expect(changes(kim).every(([kind]) => kind === 'offline_run')).toBe(true);
    // Ana's run is still hers to count.
    expect(mem.runs[0]).toMatchObject({ user_id: userIdOf(ana), status: 'started' });
    // Each is worth 20,000: three fit, the fourth counts in part and waits with the rest.
    expect(res.body.settled).toEqual([stolen, ...madeUp].slice(0, 3).map((c) => c.key));
    expect(res.body.waiting).toEqual([{ key: madeUp[2].key, left: 10_000 }, ...madeUp.slice(3).map((c) => ({ key: c.key, left: 20_000 }))]);
  });

  it('is refused when it is not one', async () => {
    const kim = await signUp('kim');
    const bad: [RaceRunClaim[], RaceCarryClaim[]?][] = [
      [Array.from({ length: 101 }, () => claim())],
      [[claim({ key: 'no spaces allowed' })]],
      [[claim({ coins: -5 })]],
      [[claim({ seconds: Number.NaN })]],
      [[claim({ reason: 'bored' as 'fuel' })]],
      [[claim({ guestKey: 'not-hex' })]],
      [[claim({ continues: Array.from({ length: 21 }, () => 100) })]],
      [[], [{ key: 'carried-key-1', coins: 1.5 }]],
    ];
    for (const [runs, carried] of bad) expect((await put(kim, freshProgress(), 0, runs, carried)).status, JSON.stringify([runs[0], carried])).toBe(400);
    expect(mem.saves.size).toBe(0);
    // A level or vehicle this server doesn't know is worth nothing, but doesn't stop the save.
    const odd = [claim({ levelId: 'moon' }), claim({ carId: 'rocket' }), claim({ levelId: 'u99' })];
    const res = await put(kim, freshProgress(), 0, odd);
    expect(res.body).toMatchObject({ settled: odd.map((c) => c.key), progress: { bank: 0 } });
  });
});

describe('offline play that syncs later', () => {
  it('counts the runs played offline and charges what was bought, in one save', async () => {
    const kim = await signUp('kim');
    const runs = [claim(), claim(), claim({ levelId: 'tokyo', distance: 600, coins: 200, bonus: 0, seconds: 80 })];
    const value = runValue(ALPS, 1000, 100, 300, 50) * 2 + runValue(getLevel('tokyo').track, 600, 80, 200, 0);
    expect(value).toBeGreaterThan(price(TIBA));
    const res = await put(kim, { ...freshProgress(), owned: [STARTER, TIBA], selected: TIBA, bank: value - price(TIBA) }, 0, runs);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ settled: runs.map((r) => r.key), waiting: [], refused: [] });
    expect(res.body.progress).toMatchObject({ bank: value - price(TIBA), owned: [STARTER, TIBA], selected: TIBA });
    expect(changes(kim).map(([kind]) => kind)).toEqual(['offline_run', 'offline_run', 'offline_run', 'shop']);
  });

  it('counts what waited for the allowance a week later', async () => {
    const kim = await signUp('kim');
    const runs = Array.from({ length: 4 }, longRun);
    const first = await put(kim, freshProgress(), 0, runs);
    expect(first.body.progress?.bank).toBe(OFFLINE_ALLOWANCE);
    expect(first.body.settled).toEqual(runs.slice(0, 3).map((r) => r.key));
    // Sent again the same week: nothing more yet, and nothing lost.
    later(3 * DAY);
    const sameWeek = await put(kim, freshProgress(), 1, runs.slice(3));
    expect(sameWeek.body).toMatchObject({ settled: [], waiting: [{ key: runs[3].key, left: 10_000 }], progress: { bank: OFFLINE_ALLOWANCE } });
    // A week after the first coins were counted, the rest of the fourth run counts.
    later(4 * DAY + 1);
    const nextWeek = await put(kim, freshProgress(), 2, runs.slice(3));
    expect(nextWeek.body).toMatchObject({ settled: [runs[3].key], waiting: [], progress: { bank: 80_000 } });
    expect((await put(kim, freshProgress(), 3, runs)).body.progress?.bank).toBe(80_000);
  });

  it('finishes a run the server opened whose finish never came, and counts it in full; the late finish gets the same answer', async () => {
    const kim = await signUp('kim');
    const runId = await openRun('alps', { token: kim });
    later(150);
    const run = claim({ runId, distance: 1000, coins: 300, bonus: 50, seconds: 140 });
    const res = await put(kim, freshProgress(), 0, [run]);
    expect(res.body.progress?.bank).toBe(350);
    expect(changes(kim)).toEqual([['run', 350]]);
    expect(mem.runs[0]).toMatchObject({ status: 'finished', distance: 1000, coins: 300, bonus: 50, credit: null });
    // It's on the leaderboard, as if its finish had come.
    expect(mem.bests).toMatchObject([{ user_id: userIdOf(kim), level_id: 'alps', distance: 1000 }]);
    const late = await finish(runId, { distance: 1000, coins: 300, bonus: 50, reason: 'fuel' }, kim);
    expect(late.status).toBe(200);
    expect(late.body).toEqual({ best: 1000, newBest: true, rank: 1 });
    // One that says something else came too late.
    expect((await finish(runId, { distance: 1400, coins: 300, bonus: 50, reason: 'fuel' }, kim)).body.error).toBe('run_finished');
  });

  it('answers a finish that meets itself, or the save with the same run, as if it came alone', async () => {
    const kim = await signUp('kim');
    const run = { distance: 1000, coins: 300, bonus: 50, reason: 'fuel' };
    const answer = { best: 1000, newBest: true, rank: 1 };
    const [one, two] = [await openRun('alps', { token: kim }), await openRun('tehran', { token: kim })];
    later(150);
    mem.db.ioDelay = 3;
    const twice = await Promise.all([finish(one, run, kim), finish(one, run, kim)]);
    expect(twice.map((r) => [r.status, r.body])).toEqual([
      [200, answer],
      [200, answer],
    ]);
    const [saved, finished] = await Promise.all([put(kim, freshProgress(), 0, [claim({ runId: two, levelId: 'tehran', seconds: 140 })]), finish(two, run, kim)]);
    expect([saved.status, finished.status, finished.body]).toEqual([200, 200, answer]);
    expect(changes(kim)).toEqual([['run', 350]]);
    expect(mem.bests.map((b) => [b.level_id, b.distance, b.run_id])).toEqual([
      ['alps', 1000, one],
      ['tehran', 1000, two],
    ]);
  });

  it('tells the players a run went past, though only the save brought it', async () => {
    const [ana, kim] = [await signUp('ana'), await signUp('kim')];
    const first = await openRun('alps', { token: ana });
    later(150);
    await put(ana, freshProgress(), 0, [claim({ runId: first, seconds: 140 })]);
    const second = await openRun('alps', { token: kim });
    later(150);
    await put(kim, freshProgress(), 0, [claim({ runId: second, distance: 1200, seconds: 140 })]);
    expect(mem.notifications).toMatchObject([{ user_id: userIdOf(ana), kind: 'record_beaten', actor_id: userIdOf(kim), level_id: 'alps' }]);
  });

  it("counts a player's level by its own road", async () => {
    const kim = await signUp('kim');
    const made = await call<RaceLevelInfo>('POST', '/api/race/levels', { name: 'Kim road', price: 100, settings: DEFAULT_SETTINGS }, kim);
    expect(made.status).toBe(201);
    const runId = await openRun(made.body.id, { token: kim });
    later(120);
    const res = await put(kim, freshProgress(), 0, [claim({ runId, levelId: made.body.id, distance: 800, coins: 1_000_000, bonus: 0, seconds: 110 })]);
    expect(res.body.progress?.bank).toBe(coinCap(trackFor(DEFAULT_SETTINGS), 800));
  });
});

describe('two devices', () => {
  it('merge by the progress rules: both purchases stay, each run counts once, the server keeps the coins', async () => {
    const kim = await signUp('kim');
    setCoins(kim, 3000);
    const start = await getSave(kim);
    const base = start.progress!;
    // The phone bought a Tiba and played a run offline; the tablet bought an engine step and played another.
    const phone = { ...base, owned: [STARTER, TIBA], selected: TIBA };
    const phoneRun = claim({ coins: 400, bonus: 0 });
    const tablet = { ...base, upgrades: { [STARTER]: { engine: 1 } }, levelBest: { alps: 1500 } };
    const tabletRun = claim({ distance: 1500, coins: 500, bonus: 20, seconds: 150 });

    const first = await put(kim, phone, start.revision, [phoneRun]);
    expect(first.body.progress?.bank).toBe(3000 + 400 - price(TIBA));

    // The tablet saved from the older copy: told to merge first, with nothing of its own counted yet.
    const stale = await put(kim, tablet, start.revision, [tabletRun]);
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ settled: [], waiting: [] });
    const merged = mergeSave(stale.body.progress!, tablet);
    const second = await put(kim, merged, stale.body.revision, [tabletRun]);
    expect(second.status).toBe(200);
    expect(second.body.progress).toMatchObject({
      bank: 3000 + 400 - price(TIBA) + 520 - engineStep(STARTER, 0),
      owned: [STARTER, TIBA],
      upgrades: { [STARTER]: { engine: 1 } },
      levelBest: { alps: 1500 },
      // The tablet's choices win: it saved last.
      selected: STARTER,
    });
    expect(
      changes(kim)
        .map(([kind]) => kind)
        .sort(),
    ).toEqual(['offline_run', 'offline_run', 'shop', 'shop']);
  });

  it("don't count anything twice when a save's answer got lost", async () => {
    const kim = await signUp('kim');
    setCoins(kim, 1000);
    const runs = [claim(), ...Array.from({ length: 4 }, longRun)];
    const sent = { ...freshProgress(), owned: [STARTER, PRIDE] };
    // The save gets through; its answer never reaches the phone.
    expect((await put(kim, sent, 1, runs)).status).toBe(200);
    const bank = await bankOf(kim);
    expect(bank).toBe(1000 + OFFLINE_ALLOWANCE - price(PRIDE));
    // The phone sends it again from the same revision: told which claims were counted, what is left of the one that
    // was counted in part, and the server's copy.
    const retry = await put(kim, sent, 1, runs);
    expect(retry.status).toBe(409);
    expect(retry.body.settled).toEqual(runs.slice(0, 4).map((r) => r.key));
    expect(retry.body.waiting).toEqual([{ key: runs[4].key, left: 10_350 }]);
    expect(retry.body.progress).toMatchObject({ bank, owned: [STARTER, PRIDE] });
    // Even a phone that sends the claims once more gets nothing twice.
    const again = await put(kim, mergeSave(retry.body.progress!, sent), retry.body.revision, runs);
    expect(again.body.progress?.bank).toBe(bank);
    expect(again.body.settled).toEqual(runs.slice(0, 4).map((r) => r.key));
  });

  it('refuse a purchase when another device spent the coins first', async () => {
    const kim = await signUp('kim');
    setCoins(kim, 1000);
    const start = await getSave(kim);
    const phone = await put(kim, { ...start.progress!, owned: [STARTER, TIBA] }, start.revision);
    expect(phone.body.progress?.bank).toBe(1000 - price(TIBA));
    const tabletWish = { ...start.progress!, owned: [STARTER, PRIDE], selected: PRIDE };
    const stale = await put(kim, tabletWish, start.revision);
    const res = await put(kim, mergeSave(stale.body.progress!, tabletWish), stale.body.revision);
    expect(res.body.refused).toEqual([{ kind: 'car', car: PRIDE, price: price(PRIDE) }]);
    expect(res.body.progress).toMatchObject({ bank: 1000 - price(TIBA), owned: [STARTER, TIBA], selected: STARTER });
  });

  it('keep the free level pick the server had first; one made apart on the other is locked again', async () => {
    const kim = await signUp('kim');
    setCoins(kim, 50_000);
    const start = await getSave(kim);
    const phone = await put(kim, { ...start.progress!, levels: ['alps', 'shiraz'], freeLevel: 'shiraz', level: 'shiraz' }, start.revision);
    expect(phone.body.progress).toMatchObject({ bank: 50_000, freeLevel: 'shiraz' });
    const tablet = { ...start.progress!, levels: ['alps', 'rasht'], freeLevel: 'rasht', level: 'rasht' };
    const stale = await put(kim, tablet, start.revision);
    const res = await put(kim, mergeSave(stale.body.progress!, tablet), stale.body.revision);
    expect(res.body).toMatchObject({ refused: [], progress: { bank: 50_000, freeLevel: 'shiraz', level: 'shiraz' } });
    expect(res.body.progress?.levels).not.toContain('rasht');
    expect(mem.wallet).toEqual([]);
    // Bought for coins, it stays.
    const bought = await put(kim, { ...res.body.progress!, levels: [...res.body.progress!.levels, 'rasht'] }, res.body.revision);
    expect(bought.body.progress?.levels).toContain('rasht');
    expect(changes(kim)).toEqual([['shop', -getLevel('rasht').price]]);
  });

  it('save at the same moment: one of them is told to merge, and nothing is lost', async () => {
    mem.db.ioDelay = 3;
    const kim = await signUp('kim');
    const both = [claim(), claim({ distance: 1500, coins: 500, bonus: 20, seconds: 150 })];
    const answers = await Promise.all(both.map((c) => put(kim, freshProgress(), 0, [c])));
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
    const lost = both[answers.findIndex((a) => a.status === 409)];
    const { progress, revision } = await getSave(kim);
    expect((await put(kim, progress!, revision, [lost])).status).toBe(200);
    expect(await bankOf(kim)).toBe(350 + 520);
    expect(changes(kim)).toHaveLength(2);
  });
});

describe('a run carried on for coins', () => {
  const twice = [600, 900];
  const cost = continuePrice(600, 0) + continuePrice(900, 1);

  it('counts with what carrying it on cost', async () => {
    const kim = await signUp('kim');
    setCoins(kim, 5000);
    const runId = await openRun('alps', { token: kim });
    later(300);
    expect((await finish(runId, { distance: 1200, coins: 380, bonus: 100, reason: 'fuel' }, kim)).status).toBe(200);
    const res = await put(kim, (await getSave(kim)).progress!, 1, [claim({ runId, distance: 1200, coins: 380, bonus: 100, seconds: 290, continues: twice })]);
    expect(res.body.progress?.bank).toBe(5000 + 480 - cost);
    expect(changes(kim)).toEqual([
      ['run', 480],
      ['continue', -cost],
    ]);
  });

  it('never leaves fewer than no coins', async () => {
    const kim = await signUp('kim');
    const runId = await openRun('alps', { token: kim });
    later(300);
    const res = await put(kim, freshProgress(), 0, [claim({ runId, distance: 1200, coins: 10, bonus: 0, seconds: 290, continues: [1000, 1000, 1000] })]);
    expect(res.body.progress?.bank).toBe(0);
    expect(changes(kim)).toEqual([
      ['run', 10],
      ['continue', -10],
    ]);
  });

  it('counts what is left of it when the server never saw it, and takes the rest from the balance', async () => {
    const kim = await signUp('kim');
    setCoins(kim, 5000);
    const good = claim({ distance: 1200, coins: 380, bonus: 1500, seconds: 290, continues: twice });
    const poor = claim({ distance: 1200, coins: 20, bonus: 0, seconds: 290, continues: twice });
    const save = (await getSave(kim)).progress!;
    const res = await put(kim, save, 1, [good, poor]);
    expect(res.body.settled).toEqual([good.key, poor.key]);
    expect(changes(kim)).toEqual([
      ['offline_run', 1880 - cost],
      ['continue', 20 - cost],
    ]);
    expect(res.body.progress?.bank).toBe(5000 + 1900 - 2 * cost);
    // Sent again: nothing twice.
    expect((await put(kim, save, 2, [good, poor])).body.progress?.bank).toBe(5000 + 1900 - 2 * cost);
  });
});

describe('a guest joining an account', () => {
  it("brings the guest's runs and purchases: those the server saw in full, offline ones in the allowance, never the guest's coin number", async () => {
    // Played as a guest: one run the server opened under the guest's id, one offline.
    const runId = await openRun('alps', { guestKey: GUEST });
    later(120);
    const finished = await finish(runId, { distance: 1000, coins: 300, bonus: 50, reason: 'fuel', guestKey: GUEST });
    expect(finished.body).toEqual({ best: 1000, newBest: false, rank: null });
    // Guests have no place on the leaderboards.
    expect(mem.bests).toEqual([]);
    const online = claim({ runId, guestKey: GUEST, coins: 300, bonus: 50, seconds: 118 });
    const offline = claim({ coins: 400, bonus: 0 });

    // Signing up brings the guest's progress (which bought a Pride) into the new account.
    const kim = await signUp('kim');
    const guest = { ...freshProgress(), bank: 9_999_999, owned: [STARTER, PRIDE], selected: PRIDE, levelBest: { alps: 1000 } };
    const res = await put(kim, guest, 0, [online, offline]);
    expect(res.status).toBe(200);
    expect(res.body.settled).toEqual([online.key, offline.key]);
    expect(res.body.progress).toMatchObject({ bank: 350 + 400 - price(PRIDE), owned: [STARTER, PRIDE], levelBest: { alps: 1000 } });
    expect(changes(kim)).toEqual([
      ['run', 350],
      ['offline_run', 400],
      ['shop', -price(PRIDE)],
    ]);
    // The run is the account's now.
    expect(mem.runs[0].user_id).toBe(userIdOf(kim));
  });

  it("counts a guest's run as one the server saw only with the guest's id, and for one account", async () => {
    const runId = await openRun('alps', { guestKey: GUEST });
    later(120);
    const ana = await signUp('ana');
    // Without the right guest id it's just an offline run, and the guest's run stays the guest's.
    await put(ana, freshProgress(), 0, [claim({ runId, guestKey: OTHER_GUEST, seconds: 118 })]);
    expect(changes(ana)).toEqual([['offline_run', 350]]);
    expect(mem.runs[0].user_id).toBeNull();

    const kim = await signUp('kim');
    await put(kim, freshProgress(), 0, [claim({ runId, guestKey: GUEST, seconds: 118 })]);
    expect(changes(kim)).toEqual([['run', 350]]);
    // Brought to another account as well: there it's only an offline run.
    await put(ana, freshProgress(), 1, [claim({ runId, guestKey: GUEST, seconds: 118 })]);
    expect(changes(ana)).toEqual([
      ['offline_run', 350],
      ['offline_run', 350],
    ]);
  });

  it("lets only the guest finish the guest's run, and guests start only the game's own levels", async () => {
    expect((await call('POST', '/api/race/runs', { levelId: 'alps', carId: STARTER, guestKey: 'not-hex' })).status).toBe(400);
    expect((await call('POST', '/api/race/runs', { levelId: 'alps', carId: STARTER })).status).toBe(401);
    expect((await call('POST', '/api/race/runs', { levelId: 'u1', carId: STARTER, guestKey: GUEST })).status).toBe(404);
    const runId = await openRun('alps', { guestKey: GUEST });
    // Only a hash of the guest's id is kept.
    expect(mem.runs[0]).toMatchObject({ user_id: null, guest_hash: hashToken(GUEST) });
    later(60);
    const end = { distance: 300, coins: 10, bonus: 0, reason: 'wreck' };
    expect((await finish(runId, end)).status).toBe(401);
    expect((await finish(runId, { ...end, guestKey: OTHER_GUEST })).status).toBe(404);
    const kim = await signUp('kim');
    expect((await finish(runId, end, kim)).status).toBe(404);
    expect((await finish(runId, { ...end, guestKey: GUEST })).status).toBe(200);
  });
});

describe('coins from before the server kept them', () => {
  it('come along up to an allowance of their own, and then with the weekly one', async () => {
    const kim = await signUp('kim');
    const carried = { key: 'carried-key-1', coins: CARRIED_ALLOWANCE + OFFLINE_ALLOWANCE + 25_000 };
    const first = await put(kim, freshProgress(), 0, [], [carried]);
    expect(first.body).toMatchObject({ settled: [], waiting: [{ key: carried.key, left: 25_000 }], progress: { bank: CARRIED_ALLOWANCE + OFFLINE_ALLOWANCE } });
    expect(changes(kim)).toEqual([
      ['carried', CARRIED_ALLOWANCE],
      ['offline_run', OFFLINE_ALLOWANCE],
    ]);
    later(WEEK + 1);
    const second = await put(kim, freshProgress(), 1, [], [carried]);
    expect(second.body).toMatchObject({ settled: [carried.key], waiting: [], progress: { bank: carried.coins } });
    // The one allowance is for good: more of them only count with the weekly one.
    later(WEEK + 1);
    await put(kim, freshProgress(), 2, [], [{ key: 'carried-key-2', coins: 500_000 }]);
    expect(total(kim, 'carried')).toBe(CARRIED_ALLOWANCE);
    expect(await bankOf(kim)).toBe(carried.coins + OFFLINE_ALLOWANCE);
  });

  it('count only with the weekly allowance once everyone has had the time to bring them', async () => {
    clock = new Date(CARRIED_UNTIL);
    const kim = await signUp('kim');
    const res = await put(kim, freshProgress(), 0, [], [{ key: 'carried-key-1', coins: 100_000 }]);
    expect(res.body).toMatchObject({ waiting: [{ key: 'carried-key-1', left: 100_000 - OFFLINE_ALLOWANCE }], progress: { bank: OFFLINE_ALLOWANCE } });
    expect(changes(kim)).toEqual([['offline_run', OFFLINE_ALLOWANCE]]);
  });
});

describe('games from before the server kept the coins', () => {
  /** A save the way they send it: their own coin number, and nothing about the runs. */
  const oldPut = (token: string, progress: RaceProgress, revision: number) => call<RaceSaveResult & RaceSaveConflict>('PUT', '/api/race/save', { progress, revision }, token);
  /** A run the way they finish it: the coins picked up and the bonuses as one number. */
  async function oldRun(token: string, coins: number, distance = 1000): Promise<void> {
    const runId = await openRun('alps', { token });
    later(120);
    expect((await finish(runId, { distance, coins, reason: 'fuel' }, token)).status).toBe(200);
  }

  it('get the coins of their runs, and pay for what they buy', async () => {
    const kim = await signUp('kim');
    await oldRun(kim, 900);
    await oldRun(kim, 700);
    const bank = 1600 - price(PRIDE);
    const res = await oldPut(kim, { ...freshProgress(), bank, owned: [STARTER, PRIDE], selected: PRIDE, levelBest: { alps: 1000 } }, 0);
    expect(res.status).toBe(200);
    expect(res.body.progress).toMatchObject({ bank, owned: [STARTER, PRIDE], selected: PRIDE });
    expect(changes(kim)).toEqual([
      ['run', 900],
      ['run', 700],
      ['shop', -price(PRIDE)],
    ]);
    // The same number again (another change saved): nothing more.
    expect((await oldPut(kim, { ...res.body.progress!, level: 'alps', selected: STARTER }, 1)).body.progress).toMatchObject({ bank, selected: STARTER });
    expect(changes(kim)).toHaveLength(3);
  });

  it('pay for a run they carried on', async () => {
    const kim = await signUp('kim');
    setCoins(kim, 5000);
    const res = await oldPut(kim, { ...freshProgress(), bank: 4900 }, 1);
    expect(res.body.progress?.bank).toBe(4900);
    expect(changes(kim)).toEqual([['continue', -100]]);
  });

  it("can't raise their coins past what their runs held and the allowances", async () => {
    const kim = await signUp('kim');
    await oldRun(kim, 5_000_000);
    const held = coinCap(ALPS, 1000) + bonusCap(120, 1000);
    expect(mem.runs[0].credit).toBe(held);
    const most = held + CARRIED_ALLOWANCE + OFFLINE_ALLOWANCE;
    const res = await oldPut(kim, { ...freshProgress(), bank: 99_999_999 }, 0);
    expect(res.body.progress?.bank).toBe(most);
    expect(changes(kim)).toEqual([
      ['run', held],
      ['carried', CARRIED_ALLOWANCE],
      ['offline_run', OFFLINE_ALLOWANCE],
    ]);
    expect((await oldPut(kim, { ...freshProgress(), bank: 99_999_999 }, 1)).body.progress?.bank).toBe(most);
    // (What was held back counts with a later save, as it does for the others.)
    later(WEEK + 1);
    expect((await oldPut(kim, { ...freshProgress(), bank: most + 1000 }, 2)).body.progress?.bank).toBe(most + 1000);
  });

  it("can't buy what their coins don't pay for", async () => {
    clock = new Date(CARRIED_UNTIL);
    const kim = await signUp('kim');
    setCoins(kim, 100);
    // It says it has bought every vehicle there is: far more than its coins and the allowance pay for.
    const most = 100 + OFFLINE_ALLOWANCE;
    expect(CARS.reduce((n, c) => n + c.cls.price, 0)).toBeGreaterThan(2 * most);
    const res = await oldPut(kim, { ...freshProgress(), bank: 0, owned: CARS.map((c) => c.cls.id) }, 1);
    const { owned, bank } = res.body.progress!;
    expect(owned.reduce((n, car) => n + price(car), 0) + bank).toBe(most);
    expect(res.body.refused).toHaveLength(CARS.length - owned.length);
    expect(Math.min(...res.body.refused.map((i) => i.price))).toBeGreaterThan(bank);
  });

  it("don't get a run's coins twice when the same run comes as a claim from the new game", async () => {
    const kim = await signUp('kim');
    await oldRun(kim, 500);
    const res = await oldPut(kim, { ...freshProgress(), bank: 500 }, 0);
    expect(res.body.progress?.bank).toBe(500);
    const twice = await put(kim, res.body.progress!, 1, [claim({ runId: mem.runs[0].id, coins: 300, bonus: 200, seconds: 118 })]);
    expect(twice.body.progress?.bank).toBe(500);
    // And one that came as a claim first is no credit for an old save.
    const runId = await openRun('alps', { token: kim });
    later(120);
    await finish(runId, { distance: 1000, coins: 400, reason: 'fuel' }, kim);
    expect((await put(kim, res.body.progress!, 2, [claim({ runId, coins: 400, bonus: 0, seconds: 118 })])).body.progress?.bank).toBe(900);
    expect(mem.runs[1].credit).toBe(0);
    await oldPut(kim, { ...freshProgress(), bank: 1000 }, 3);
    expect(changes(kim)).toEqual([
      ['run', 500],
      ['run', 400],
      ['carried', 100],
    ]);
  });
});

describe("an admin's test coins", () => {
  it('are topped up on the server for an admin signed in to the game, once', async () => {
    mem.admins.push({ id: 1, username: 'boss', password_hash: await hashPassword('admin-secret-1'), created_at: clock, last_login_at: null });
    const login = await call<{ token: string }>('POST', '/api/admin/login', { username: 'boss', password: 'admin-secret-1' });
    const cookie = `games_admin=${login.body.token}`;
    // Not signed in to the game: nothing to top up.
    expect((await call<RacePerks>('GET', '/api/race/perks', undefined, undefined, cookie)).body).toEqual({ testCoins: ADMIN_TEST_COINS });
    const kim = await signUp('kim');
    setCoins(kim, 1234);
    const perks = await call<RacePerks>('GET', '/api/race/perks', undefined, kim, cookie);
    expect(perks.body.save?.progress?.bank).toBe(ADMIN_TEST_COINS);
    expect(await bankOf(kim)).toBe(ADMIN_TEST_COINS);
    await call<RacePerks>('GET', '/api/race/perks', undefined, kim, cookie);
    expect(changes(kim)).toEqual([['test_coins', ADMIN_TEST_COINS - 1234]]);
    // Everyone else gets nothing.
    expect((await call<RacePerks>('GET', '/api/race/perks', undefined, kim)).body).toEqual({ testCoins: 0 });
  });
});
