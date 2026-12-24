/**
 * Jaddeh's coins. The server keeps every player's count, and a save (PUT /api/race/save, routes/race.ts) can't set it:
 * it brings the runs whose coins the server hasn't counted yet (claims), and what was bought on the device.
 *
 * - Each claim counts once, by the key the device made for it. A run the server opened (POST /runs) counts at most the
 *   coins on its level's road up to where it ended, plus stunt bonuses for its time on the server's clock. A run the
 *   server didn't see (played offline) gets the same caps on the device's clock, and only counts within the offline
 *   allowance; the rest waits for a later save. What it cost to carry a run on (game/continues.ts) comes off.
 * - Then whatever the save brings that costs coins is charged at the game's prices. What the balance can't pay for is
 *   refused: left out of the saved copy, for the device to take back.
 *
 * Games from before this don't send claims, only their own coin number: countOldSave.
 *
 * The rules shared with the game are in @race/net/wallet. Every change is logged in race_wallet_log.
 */
import { cleanSettings, trackFor, userLevelNumber } from '@race/game/userLevels';
import { cleanProgress, MAX_BANK, MAX_DISTANCE, takeSave } from '@race/net/progress';
import type { RaceCarryClaim, RaceEndReason, RaceItem, RaceProgress, RaceRunClaim, RaceRunResult, RaceWaiting } from '@race/net/types';
import {
  bonusCap,
  CARRIED_ALLOWANCE,
  CARRIED_UNTIL,
  CLAIM_KEY_RE,
  coinCap,
  continuesCost,
  GUEST_KEY_RE,
  itemsBetween,
  itemsCost,
  MAX_CARRIED,
  MAX_CLAIMS,
  MAX_CONTINUES,
  OFFLINE_ALLOWANCE,
  OFFLINE_WINDOW_MS,
  payFor,
  runValue,
  withoutItems,
} from '@race/net/wallet';
import { challengeRun, challengeWins } from './challenges';
import type { Queryable } from './db';
import { HttpError, invalid } from './errors';
import { json } from './model';
import { maxRunDistance, raceCar, raceLevel, raceRank } from './race';
import { hashToken } from './security';
import { int, num, obj, oneOf, str } from './validate';
import { logCoins, type WalletKind } from './wallet';

/** quit: Save and quit in the pause menu (the run counts as far as it got). */
export const REASONS: readonly RaceEndReason[] = ['fuel', 'wreck', 'flip', 'quit'];
/** What a run may say it took at most, in seconds (a week: a game left paused). */
const MAX_RUN_SECONDS = 7 * 24 * 3600;
const MAX_RUN_COINS = 10_000_000;

// ---------------------------------------------------------------- runs

export interface RunRow {
  id: number;
  /** null: a guest's run nobody has brought into an account yet. */
  user_id: number | null;
  guest_hash: string | null;
  level_id: string;
  car_id: string;
  started_at: Date;
  finished_at: Date | null;
  status: 'started' | 'finished' | 'rejected';
  distance: number | null;
  coins: number | null;
  bonus: number | null;
  /** Set when a game that doesn't send claims finished the run: what its saves can still count of it. */
  credit: number | null;
}

export interface RunFinish {
  distance: number;
  coins: number;
  bonus: number;
  reason: RaceEndReason;
}

export const findRun = (q: Queryable, id: number, lock = false): Promise<RunRow | undefined> =>
  q.one<RunRow>(
    `SELECT id, user_id, guest_hash, level_id, car_id, started_at, finished_at, status, distance, coins, bonus, credit FROM race_runs WHERE id = ?${lock ? ' FOR UPDATE' : ''}`,
    [id],
  );

/** A guest's id from a request (RaceRunStart.guestKey), hashed the way race_runs keeps it. */
export const guestHash = (v: unknown): string => hashToken(str(v, 'guestKey', { min: 32, max: 32, pattern: GUEST_KEY_RE, hint: 'guestKey must be 32 hex digits.' }));

