/**
 * The game's own save code (games/race/src: storage.ts, net/sync.ts, net/runs.ts, the garage's actions) against the real
 * routes: a guest's runs and purchases joining an account, a tampered copy on the device, offline play that syncs later,
 * runs carried on for coins, two devices, a save whose answer got lost, and what an older version of the game left on the
 * device. Each device is a localStorage of its own; the network can be cut.
 */
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONTENT } from '@game/content/defaults';
import { CARS, getCar } from '@race/game/car/carData';
import { upgradeCost } from '@race/game/car/upgrades';
import { continuePrice } from '@race/game/continues';
import { getLevel } from '@race/game/levels';
import { freshProgress } from '@race/net/progress';
import type { RaceItem, RaceProgress, RaceRunClaim, RaceSavePut } from '@race/net/types';
import { coinCap, OFFLINE_ALLOWANCE } from '@race/net/wallet';
import { createApp } from '../src/app';
import { loadConfig } from '../src/config';
import { ContentCache } from '../src/content';
import { silentLogger } from '../src/log';
import { ADMIN_TEST_COINS } from '../src/race';
import { limits } from '../src/routes/public';
import { raceLimits } from '../src/routes/race';
import { rowsFrom } from './helpers';
import { memoryDb } from './memorydb';

// The game's modules use the browser's storage and fetch; their types come from the game, so they're described here.
interface Claims {
  claims: (RaceRunClaim & { left?: number })[];
  carried: { key: string; coins: number; left?: number }[];
}
interface Storage {
  bankRun(run: RaceRunClaim, progress: Partial<RaceProgress>, gift?: number): RaceProgress;
  carryRunOn(key: string, distance: number): RaceProgress | null;
  closeRun(key: string): void;
  loadSave(): RaceProgress;
  randomKey(): string;
  guestClaims(): Claims;
  giveTestCoins(target: number): boolean;
  accountCopy(userId: number): Claims & { dirty: boolean; revision: number };
}
interface Garage {
  buyCar(carId: string): RaceProgress | null;
  buyUpgrade(carId: string, id: 'engine'): RaceProgress | null;
}
interface Sync {
  signIn(login: string, password: string): Promise<{ account: { user: { id: number } } }>;
  signUp(req: { username: string; password: string }): Promise<{ user: { id: number } }>;
  signOut(): Promise<void>;
  syncNow(): Promise<void>;
  refresh(): Promise<void>;
  flushSave(): Promise<boolean>;
  syncState(): string;
}
interface Runs {
  startRunReporting(): void;
  runReported(): Promise<void>;
  runOnServer(key: string): Pick<RaceRunClaim, 'runId' | 'guestKey'>;
}
interface Bus {
  on(name: 'net:refused', fn: (items: RaceItem[]) => void): () => void;
  emit(name: 'game:runstart', run: { key: string; levelId: string; carId: string; test: boolean }): void;
  emit(name: 'game:over', result: { levelId: string; distance: number; coins: number; bonus: number; reason: string }): void;
}

class MemoryStorage {
  private data = new Map<string, string>();
  get length(): number {
    return this.data.size;
  }
  key(i: number): string | null {
    return [...this.data.keys()][i] ?? null;
  }
  getItem(k: string): string | null {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.data.set(k, String(v));
  }
  removeItem(k: string): void {
    this.data.delete(k);
  }
  clear(): void {
    this.data.clear();
  }
}

const config = loadConfig({ GAME_DIR: '/nonexistent', RACE_DIR: '/nonexistent', ADMIN_DIR: '/nonexistent', UPLOAD_DIR: '/tmp/race-device-test-uploads' });
const mem = memoryDb();
let clock = new Date('2026-12-25T12:00:00.000Z');
let base = '';
let close: () => Promise<void>;
const later = (seconds: number) => {
  clock = new Date(clock.getTime() + seconds * 1000);
};

const realFetch = globalThis.fetch;
/** The device's connection: cut, or the next answer lost on the way back (the request still gets there). */
const net = { offline: false, loseNextAnswer: false };
/** The saves the devices sent. */
const saves: RaceSavePut[] = [];

