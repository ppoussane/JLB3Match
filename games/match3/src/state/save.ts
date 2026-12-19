import { MAX_TARKIB_COINS, winCoins } from '../content/coins';
import type { CoinBalance, CoinOp, LevelProgress, PlayerDef, RunFinishResponse, TeamDef, UserInfo } from '../content/types';
import type { LevelDef } from '../core/types';
import { api } from './api';

/**
 * Saved on the device: the chosen team, coins and boosters, sound, each team's line-up, the account of a
 * signed-in player, and progress. A guest's progress and coins live here; a signed-in player's come from the server.
 */
export type BoosterId = 'card' | 'sub' | 'kick' | 'moves';
export const BOOSTER_IDS: readonly BoosterId[] = ['card', 'sub', 'kick', 'moves'];

export interface Account {
  token: string;
  user: UserInfo;
}

export interface SaveData {
  /** Team id (saves from before accounts stored the team's slug). */
  team: number | string | null;
  /** A guest's progress, by level id. */
  stars: Record<number, number>;
  best: Record<number, number>;
  /** Fastest win on each level, in seconds. */
  bestTime: Record<number, number>;
  /** A guest's coins. A signed-in player's are in their account (`wallets`); a guest's go there when they sign in. */
  coins: number;
  boosters: Record<BoosterId, number>;
  muted: boolean;
  account: Account | null;
  /** The signed-in player's progress from the server, by level id. */
  remote: Record<number, LevelProgress>;
  /** Each team's line-up: player ids in tile order. */
  lineups: Record<number, number[]>;
  /** The season last shown on the map. */
  season: number | null;
  /** The coins of each account signed in here, by user id (state/wallet.ts keeps them in step with the server). */
  wallets: Record<number, AccountCoins>;
}

/** An account's coins as this device knows them: the balance the server last sent, and the changes made here since. */
export interface AccountCoins extends CoinBalance {
  /** Changes the server hasn't confirmed yet, oldest first; each counts once however often it is sent. */
  pending: CoinOp[];
  /** Gifts shown here that the server hasn't heard about yet. */
  seen: number[];
}

const KEY = 'matchday.save.v2';
/** The prototype's save: its coins, boosters, sound and team carry over (its levels don't exist any more). */
const OLD_KEY = 'matchday.save.v1';

const DEFAULTS: SaveData = {
  team: null,
  stars: {},
  best: {},
  bestTime: {},
  coins: 0,
  boosters: { card: 3, sub: 3, kick: 2, moves: 2 },
  muted: false,
  account: null,
  remote: {},
  lineups: {},
  season: null,
  wallets: {},
};

function load(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const data = JSON.parse(raw) as Partial<SaveData> & { takenGifts?: unknown };
      delete data.takenGifts; // gifts as the game picked them up on 2026-12-13, before coins followed the account
      return { ...structuredClone(DEFAULTS), ...data, boosters: { ...DEFAULTS.boosters, ...data.boosters } };
    }
    const old = localStorage.getItem(OLD_KEY);
    if (old) {
      const data = JSON.parse(old) as Partial<SaveData> & { boosters?: Record<string, number> };
      const boosters: Record<string, number> = { ...DEFAULTS.boosters, ...data.boosters };
      if (typeof boosters.time === 'number') {
        boosters.moves = boosters.time;
        delete boosters.time;
      }
      return {
        ...structuredClone(DEFAULTS),
        team: data.team ?? null,
        coins: data.coins ?? 0,
        muted: data.muted ?? false,
        boosters: boosters as Record<BoosterId, number>,
      };
    }
  } catch {
    // storage blocked or corrupt: start fresh
  }
  return structuredClone(DEFAULTS);
}

export const save: SaveData = load();

export function persist(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    // ignore (private mode etc.)
  }
}

/**
 * The account signed in on this site, shared by every game the server hosts (Matchday at /, Road Atlas at
 * /race/), so signing in or out in one game does the same in the others. undefined: never written yet.
 */
const SESSION_KEY = 'games.session';

function readSession(): Account | null | undefined {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw === null) return undefined;
    const v = JSON.parse(raw) as Partial<Account> | null;
    return v && typeof v.token === 'string' && v.user ? (v as Account) : null;
  } catch {
    return undefined;
  }
}

