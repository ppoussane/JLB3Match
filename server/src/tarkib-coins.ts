/**
 * Tarkib's coins, which follow the account since 2026-12-13 (the game kept them on the device before): each player's
 * balance (tarkib_wallets) and every change to it (tarkib_coin_log). The server credits verified wins and admins'
 * gifts itself; the game sends the rest (coins spent, coins a device had before, wins whose result didn't reach the
 * server), each with an id of its own, so a change sent twice counts once (POST /api/coins in routes/public.ts).
 */
import { DEVICE_WINS_PER_DAY, MAX_TARKIB_COINS, MAX_WIN_COINS } from '@game/content/coins';
import type { CoinBalance, CoinsResponse } from '@game/content/types';
import type { Queryable } from './db';
import { invalid } from './errors';
import { obj } from './validate';

/** A change the game sent, as checked: one it can't take (`ok: false`) counts as done and changes nothing. */
export type CoinOpIn = { id: string; ok: true; kind: 'spend' | 'import' | 'win'; delta: number; ref: string | null } | { id: string; ok: false };

const OP_ID = /^[A-Za-z0-9-]{8,40}$/;
const REF = /^[A-Za-z0-9:_-]{1,64}$/;

function parseCoinOp(v: unknown): CoinOpIn {
  const o = obj(v, 'A change');
  if (typeof o.id !== 'string' || o.id.length > 100) throw invalid('Each change needs an id.');
  const id = o.id;
  // Not an id the game makes: never taken, but done, so the game stops sending it.
  if (!OP_ID.test(id)) return { id, ok: false };
  const ref = o.ref === undefined || o.ref === null ? null : typeof o.ref === 'string' && REF.test(o.ref) ? o.ref : undefined;
  const d = o.delta;
  if (ref !== undefined && typeof d === 'number' && Number.isInteger(d)) {
    if (o.kind === 'spend' && d <= -1 && d >= -MAX_TARKIB_COINS) return { id, ok: true, kind: 'spend', delta: d, ref };
    if (o.kind === 'import' && d >= 1 && d <= MAX_TARKIB_COINS) return { id, ok: true, kind: 'import', delta: d, ref };
    if (o.kind === 'win' && d >= 1 && d <= MAX_WIN_COINS) return { id, ok: true, kind: 'win', delta: d, ref };
  }
  return { id, ok: false };
}

/** POST /api/coins: up to 100 changes and 100 gift ids. */
export function parseCoinsSync(body: unknown): { ops: CoinOpIn[]; seen: number[] } {
  const b = obj(body);
  if (!Array.isArray(b.ops) || b.ops.length > 100) throw invalid('Ops must be a list of up to 100 changes.');
  if (!Array.isArray(b.seen) || b.seen.length > 100 || !b.seen.every((id) => Number.isSafeInteger(id) && id > 0)) {
    throw invalid('Seen must be a list of up to 100 gift ids.');
  }
  return { ops: b.ops.map(parseCoinOp), seen: [...new Set(b.seen as number[])] };
}

/**
 * Locks the player's balance for the rest of the transaction, starting one at 0 for a player who has none (the insert
 * locks an existing row for writing straight away, so two requests for the same player wait in turn).
 */
async function lock(q: Queryable, userId: number, now: Date): Promise<CoinBalance> {
  await q.run('INSERT INTO tarkib_wallets (user_id, coins, revision, updated_at) VALUES (?, 0, 0, ?) ON DUPLICATE KEY UPDATE user_id = user_id', [userId, now]);
  const row = await q.one<{ coins: number; revision: number }>('SELECT coins, revision FROM tarkib_wallets WHERE user_id = ? FOR UPDATE', [userId]);
  return { coins: Number(row?.coins ?? 0), revision: Number(row?.revision ?? 0) };
}

/** The part of `delta` that keeps the balance within 0 and MAX_TARKIB_COINS. */
const fit = (coins: number, delta: number): number => Math.min(MAX_TARKIB_COINS, Math.max(0, coins + delta)) - coins;

/**
 * Adds coins of the server's own (a verified win, an admin's gift) to a player's balance; returns the new balance and
 * how many went in. Call it in a transaction.
 */
