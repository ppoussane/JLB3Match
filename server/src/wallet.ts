/**
 * Coin changes the server makes outside a save (coins bought, players' levels bought, creators' shares, admins' gifts and
 * test coins), written into the player's saved progress (race_saves) inside the caller's transaction. Every change raises
 * the save's revision, so the player's devices take it in at their next sync (net/sync.ts merges it with their own
 * changes), and is logged in race_wallet_log. The coins a save brings and spends are race-coins.ts's.
 */
import { cleanProgress, freshProgress, MAX_BANK } from '@race/net/progress';
import type { RaceProgress, RaceSaveResponse } from '@race/net/types';
import type { Queryable } from './db';
import { HttpError } from './errors';
import { json } from './model';

/**
 * Why coins changed (race_wallet_log.kind).
 * purchase: bought with money; level_unlock, level_earning: a player's level bought, and its creator's share; admin_grant:
 * given by an admin; test_coins: an admin's own, for trying the game out. The rest come with a save (race-coins.ts): run,
 * offline_run: coins of a run the server saw, or didn't; carried: from before the server kept the coins; shop: something
 * bought in the game; continue: a run carried on.
 */
export type WalletKind = 'purchase' | 'level_unlock' | 'level_earning' | 'admin_grant' | 'run' | 'offline_run' | 'carried' | 'shop' | 'continue' | 'test_coins';

/** Writes a coin change into race_wallet_log (the caller changes the save). */
export async function logCoins(q: Queryable, userId: number, delta: number, kind: WalletKind, ref: string, now: Date): Promise<void> {
  await q.run('INSERT INTO race_wallet_log (user_id, delta, kind, ref, created_at) VALUES (?, ?, ?, ?, ?)', [userId, delta, kind, ref, now]);
}

/** A player's saved progress as it is (a fresh one when nothing is saved yet). */
export async function readSave(q: Queryable, userId: number): Promise<RaceSaveResponse> {
  const row = await q.one<{ progress: unknown; revision: number; updated_at: Date }>('SELECT progress, revision, updated_at FROM race_saves WHERE user_id = ?', [userId]);
  return row
    ? { progress: cleanProgress(json(row.progress)), revision: Number(row.revision), updatedAt: new Date(row.updated_at).toISOString() }
    : { progress: null, revision: 0, updatedAt: null };
}

export class NotEnoughCoins extends HttpError {
  constructor(need: number, have: number) {
    super(409, 'not_enough_coins', `You need ${need.toLocaleString('en')} coins; your account has ${have.toLocaleString('en')}.`, { need, have });
  }
}

/**
 * Adds `delta` coins (negative: spends them) to a player's saved progress and returns the new save. Throws
 * NotEnoughCoins rather than going below zero. Call it in a transaction.
 */
export async function changeCoins(
  q: Queryable,
  userId: number,
  delta: number,
  kind: WalletKind,
  ref: string,
  now: Date,
): Promise<RaceSaveResponse> {
  const row = await q.one<{ progress: unknown; revision: number }>('SELECT progress, revision, updated_at FROM race_saves WHERE user_id = ? FOR UPDATE', [userId]);
  const current: RaceProgress = row ? cleanProgress(json(row.progress)) : freshProgress();
  const bank = current.bank + delta;
  if (bank < 0) throw new NotEnoughCoins(-delta, current.bank);
  const progress = cleanProgress({ ...current, bank: Math.min(MAX_BANK, bank) });
  const revision = row ? Number(row.revision) + 1 : 1;
  if (row) {
    await q.run('UPDATE race_saves SET progress = ?, revision = ?, updated_at = ? WHERE user_id = ?', [JSON.stringify(progress), revision, now, userId]);
  } else {
    await q.run('INSERT INTO race_saves (user_id, progress, revision, updated_at) VALUES (?, ?, ?, ?)', [userId, JSON.stringify(progress), revision, now]);
  }
  await logCoins(q, userId, delta, kind, ref, now);
  return { progress, revision, updatedAt: now.toISOString() };
}

/** Tops a player's coins up to `target` if they have fewer (an admin trying the game out), and returns the save. */
export async function topUp(q: Queryable, userId: number, target: number, ref: string, now: Date): Promise<RaceSaveResponse> {
  const save = await readSave(q, userId);
  const missing = target - (save.progress?.bank ?? 0);
  return missing > 0 ? changeCoins(q, userId, missing, 'test_coins', ref, now) : save;
}