const STARTER = 'toyota-corolla-cross';
const PRIDE = 'saipa-pride-111';
const TIBA = 'saipa-tiba';
const DEAREST = CARS.reduce((a, b) => (b.cls.price > a.cls.price ? b : a)).cls.id;
const PASSWORD = 'first-pass-1';
const price = (car: string) => getCar(car).cls.price;
const engineStep = (level: number) => upgradeCost(getCar(STARTER).cls, level);

const phone = new MemoryStorage();
const tablet = new MemoryStorage();
const use = (device: MemoryStorage) => ((globalThis as { localStorage?: unknown }).localStorage = device);

let storage: Storage;
let garage: Garage;
let sync: Sync;
let reports: Runs;
let bus: Bus;

beforeAll(async () => {
  const content = new ContentCache(async () => rowsFrom(DEFAULT_CONTENT));
  const app = createApp({ db: mem.db, config, content, log: silentLogger, now: () => clock });
  const server = app.listen(0);
  await new Promise<void>((r) => server.once('listening', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => new Promise((r) => server.close(() => r()));
  for (const l of [...Object.values(limits), ...Object.values(raceLimits)]) l.clear();

  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    if (net.offline) throw new TypeError('fetch failed');
    if (init?.method === 'PUT' && String(input).endsWith('/api/race/save')) saves.push(JSON.parse(String(init.body)) as RaceSavePut);
    const res = await realFetch(input, init);
    if (!net.loseNextAnswer) return res;
    net.loseNextAnswer = false;
    await res.text();
    throw new TypeError('fetch failed');
  }) as typeof fetch;
  use(phone);
  vi.stubEnv('VITE_API_URL', base);
  const load = async <T>(file: string): Promise<T> => (await import(/* @vite-ignore */ fileURLToPath(new URL(`../../games/race/src/${file}`, import.meta.url)))) as T;
  storage = await load<Storage>('storage.ts');
  garage = await load<Garage>('progress.ts');
  sync = await load<Sync>('net/sync.ts');
  reports = await load<Runs>('net/runs.ts');
  bus = (await load<{ bus: Bus }>('bus.ts')).bus;
  reports.startRunReporting();
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await close();
});

const serverSave = (userId: number) => JSON.parse(mem.saves.get(userId)!.progress) as RaceProgress;
const serverBank = (userId: number) => serverSave(userId).bank;
const run = (patch: Partial<RaceRunClaim> = {}): RaceRunClaim => ({
  key: storage.randomKey(),
  levelId: 'alps',
  carId: STARTER,
  distance: 1000,
  coins: 300,
  bonus: 50,
  reason: 'fuel',
  seconds: 100,
  ...patch,
});
/** A run that has ended, and is over (RaceScene without an offer to carry on). */
function play(patch: Partial<RaceRunClaim> = {}, progress: Partial<RaceProgress> = {}, gift = 0): RaceRunClaim {
  const r = run(patch);
  storage.bankRun(r, progress, gift);
  storage.closeRun(r.key);
  return r;
}
/** A run as the game plays it, reported to the server as it goes (net/runs.ts). */
async function drive(patch: Partial<RaceRunClaim> = {}): Promise<RaceRunClaim> {
  const r = run(patch);
  bus.emit('game:runstart', { key: r.key, levelId: r.levelId, carId: r.carId, test: false });
  // The server's answer to the start.
  await vi.waitFor(() => expect(reports.runOnServer(r.key).runId).toBeGreaterThan(0));
  later(r.seconds + 2);
  storage.bankRun({ ...r, ...reports.runOnServer(r.key) }, { levelBest: { [r.levelId]: r.distance } });
  storage.closeRun(r.key);
  bus.emit('game:over', { levelId: r.levelId, distance: r.distance, coins: r.coins, bonus: r.bonus, reason: r.reason });
  await reports.runReported();
  return r;
}
/** Things the server took back on the device, while `fn` runs. */
async function refusedDuring(fn: () => Promise<unknown>): Promise<RaceItem[]> {
  const out: RaceItem[] = [];
  const off = bus.on('net:refused', (items) => out.push(...items));
  try {
    await fn();
  } finally {
    off();
  }
  return out;
}
const kinds = (userId: number) => mem.wallet.filter((w) => w.user_id === userId).map((w) => w.kind);