function writeSession(account: Account | null): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(account));
  } catch {
    // ignore (private mode etc.)
  }
}

{
  const shared = readSession();
  if (shared === undefined) {
    // First start since the games shared their sign-in: share this one.
    if (save.account) writeSession(save.account);
  } else if (shared?.token !== save.account?.token) {
    save.account = shared;
    save.remote = {};
    if (shared) save.team = shared.user.teamId ?? save.team;
    persist();
  }
}
api.setToken(save.account?.token ?? null);

export const signedIn = (): boolean => !!save.account;

// ---------------------------------------------------------------- coins

const coinListeners = new Set<() => void>();

/** Calls `fn` whenever the coins change (for a screen showing them); returns the way to stop. */
export function onCoinsChanged(fn: () => void): () => void {
  coinListeners.add(fn);
  return () => {
    coinListeners.delete(fn);
  };
}

export function coinsChanged(): void {
  for (const fn of coinListeners) fn();
}

function keepInRange(n: number): number {
  return Math.min(MAX_TARKIB_COINS, Math.max(0, Math.floor(n) || 0));
}

/** An account's coins on this device (a fresh one for an account not seen here before). */
export function walletOf(userId: number): AccountCoins {
  return (save.wallets[userId] ??= { coins: 0, revision: 0, pending: [], seen: [] });
}

/** The player's coins: a guest's, or a signed-in player's: their account's, with the changes made here not sent yet. */
export function coins(): number {
  if (!save.account) return keepInRange(save.coins);
  const w = save.wallets[save.account.user.id];
  return w ? keepInRange(w.pending.reduce((sum, op) => sum + op.delta, w.coins)) : 0;
}

/** Takes an account's balance from the server, unless this device has already heard a newer one. */
export function takeBalance(userId: number, balance: CoinBalance): void {
  const w = walletOf(userId);
  if (balance.revision < w.revision) return;
  w.coins = balance.coins;
  w.revision = balance.revision;
}