export async function creditTarkibCoins(
  q: Queryable,
  userId: number,
  coins: number,
  kind: 'win' | 'admin_grant',
  ref: string,
  now: Date,
): Promise<CoinBalance & { earned: number }> {
  const before = await lock(q, userId, now);
  const earned = fit(before.coins, coins);
  await q.run('INSERT INTO tarkib_coin_log (user_id, op, delta, kind, ref, created_at) VALUES (?, NULL, ?, ?, ?, ?)', [userId, earned, kind, ref, now]);
  const after = { coins: before.coins + earned, revision: before.revision + 1 };
  await q.run('UPDATE tarkib_wallets SET coins = ?, revision = ?, updated_at = ? WHERE user_id = ?', [after.coins, after.revision, now, userId]);
  return { ...after, earned };
}

/**
 * Takes the game's changes (each id once; a repeat changes nothing) and the gifts it has shown, and answers with the
 * balance and the gifts it hasn't shown yet. A win the game sends counts unless the server credited that run itself,
 * up to DEVICE_WINS_PER_DAY a day. Call it in a transaction.
 */
export async function syncTarkibCoins(q: Queryable, userId: number, sync: { ops: CoinOpIn[]; seen: number[] }, now: Date): Promise<CoinsResponse> {
  const before = await lock(q, userId, now);
  const ids = [...new Set(sync.ops.map((o) => o.id))];
  const valid = [...new Set(sync.ops.filter((o) => o.ok).map((o) => o.id))];
  const known = new Set(
    valid.length
      ? (await q.rows<{ op: string }>(`SELECT op FROM tarkib_coin_log WHERE user_id = ? AND op IN (${valid.map(() => '?').join(', ')})`, [userId, ...valid])).map((r) => r.op)
      : [],
  );
  let coins = before.coins;
  let changed = false;
  let winsToday: number | null = null;
  for (const op of sync.ops) {
    if (known.has(op.id)) continue;
    known.add(op.id);
    if (!op.ok) continue;
    let delta = op.delta;
    if (op.kind === 'win') {
      const run = /^run:(\d+)$/.exec(op.ref ?? '');
      const status = run ? (await q.one<{ status: string }>('SELECT status FROM runs WHERE id = ? AND user_id = ?', [Number(run[1]), userId]))?.status : undefined;
      winsToday ??= Number(
        (
          await q.one<{ n: number }>("SELECT COUNT(*) AS n FROM tarkib_coin_log WHERE user_id = ? AND kind = 'win' AND op IS NOT NULL AND delta > 0 AND created_at > ?", [
            userId,
            new Date(now.getTime() - 24 * 3600 * 1000),
          ])
        )?.n ?? 0,
      );
      // A run the server finished was credited then (or it wasn't a win).
      if ((status && status !== 'started') || winsToday >= DEVICE_WINS_PER_DAY) delta = 0;
      else winsToday++;
    }
    const applied = fit(coins, delta);
    await q.run('INSERT INTO tarkib_coin_log (user_id, op, delta, kind, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)', [userId, op.id, applied, op.kind, op.ref, now]);
    coins += applied;
    if (applied) changed = true;
  }
  if (sync.seen.length) {
    await q.run(`UPDATE coin_grants SET seen_at = ? WHERE user_id = ? AND game = 'tarkib' AND seen_at IS NULL AND id IN (${sync.seen.map(() => '?').join(', ')})`, [
      now,
      userId,
      ...sync.seen,
    ]);
  }
  const revision = before.revision + (changed ? 1 : 0);
  if (changed) await q.run('UPDATE tarkib_wallets SET coins = ?, revision = ?, updated_at = ?, synced_at = ? WHERE user_id = ?', [coins, revision, now, now, userId]);
  else await q.run('UPDATE tarkib_wallets SET synced_at = ? WHERE user_id = ?', [now, userId]);
  const gifts = await q.rows<{ id: number; coins: number }>("SELECT id, coins FROM coin_grants WHERE user_id = ? AND game = 'tarkib' AND seen_at IS NULL ORDER BY id LIMIT 20", [
    userId,
  ]);
  return { coins, revision, done: ids, gifts: gifts.map((g) => ({ id: Number(g.id), coins: Number(g.coins) })) };
}