/** Whether a run is this player's, or the guest's whose id hashes to `guest`. */
export const runBelongs = (run: RunRow, userId: number | null, guest: string | null): boolean =>
  run.user_id !== null ? run.user_id === userId : guest !== null && run.guest_hash === guest;

/** Seconds from a run's start to `end`, on the server's clock. */
export const runSeconds = (run: RunRow, end: Date): number => Math.max(0, (end.getTime() - new Date(run.started_at).getTime()) / 1000);

/** A level's road, for counting the coins on it: one of the game's levels, or a player's (whatever its status now). */
async function runTrack(q: Queryable, levelId: string): Promise<{ seed: number; length: number } | null> {
  const level = raceLevel(levelId);
  if (level) return level.track;
  const n = userLevelNumber(levelId);
  if (n === null) return null;
  const row = await q.one<{ settings: unknown }>('SELECT settings FROM race_levels WHERE id = ?', [n]);
  const settings = row ? cleanSettings(json(row.settings)) : null;
  return settings ? trackFor(settings) : null;
}

/** What a run counts for (see runValue in @race/net/wallet). */
async function valueOf(q: Queryable, levelId: string, f: Pick<RunFinish, 'distance' | 'coins' | 'bonus'>, seconds: number): Promise<number> {
  const track = await runTrack(q, levelId);
  return track ? runValue(track, f.distance, seconds, f.coins, f.bonus) : 0;
}

/** What a run finished by a game that doesn't send claims can bring: such a game sends its coins and bonuses together. */
export async function creditFor(q: Queryable, run: RunRow, f: RunFinish, seconds: number): Promise<number> {
  const track = await runTrack(q, run.level_id);
  return track ? Math.min(f.coins, coinCap(track, f.distance) + bonusCap(seconds, f.distance)) : 0;
}

/** Marks a run whose distance isn't possible in its time: it isn't on the leaderboards. */
export async function rejectRun(q: Queryable, run: RunRow, f: RunFinish, t: Date): Promise<void> {
  await q.run("UPDATE race_runs SET status = 'rejected', finished_at = ?, distance = ?, coins = ?, bonus = ?, reason = ? WHERE id = ? AND status = 'started'", [
    t,
    f.distance,
    f.coins,
    f.bonus,
    f.reason,
    run.id,
  ]);
}

/** A run just finished: the answer for the device, and what bestPassed (notifications.ts) needs to tell the players it went past. */
export interface FinishedRun {
  result: RaceRunResult;
  levelId: string;
  distance: number;
  /** The player's best before it. */
  before: number;
  /** Players who lost a challenge to it. */
  beaten: number[];
}

/**
 * Finishes a run whose distance has been checked against its time: records it, raises the player's best on its level and
 * wins the challenges it beats (guests have neither). Call it in a transaction.
 */
export async function finishRun(q: Queryable, run: RunRow, f: RunFinish, t: Date, credit: number | null = null): Promise<FinishedRun> {
  const done = await q.run(
    "UPDATE race_runs SET status = 'finished', finished_at = ?, distance = ?, coins = ?, bonus = ?, credit = ?, reason = ? WHERE id = ? AND status = 'started'",
    [t, f.distance, f.coins, f.bonus, credit, f.reason, run.id],
  );
  const { user_id: userId, level_id: levelId } = run;
  const { distance } = f;
  if (done.affectedRows !== 1) {
    // Finished since it was read: sent twice at once, or a save brought it just now.
    const other = await findRun(q, run.id);
    if (!other || !finishedAt(other, distance)) throw new HttpError(409, 'run_finished', 'This run has already been sent.');
    return { result: await finishedResult(q, other), levelId, distance, before: distance, beaten: [] };
  }
  if (userId === null) return { result: { best: distance, newBest: false, rank: null }, levelId, distance, before: 0, beaten: [] };

  // The first run on a level goes in before the best is locked (see lockSave in wallet.ts for why).
  if (distance > 0) {
    await q.run('INSERT INTO race_bests (user_id, level_id, distance, car_id, run_id, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE user_id = user_id', [
      userId,
      levelId,
      distance,
      run.car_id,
      run.id,
      t,
    ]);
  }
  const own = await q.one<{ distance: number; run_id: number | null }>('SELECT distance, run_id FROM race_bests WHERE user_id = ? AND level_id = ? FOR UPDATE', [userId, levelId]);
  const first = own?.run_id === run.id;
  const before = own && !first ? Number(own.distance) : 0;
  const newBest = distance > before;
  if (newBest && !first) {
    await q.run('UPDATE race_bests SET distance = ?, car_id = ?, run_id = ?, updated_at = ? WHERE user_id = ? AND level_id = ?', [
      distance,
      run.car_id,
      run.id,
      t,
      userId,
      levelId,
    ]);
  }
  const best = Math.max(before, distance);
  const rank = best > 0 ? await raceRank(q, levelId, best) : null;
  // Challenges the player is taking on here: this run may beat one.
  const won = await challengeRun(q, userId, levelId, distance, new Date(run.started_at), t);
  const result: RaceRunResult = { best, newBest, rank, ...(won.wins.length > 0 ? { challenges: won.wins, wins: await challengeWins(q, userId) } : {}) };
  return { result, levelId, distance, before, beaten: won.beaten };
}