/** An id for a change, unique enough that no two devices ever make the same one. */
function newOpId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}-${Math.random().toString(36).slice(2, 12)}`;
}

function addOp(op: Omit<CoinOp, 'id'>): void {
  if (save.account) walletOf(save.account.user.id).pending.push({ id: newOpId(), ...op });
}

/** A guest's coins go into the account they sign in to (the server adds them once). Returns whether there were any. */
function moveGuestCoins(): boolean {
  const n = keepInRange(save.coins);
  if (!save.account || n === 0) return false;
  addOp({ kind: 'import', delta: n });
  save.coins = 0;
  return true;
}

/** Pays for something: the caller has checked there are enough (coins()). */
export function spendCoins(n: number, ref: string): void {
  if (save.account) addOp({ kind: 'spend', delta: -n, ref });
  else save.coins = keepInRange(save.coins - n);
  persist();
  coinsChanged();
}

// Coins a player had on this device while signed in, before they followed the account, go into it now.
if (moveGuestCoins()) persist();

export function setAccount(account: Account | null): void {
  save.account = account;
  save.remote = {};
  api.setToken(account?.token ?? null);
  // Accounts made in Road Atlas have no club yet: keep the one picked on this device.
  if (account) save.team = account.user.teamId ?? save.team;
  moveGuestCoins();
  persist();
  writeSession(account);
  coinsChanged();
}

/** New details for the signed-in player (e.g. after picking a club), shared with the other games. */
export function updateAccountUser(user: UserInfo): void {
  if (!save.account) return;
  save.account = { ...save.account, user };
  persist();
  writeSession(save.account);
}

/** Takes the signed-in player's details and progress from the server (GET /api/me). */
export async function refreshAccount(): Promise<void> {
  if (!save.account) return;
  try {
    const me = await api.me();
    let user = me.user;
    // An account made in Road Atlas gets the club picked on this device.
    if (user.teamId === null && typeof save.team === 'number') {
      const mine = user;
      user = await api.setTeam(save.team).then((r) => r.user, () => mine);
    }
    save.account = { ...save.account, user };
    save.team = user.teamId ?? save.team;
    save.remote = Object.fromEntries(me.progress.map((p) => [p.levelId, p]));
    persist();
    writeSession(save.account);
  } catch (e) {
    // A token the server no longer accepts means signing in again; offline keeps the saved state.
    if ((e as { status?: number }).status === 401) setAccount(null);
  }
}

/** Stars earned on a level (0: not won yet). */
export function starsOn(levelId: number): number {
  return save.account ? (save.remote[levelId]?.stars ?? 0) : (save.stars[levelId] ?? 0);
}

export const isWon = (levelId: number): boolean => starsOn(levelId) > 0;

export function bestOn(levelId: number): number {
  return save.account ? (save.remote[levelId]?.bestScore ?? 0) : (save.best[levelId] ?? 0);
}

/**
 * Whether the player may start the level at `index` in a season: the first, one after a level they've won, and
 * any they've won already (so a level added in the middle of a season doesn't lock the ones after it).
 */
export function isUnlocked(levels: readonly LevelDef[], index: number): boolean {
  return index === 0 || isWon(levels[index]?.id ?? -1) || isWon(levels[index - 1]?.id ?? -1);
}

/** The level a player would play next in a season: the first one they may start and haven't won (or the last). */
export function nextIn(levels: readonly LevelDef[]): number {
  const i = levels.findIndex((l, k) => !isWon(l.id) && isUnlocked(levels, k));
  return i >= 0 ? i : levels.length - 1;
}

export interface LevelReward {
  stars: number;
  newBest: boolean;
  firstWin: boolean;
  coins: number;
  gift: BoosterId | null;
}

/**
 * Records a win and hands out rewards: coins for every win, a booster gift for a first win. A guest's coins are added
 * here. A signed-in player's go into their account: `verified` is what the server answered about the run (it added
 * them itself), and when it didn't hear about the run, the game sends them as a change named `ref` (the run or level).
 */
export function recordWin(
  levelId: number,
  total: number,
  stars: number,
  seconds: number,
  giftRoll: number,
  verified: RunFinishResponse | null = null,
  ref = `level:${levelId}`,
): LevelReward {
  const firstWin = !isWon(levelId);
  const newBest = total > bestOn(levelId);
  save.stars[levelId] = Math.max(save.stars[levelId] ?? 0, stars);
  save.best[levelId] = Math.max(save.best[levelId] ?? 0, total);
  save.bestTime[levelId] = Math.min(save.bestTime[levelId] ?? Infinity, Math.round(seconds * 100) / 100);
  if (save.account) {
    const p = save.remote[levelId];
    save.remote[levelId] = {
      levelId,
      bestScore: Math.max(p?.bestScore ?? 0, total),
      stars: Math.max(p?.stars ?? 0, stars),
      bestSeconds: Math.min(p?.bestSeconds ?? Infinity, Math.round(seconds * 100) / 100),
    };
  }
  let coins = winCoins(stars, firstWin);
  if (!save.account) save.coins = keepInRange(save.coins + coins);
  else if (!verified) addOp({ kind: 'win', delta: coins, ref });
  else {
    coins = verified.coins?.earned ?? 0;
    if (verified.coins) takeBalance(save.account.user.id, verified.coins);
  }
  const gift = firstWin ? BOOSTER_IDS[Math.floor(giftRoll * BOOSTER_IDS.length) % BOOSTER_IDS.length] : null;
  if (gift) save.boosters[gift]++;
  persist();
  coinsChanged();
  return { stars, newBest, firstWin, coins, gift };
}

/**
 * The team's line-up for a level with `count` tile types: the players picked last time, topped up with
 * the rest of the squad in order.
 */
export function lineupFor(team: TeamDef, count: number): PlayerDef[] {
  const byId = new Map(team.players.map((p) => [p.id, p]));
  const picked = (save.lineups[team.id] ?? []).map((id) => byId.get(id)).filter((p): p is PlayerDef => !!p);
  const rest = team.players.filter((p) => !picked.includes(p));
  return [...picked, ...rest].slice(0, count);
}

export function saveLineup(team: TeamDef, players: PlayerDef[]): void {
  // Keep players picked before beyond this level's count, so a 6-player level remembers the sixth.
  const ids = players.map((p) => p.id);
  const before = (save.lineups[team.id] ?? []).filter((id) => !ids.includes(id));
  save.lineups[team.id] = [...ids, ...before].slice(0, 6);
  persist();
}