describe("the game's saves against the server", () => {
  let kim = 0;

  it("bring a guest's runs and purchases into a new account, and show the server's coins", async () => {
    // As a guest: a run the server saw, opened with the guest's id, and one played offline.
    await drive();
    expect(mem.runs).toMatchObject([{ user_id: null, status: 'finished', distance: 1000, coins: 300, bonus: 50 }]);
    play();
    expect(storage.loadSave()).toMatchObject({ bank: 700, levelBest: { alps: 1000 } });
    expect(garage.buyCar(PRIDE)).not.toBeNull();
    expect(storage.loadSave().bank).toBe(700 - price(PRIDE));
    // Nothing of a guest's is saved on the server.
    await sync.syncNow();
    expect(saves).toEqual([]);

    const account = await sync.signUp({ username: 'kim', password: PASSWORD });
    kim = account.user.id;
    expect(sync.syncState()).toBe('saved');
    expect(storage.loadSave()).toMatchObject({ bank: 700 - price(PRIDE), owned: [STARTER, PRIDE], levelBest: { alps: 1000 } });
    expect(serverBank(kim)).toBe(700 - price(PRIDE));
    expect(storage.accountCopy(kim).claims).toEqual([]);
    // The guest starts again from nothing.
    expect(storage.guestClaims()).toEqual({ claims: [], carried: [] });
    expect(kinds(kim)).toEqual(['run', 'offline_run', 'shop']);
    expect(mem.runs[0].user_id).toBe(kim);
  });

  it('count a run driven signed in, by its id on the server', async () => {
    const start = serverBank(kim);
    await drive({ distance: 1100 });
    expect(mem.bests).toMatchObject([{ user_id: kim, level_id: 'alps', distance: 1100 }]);
    expect(storage.loadSave().bank).toBe(start + 350);
    await sync.syncNow();
    expect(serverBank(kim)).toBe(start + 350);
    expect(kinds(kim).at(-1)).toBe('run');
    expect(storage.accountCopy(kim)).toMatchObject({ claims: [], dirty: false });
  });

  it("give a tampered copy nothing: its coins are the server's, and what they can't buy is taken back", async () => {
    const key = `road-atlas.user.${kim}`;
    const raw = JSON.parse(phone.getItem(key)!) as { progress: RaceProgress; dirty: boolean };
    raw.progress.bank = 99_999;
    raw.progress.owned.push(DEAREST);
    raw.dirty = true;
    phone.setItem(key, JSON.stringify(raw));
    const before = serverBank(kim);
    // And a run claiming a million coins over 1,000 m of the Alps.
    play({ coins: 1_000_000, bonus: 0 });
    const refused = await refusedDuring(() => sync.syncNow());
    const bank = before + coinCap(getLevel('alps').track, 1000);
    expect(refused).toEqual([{ kind: 'car', car: DEAREST, price: price(DEAREST) }]);
    expect(storage.loadSave()).toMatchObject({ bank, owned: [STARTER, PRIDE] });
    expect(serverBank(kim)).toBe(bank);
  });

  it('keep playing offline, and sync it all later', async () => {
    const before = storage.loadSave().bank;
    net.offline = true;
    play();
    play({ distance: 1200, coins: 400, bonus: 0, seconds: 110 });
    expect(garage.buyUpgrade(STARTER, 'engine')).not.toBeNull();
    await sync.syncNow();
    expect(sync.syncState()).toBe('offline');
    expect(await sync.flushSave()).toBe(false);
    expect(storage.loadSave().bank).toBe(before + 750 - engineStep(0));
    net.offline = false;
    expect(await sync.flushSave()).toBe(true);
    expect(sync.syncState()).toBe('saved');
    expect(serverBank(kim)).toBe(before + 750 - engineStep(0));
    expect(storage.loadSave()).toMatchObject({ bank: before + 750 - engineStep(0), upgrades: { [STARTER]: { engine: 1 } } });
  });

  it('hold a run back while it may still go on for coins, and count what that cost', async () => {
    const start = serverBank(kim);
    const first = run({ distance: 600, coins: 180, bonus: 20, seconds: 60 });
    // Out of fuel at 600 m: the coins show at once, but the run isn't sent while the offer to carry on is up.
    expect(storage.bankRun(first, { levelBest: { alps: 1100 } }).bank).toBe(start + 200);
    await sync.syncNow();
    expect(serverBank(kim)).toBe(start);
    const price = continuePrice(600, 0);
    expect(storage.carryRunOn(first.key, 600)?.bank).toBe(start + 200 - price);
    // It ends again at 900 m, with all of its coins: they're banked once.
    const second = { ...first, distance: 900, coins: 280, bonus: 120, seconds: 95 };
    expect(storage.bankRun(second, {}).bank).toBe(start + 400 - price);
    expect(storage.accountCopy(kim).claims).toHaveLength(1);
    storage.closeRun(first.key);
    await sync.syncNow();
    expect(storage.accountCopy(kim).claims).toEqual([]);
    expect(serverBank(kim)).toBe(start + 400 - price);
    expect(storage.loadSave().bank).toBe(start + 400 - price);
  });

  it('merge two devices: both purchases stay, each run counts once, both end up with the server coins', async () => {
    const start = serverBank(kim);
    use(tablet);
    await sync.signIn('kim', PASSWORD);
    expect(storage.loadSave().bank).toBe(start);
    expect(garage.buyCar(TIBA)).not.toBeNull();

    use(phone);
    play();
    expect(garage.buyUpgrade(STARTER, 'engine')).not.toBeNull();
    await sync.syncNow();
    expect(serverBank(kim)).toBe(start + 350 - engineStep(1));

    // The tablet saved from the older copy: it merges and sends again.
    use(tablet);
    await sync.syncNow();
    expect(sync.syncState()).toBe('saved');
    const bank = start + 350 - engineStep(1) - price(TIBA);
    expect(serverBank(kim)).toBe(bank);
    expect(storage.loadSave()).toMatchObject({ bank, owned: [STARTER, PRIDE, TIBA], upgrades: { [STARTER]: { engine: 2 } } });

    use(phone);
    await sync.refresh();
    expect(storage.loadSave()).toMatchObject({ bank, owned: [STARTER, PRIDE, TIBA], upgrades: { [STARTER]: { engine: 2 } } });
  });

  it("count nothing twice when a save's answer is lost on the way back", async () => {
    const start = serverBank(kim);
    const lost = play();
    net.loseNextAnswer = true;
    await sync.syncNow();
    // The save got there; the phone doesn't know, so it still has the run to send.
    expect(sync.syncState()).toBe('offline');
    expect(serverBank(kim)).toBe(start + 350);
    expect(storage.accountCopy(kim).claims.map((c) => c.key)).toEqual([lost.key]);
    await sync.syncNow();
    expect(sync.syncState()).toBe('saved');
    expect(storage.accountCopy(kim).claims).toEqual([]);
    expect(serverBank(kim)).toBe(start + 350);
    expect(storage.loadSave().bank).toBe(start + 350);
    expect(mem.claims.filter((c) => c.claim_key === lost.key)).toHaveLength(1);
  });

  it('keep what waits for the offline allowance, and send it again only later', async () => {
    const start = serverBank(kim);
    const used = mem.wallet.filter((w) => w.user_id === kim && w.kind === 'offline_run').reduce((n, w) => n + w.delta, 0);
    // Four long runs full of stunts, worth 20,000 each: more than the allowance has room for.
    const long = Array.from({ length: 4 }, () => play({ distance: 6000, coins: 2000, bonus: 18_000, seconds: 900 }));
    const room = OFFLINE_ALLOWANCE - used;
    await sync.syncNow();
    expect(sync.syncState()).toBe('saved');
    expect(serverBank(kim)).toBe(start + room);
    // The player still sees all of them.
    expect(storage.loadSave().bank).toBe(start + 80_000);
    expect(storage.accountCopy(kim).claims).toMatchObject([{ key: long[3].key, left: 80_000 - room }]);
    const sent = saves.length;
    await sync.syncNow();
    expect(saves).toHaveLength(sent);
    // Half an hour later it asks again; a week later the rest counts.
    later(7 * 24 * 3600 + 1);
    const now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => now + 31 * 60_000);
    await sync.syncNow();
    expect(saves).toHaveLength(sent + 1);
    expect(serverBank(kim)).toBe(start + 80_000);
    expect(storage.accountCopy(kim).claims).toEqual([]);
    vi.restoreAllMocks();
  });

  it('take in what the server added itself, with what is still unsent on top', async () => {
    const start = serverBank(kim);
    // An admin's gift, while the phone has a run and a purchase to send.
    const save = mem.saves.get(kim)!;
    mem.saves.set(kim, { ...save, progress: JSON.stringify({ ...serverSave(kim), bank: start + 5000 }), revision: save.revision + 1 });
    play();
    expect(garage.buyUpgrade(STARTER, 'engine')).not.toBeNull();
    await sync.refresh();
    expect(serverBank(kim)).toBe(start + 5000 + 350 - engineStep(2));
    expect(storage.loadSave().bank).toBe(serverBank(kim));
  });

  it("leave an admin's test coins out of an account", async () => {
    await sync.signOut();
    expect(storage.loadSave().bank).toBe(0);
    expect(storage.giveTestCoins(ADMIN_TEST_COINS)).toBe(true);
    expect(storage.loadSave().bank).toBe(ADMIN_TEST_COINS);
    const start = serverBank(kim);
    play();
    await sync.signIn('kim', PASSWORD);
    expect(serverBank(kim)).toBe(start + 350);
    expect(storage.loadSave().bank).toBe(start + 350);
  });
});