export const finishedAt = (run: RunRow, distance: number): boolean => run.status === 'finished' && Number(run.distance) === distance;

/** The answer for a run that is finished already (its finish sent again, or a save got here first and finished it). */
export async function finishedResult(q: Queryable, run: RunRow): Promise<RaceRunResult> {
  const distance = Number(run.distance ?? 0);
  if (run.user_id === null) return { best: distance, newBest: false, rank: null };
  const row = await q.one<{ distance: number; run_id: number | null }>('SELECT distance, run_id FROM race_bests WHERE user_id = ? AND level_id = ?', [run.user_id, run.level_id]);
  const best = Math.max(distance, Number(row?.distance ?? 0));
  return { best, newBest: row?.run_id === run.id, rank: best > 0 ? await raceRank(q, run.level_id, best) : null };
}

// ---------------------------------------------------------------- what a save brings

const claimKey = (v: unknown): string => str(v, 'key', { min: 8, max: 64, pattern: CLAIM_KEY_RE });

function list(raw: unknown, label: string, max: number): unknown[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > max) throw invalid(`${label} must be a list of at most ${max}.`);
  return raw;
}

/** The runs a save brings (RaceSavePut.runs), checked. */
export const parseClaims = (raw: unknown): RaceRunClaim[] =>
  list(raw, 'runs', MAX_CLAIMS).map((v): RaceRunClaim => {
    const c = obj(v, 'Each run');
    return {
      key: claimKey(c.key),
      ...(c.runId === undefined ? {} : { runId: int(c.runId, 'runId', 1, Number.MAX_SAFE_INTEGER) }),
      ...(c.guestKey === undefined ? {} : { guestKey: str(c.guestKey, 'guestKey', { min: 32, max: 32, pattern: GUEST_KEY_RE }) }),
      levelId: str(c.levelId, 'levelId', { min: 1, max: 40 }),
      carId: str(c.carId, 'carId', { min: 1, max: 40 }),
      distance: int(c.distance, 'distance', 0, MAX_DISTANCE),
      coins: int(c.coins, 'coins', 0, MAX_RUN_COINS),
      bonus: int(c.bonus, 'bonus', 0, MAX_RUN_COINS),
      reason: oneOf(c.reason, 'reason', REASONS),
      seconds: Math.min(MAX_RUN_SECONDS, num(c.seconds, 'seconds', 0, Number.MAX_VALUE)),
      continues: list(c.continues, 'continues', MAX_CONTINUES).map((d) => int(d, 'continues', 0, MAX_DISTANCE)),
    };
  });

/** The coins a save brings without their runs (RaceSavePut.carried), checked. */
export const parseCarried = (raw: unknown): RaceCarryClaim[] =>
  list(raw, 'carried', MAX_CARRIED).map((v) => {
    const c = obj(v, 'Each carried entry');
    return { key: claimKey(c.key), coins: int(c.coins, 'coins', 0, MAX_BANK) };
  });

