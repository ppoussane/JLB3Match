/**
 * Coin changes the server makes itself (coins bought, players' levels bought, creators' shares, admins' gifts), written into
 * the player's saved progress (race_saves) inside the caller's transaction. Every change raises the save's
 * revision, so the player's devices take it in at their next sync (net/sync.ts merges it with their own
 * changes), and is logged in race_wallet_log.
 */
import { cleanProgress, freshProgress, MAX_BANK } from '@race/net/progress';
import type { RaceProgress, RaceSaveResponse } from '@race/net/types';
import type { Queryable } from './db';
import { HttpError } from './errors';
import { json } from './model';

/** Why coins changed (race_wallet_log.kind): bought, spent on a player's level, earned from one, or given by an admin. */
export type WalletKind = 'purchase' | 'level_unlock' | 'level_earning' | 'admin_grant';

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
  await q.run('INSERT INTO race_wallet_log (user_id, delta, kind, ref, created_at) VALUES (?, ?, ?, ?, ?)', [userId, delta, kind, ref, now]);
  return { progress, revision, updatedAt: now.toISOString() };
}