describe('what a version of the game from before the server kept the coins left on a device', () => {
  const old = new MemoryStorage();

  it("comes along: a guest's coins and cars, when they sign up", async () => {
    use(old);
    old.setItem('road-atlas.v1', JSON.stringify({ ...freshProgress(), bank: 1500, owned: [STARTER, PRIDE], selected: PRIDE, levelBest: { alps: 800 } }));
    expect(storage.loadSave()).toMatchObject({ bank: 1500, owned: [STARTER, PRIDE] });
    // More coins since, the new way.
    play({}, {}, 175);
    expect(storage.loadSave().bank).toBe(1500 + 350 + 175);
    const { user } = await sync.signUp({ username: 'reza', password: PASSWORD });
    expect(sync.syncState()).toBe('saved');
    expect(serverSave(user.id)).toMatchObject({ bank: 2025, owned: [STARTER, PRIDE], levelBest: { alps: 800 } });
    expect(storage.loadSave()).toMatchObject({ bank: 2025, owned: [STARTER, PRIDE], selected: PRIDE });
    expect(kinds(user.id)).toEqual(['offline_run', 'carried', 'carried', 'shop']);
  });

  it("comes along: an account's coins that hadn't been sent yet, once", async () => {
    use(old);
    const reza = mem.users.find((u) => u.username === 'reza')!.id;
    // As the old game left it: earned 600 more, and bought a Tiba, without a connection.
    const was = serverSave(reza);
    const progress = { ...was, bank: was.bank + 600 - price(TIBA), owned: [...was.owned, TIBA] };
    old.setItem(`road-atlas.user.${reza}`, JSON.stringify({ progress, base: was, revision: mem.saves.get(reza)!.revision, dirty: true }));
    expect(storage.loadSave().bank).toBe(progress.bank);
    // (Read twice before it's sent: still one claim.)
    expect(storage.accountCopy(reza).carried).toEqual(storage.accountCopy(reza).carried);
    await sync.refresh();
    expect(serverSave(reza)).toMatchObject({ bank: progress.bank, owned: [STARTER, PRIDE, TIBA] });
    await sync.refresh();
    expect(serverBank(reza)).toBe(progress.bank);
    expect(storage.accountCopy(reza)).toMatchObject({ claims: [], carried: [], dirty: false });
  });
});