/** A player's coins while a save is taken in: every change is logged, and what the server didn't see is held to its allowances. */
class Purse {
  private constructor(
    private readonly q: Queryable,
    private readonly userId: number,
    private readonly now: Date,
    public coins: number,
    /** Room left in the allowances (net/wallet.ts). */
    private offline: number,
    private carried: number,
  ) {}

  static async open(q: Queryable, userId: number, coins: number, now: Date): Promise<Purse> {
    const used = await q.one<{ offline: number | string; carried: number | string }>(
      `SELECT COALESCE(SUM(CASE WHEN kind = 'offline_run' AND created_at > ? THEN delta ELSE 0 END), 0) AS offline,
              COALESCE(SUM(CASE WHEN kind = 'carried' THEN delta ELSE 0 END), 0) AS carried
         FROM race_wallet_log WHERE user_id = ? AND kind IN ('offline_run', 'carried')`,
      [new Date(now.getTime() - OFFLINE_WINDOW_MS), userId],
    );
    const room = (allowance: number, taken: unknown): number => Math.max(0, allowance - Number(taken ?? 0));
    return new Purse(q, userId, now, coins, room(OFFLINE_ALLOWANCE, used?.offline), now.getTime() < CARRIED_UNTIL ? room(CARRIED_ALLOWANCE, used?.carried) : 0);
  }

  private log(delta: number, kind: WalletKind, ref: string): Promise<void> {
    return logCoins(this.q, this.userId, delta, kind, ref.slice(0, 64), this.now);
  }

  async add(coins: number, kind: WalletKind, ref: string): Promise<void> {
    if (coins <= 0) return;
    this.coins = Math.min(MAX_BANK, this.coins + coins);
    await this.log(coins, kind, ref);
  }

  /** Takes coins out as far as there are any, and says how many that was. */
  async take(coins: number, kind: WalletKind, ref: string): Promise<number> {
    const paid = Math.min(coins, this.coins);
    if (paid <= 0) return 0;
    this.coins -= paid;
    await this.log(-paid, kind, ref);
    return paid;
  }

  /** Adds coins the server saw no run for, as far as the allowances go, and says how many that was. */
  async addUnseen(coins: number, ref: string, carried: boolean): Promise<number> {
    const before = carried ? Math.min(coins, this.carried) : 0;
    const offline = Math.min(coins - before, this.offline);
    this.carried -= before;
    this.offline -= offline;
    await this.add(before, 'carried', ref);
    await this.add(offline, 'offline_run', ref);
    return before + offline;
  }
}

const saveClaim = (q: Queryable, userId: number, key: string, runId: number | null, value: number, counted: number, now: Date): Promise<unknown> =>
  q.run('INSERT INTO race_claims (user_id, claim_key, run_id, value, counted, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    userId,
    key,
    runId,
    value,
    counted,
    now,
    now,
  ]);

/**
 * What a claim is worth as a run the server opened (locked), before what carrying it on cost. Finishes the run if its
 * finish never came. Null when the server can't take it as that run: too far for its time on the server's clock.
 */
async function seenValue(q: Queryable, userId: number, run: RunRow, c: RaceRunClaim, now: Date, finished: FinishedRun[]): Promise<number | null> {
  if (run.status === 'rejected') return null;
  const f: RunFinish = { distance: c.distance, coins: c.coins, bonus: c.bonus, reason: c.reason };
  let seconds: number;
  if (run.status === 'finished') {
    f.distance = Number(run.distance ?? 0);
    seconds = run.finished_at ? runSeconds(run, new Date(run.finished_at)) : 0;
  } else {
    seconds = Math.min(c.seconds, runSeconds(run, now));
    if (f.distance > maxRunDistance(run.car_id, seconds)) return null;
    finished.push(await finishRun(q, run, f, now));
  }
  if (run.user_id === null) await q.run('UPDATE race_runs SET user_id = ? WHERE id = ? AND user_id IS NULL', [userId, run.id]);
  const value = await valueOf(q, run.level_id, f, seconds);
  if (run.credit === null) return value;
  // A run counts as a claim or as an old game's credit (countOldSave), not as both.
  await q.run('UPDATE race_runs SET credit = 0 WHERE id = ?', [run.id]);
  return Math.min(value, Number(run.credit));
}

/** What a claim is worth as a run the server didn't see: the same caps, on the device's clock. */
const unseenValue = async (q: Queryable, c: RaceRunClaim): Promise<number> =>
  raceCar(c.carId) && c.distance <= maxRunDistance(c.carId, c.seconds) ? valueOf(q, c.levelId, c, c.seconds) : 0;

export interface Counted {
  /** The balance after the claims. */
  bank: number;
  /** What became of each claim (see RaceSaveResult). */
  settled: string[];
  waiting: RaceWaiting[];
  /** Runs these claims finished: to tell the players they went past, once the save is in. */
  finished: FinishedRun[];
}

/**
 * Counts the claims a save brings into `bank`, oldest first. Call it in the save's transaction, with the save locked (so
 * one player's saves are counted one at a time).
 */
export async function countClaims(q: Queryable, userId: number, bank: number, runs: RaceRunClaim[], carried: RaceCarryClaim[], now: Date): Promise<Counted> {
  const purse = await Purse.open(q, userId, bank, now);
  const out: Counted = { bank, settled: [], waiting: [], finished: [] };

  /** Counts `coins` the server saw no run for, as far as the allowances go (the rest waits), and says how many that was. */
  const count = async (key: string, coins: number, isRun: boolean): Promise<number> => {
    const counted = await purse.addUnseen(coins, `${isRun ? 'claim' : 'carried'}:${key}`, !isRun);
    if (counted < coins) out.waiting.push({ key, left: coins - counted });
    else out.settled.push(key);
    return counted;
  };
  /** A claim that came before: only what had to wait is still to count. */
  const again = async (key: string, isRun: boolean): Promise<boolean> => {
    const row = await q.one<{ value: number; counted: number }>('SELECT value, counted FROM race_claims WHERE user_id = ? AND claim_key = ?', [userId, key]);
    if (!row) return false;
    const more = await count(key, Number(row.value) - Number(row.counted), isRun);
    if (more > 0) await q.run('UPDATE race_claims SET counted = counted + ?, updated_at = ? WHERE user_id = ? AND claim_key = ?', [more, now, userId, key]);
    return true;
  };

  for (const c of runs) {
    if (await again(c.key, true)) continue;
    const cost = continuesCost(c.continues);
    const run = c.runId === undefined ? undefined : await findRun(q, c.runId, true);
    // This player's run, or one they played as a guest on this device (its guest id).
    if (run && runBelongs(run, userId, c.guestKey ? hashToken(c.guestKey) : null)) {
      if (await q.one('SELECT claim_key FROM race_claims WHERE run_id = ?', [run.id])) {
        // A run counts once, whatever key it comes with.
        out.settled.push(c.key);
        continue;
      }
      const value = await seenValue(q, userId, run, c, now, out.finished);
      if (value !== null) {
        await saveClaim(q, userId, c.key, run.id, value, value, now);
        await purse.add(value, 'run', `run:${run.id}`);
        await purse.take(cost, 'continue', `run:${run.id}`);
        out.settled.push(c.key);
        continue;
      }
    }
    const worth = (await unseenValue(q, c)) - cost;
    if (worth > 0) {
      const counted = await count(c.key, worth, true);
      if (counted > 0) await saveClaim(q, userId, c.key, null, worth, counted, now);
    } else {
      // It brought no more than carrying it on cost: the rest of that comes out of the balance.
      if ((await purse.take(-worth, 'continue', `claim:${c.key}`)) > 0) await saveClaim(q, userId, c.key, null, 0, 0, now);
      out.settled.push(c.key);
    }
  }
  for (const c of carried) {
    if (await again(c.key, false)) continue;
    const counted = await count(c.key, c.coins, false);
    if (counted > 0) await saveClaim(q, userId, c.key, null, c.coins, counted, now);
  }
  out.bank = purse.coins;
  return out;
}

/** What the server has counted of these claims already (for a 409 answer: an earlier save of them got through). */
export async function claimsSoFar(q: Queryable, userId: number, keys: string[]): Promise<Pick<Counted, 'settled' | 'waiting'>> {
  const rows =
    keys.length > 0
      ? await q.rows<{ claim_key: string; value: number; counted: number }>(
          `SELECT claim_key, value, counted FROM race_claims WHERE user_id = ? AND claim_key IN (${keys.map(() => '?').join(', ')})`,
          [userId, ...keys],
        )
      : [];
  const left = (r: { value: number; counted: number }): number => Number(r.value) - Number(r.counted);
  return { settled: rows.filter((r) => left(r) <= 0).map((r) => r.claim_key), waiting: rows.filter((r) => left(r) > 0).map((r) => ({ key: r.claim_key, left: left(r) })) };
}

/**
 * A save from a game that sends no claims, only its own coin number: the app of 24 December 2026 and before, or a page
 * left open since. What it says it earned since the stored copy counts from the runs it finished on the server (their
 * credit), then within the allowances. The game keeps showing its own number and sends it again, so what is held back
 * comes with a later save. (Once nobody plays those versions, this and race_runs.credit can go.)
 */
export async function countOldSave(q: Queryable, userId: number, stored: RaceProgress, incoming: RaceProgress, revision: number, now: Date): Promise<number> {
  const purse = await Purse.open(q, userId, stored.bank, now);
  const ref = `save:${revision}`;
  let earned = incoming.bank - stored.bank + itemsCost(itemsBetween(stored, takeSave(stored, incoming)));
  // Less than before, and not for something bought: a run carried on for coins.
  if (earned < 0) await purse.take(-earned, 'continue', ref);
  if (earned <= 0) return purse.coins;
  const runs = await q.rows<{ id: number; credit: number }>('SELECT id, credit FROM race_runs WHERE user_id = ? AND credit > 0 ORDER BY id FOR UPDATE', [userId]);
  for (const run of runs) {
    if (earned === 0) break;
    const coins = Math.min(earned, Number(run.credit));
    await q.run('UPDATE race_runs SET credit = credit - ? WHERE id = ?', [coins, run.id]);
    await purse.add(coins, 'run', `run:${run.id}`);
    earned -= coins;
  }
  if (earned > 0) await purse.addUnseen(earned, ref, true);
  return purse.coins;
}

// ---------------------------------------------------------------- purchases

/** What was bought, for the log: car:toyota-corolla, level:tokyo, upgrade:toyota-corolla:engine:3, finish:toyota-corolla:chrome. */
function itemRef(i: RaceItem): string {
  if (i.kind === 'level') return `level:${i.level}`;
  if (i.kind === 'car') return `car:${i.car}`;
  return (i.kind === 'upgrade' ? `upgrade:${i.car}:${i.upgrade}:${i.level}` : `finish:${i.car}:${i.finish}`).slice(0, 64);
}

/**
 * Takes a save into the stored copy and charges what it bought out of `bank`. Returns the copy to keep (without what
 * couldn't be paid for, and with the coins left) and what was refused. Call it in the save's transaction.
 */
export async function chargeSave(
  q: Queryable,
  userId: number,
  stored: RaceProgress,
  incoming: RaceProgress,
  bank: number,
  now: Date,
): Promise<{ progress: RaceProgress; refused: RaceItem[] }> {
  const taken = takeSave(stored, incoming);
  const { kept, refused, spent } = payFor(bank, itemsBetween(stored, taken));
  for (const item of kept) if (item.price > 0) await logCoins(q, userId, -item.price, 'shop', itemRef(item), now);
  return { progress: cleanProgress({ ...withoutItems(taken, refused, stored), bank: bank - spent }), refused };
}
