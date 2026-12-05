/**
 * Road Atlas in the admin panel (/api/admin/race; see the contract in admin-api.ts): the levels players made,
 * which an admin can remove (gone for everyone, buyers included) or put back, and the coins bought in the stores.
 */
import { Router } from 'express';
import { cleanSettings, DEFAULT_SETTINGS, userLevelId } from '@race/game/userLevels';
import type { CoinStore } from '@race/net/store';
import type { RaceLevelStatus } from '@race/net/types';
import type { AdminPurchase, AdminPurchasesResponse, AdminRaceLevel, AdminRaceLevelsResponse } from '../admin-api';
import type { Deps } from '../app';
import { invalid, notFound } from '../errors';
import { parseLimit } from '../leaderboard';
import { iso, json } from '../model';
import { averageStars, levelNumber } from '../userlevels';
import { obj } from '../validate';

const STATUSES: readonly RaceLevelStatus[] = ['published', 'hidden', 'removed'];
const STORES: readonly CoinStore[] = ['bazaar', 'myket', 'test'];

interface LevelRow {
  id: number;
  creator_id: number;
  username: string;
  creator_banned: number;
  name: string;
  settings: unknown;
  price: number;
  status: RaceLevelStatus;
  plays: number;
  unlocks: number;
  rating_sum: number;
  rating_count: number;
  earned: number;
  created_at: Date;
  updated_at: Date;
}

interface PurchaseRow {
  id: number;
  user_id: number | null;
  username: string | null;
  store: CoinStore;
  product_id: string;
  order_id: string | null;
  coins: number;
  created_at: Date;
}

const LEVEL_SELECT = `SELECT l.id, l.creator_id, u.username, u.banned AS creator_banned, l.name, l.settings, l.price, l.status, l.plays,
  l.unlocks, l.rating_sum, l.rating_count, l.earned, l.created_at, l.updated_at
  FROM race_levels l JOIN users u ON u.id = l.creator_id`;

const offsetOf = (raw: unknown): number => (typeof raw === 'string' && /^\d{1,7}$/.test(raw) ? Number(raw) : 0);
const likeOf = (search: string): string => `%${search.replace(/[\\%_]/g, '\\$&')}%`;

function adminLevel(r: LevelRow): AdminRaceLevel {
  return {
    id: Number(r.id),
    gameId: userLevelId(Number(r.id)),
    name: r.name,
    creator: { id: Number(r.creator_id), username: r.username, banned: !!Number(r.creator_banned) },
    settings: cleanSettings(json(r.settings)) ?? DEFAULT_SETTINGS,
    price: Number(r.price),
    status: r.status,
    plays: Number(r.plays),
    unlocks: Number(r.unlocks),
    rating: averageStars(Number(r.rating_sum), Number(r.rating_count)),
    ratings: Number(r.rating_count),
    earned: Number(r.earned),
    createdAt: iso(r.created_at)!,
    updatedAt: iso(r.updated_at)!,
  };
}

const adminPurchase = (r: PurchaseRow): AdminPurchase => ({
  id: Number(r.id),
  user: r.user_id === null || r.username === null ? null : { id: Number(r.user_id), username: r.username },
  store: r.store,
  productId: r.product_id,
  coins: Number(r.coins),
  orderId: r.order_id,
  createdAt: iso(r.created_at)!,
});

export function adminRaceRoutes(deps: Deps): Router {
  const { db, log, now } = deps;
  const r = Router();

  r.get('/levels', async (req, res) => {
    const status = (STATUSES as readonly string[]).includes(String(req.query.status)) ? String(req.query.status) : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 40) : '';
    const conds: string[] = [];
    const params: unknown[] = [];
    if (status) {
      conds.push('l.status = ?');
      params.push(status);
    }
    if (search) {
      // Level names, creators' usernames, and level ids ("12" or "u12").
      const id = levelNumber(search);
      conds.push(id ? '(l.name LIKE ? OR u.username LIKE ? OR l.id = ?)' : '(l.name LIKE ? OR u.username LIKE ?)');
      params.push(likeOf(search), likeOf(search), ...(id ? [id] : []));
    }
    const where = conds.length ? ` WHERE ${conds.join(' AND ')}` : '';
    const [rows, total] = await Promise.all([
      db.rows<LevelRow>(`${LEVEL_SELECT}${where} ORDER BY l.id DESC LIMIT ? OFFSET ?`, [...params, parseLimit(req.query.limit), offsetOf(req.query.offset)]),
      db.one<{ n: number }>(`SELECT COUNT(*) AS n FROM race_levels l JOIN users u ON u.id = l.creator_id${where}`, params),
    ]);
    const out: AdminRaceLevelsResponse = { levels: rows.map(adminLevel), total: Number(total?.n ?? 0) };
    res.json(out);
  });

  r.put('/levels/:id', async (req, res) => {
    const id = levelNumber(req.params.id);
    const status = obj(req.body).status;
    if (typeof status !== 'string' || !(STATUSES as readonly string[]).includes(status)) throw invalid('status must be published, hidden or removed.');
    const found = id ? await db.one<LevelRow>(`${LEVEL_SELECT} WHERE l.id = ?`, [id]) : undefined;
    if (!found) throw notFound('Level');
    await db.run('UPDATE race_levels SET status = ?, updated_at = ? WHERE id = ?', [status, now(), found.id]);
    log.info(`Road Atlas level ${userLevelId(found.id)} "${found.name}" is now ${status} (by ${req.admin?.username ?? 'an admin'})`);
    const level = await db.one<LevelRow>(`${LEVEL_SELECT} WHERE l.id = ?`, [found.id]);
    res.json({ level: adminLevel(level!) });
  });

  r.get('/purchases', async (req, res) => {
    const store = (STORES as readonly string[]).includes(String(req.query.store)) ? String(req.query.store) : '';
    const where = store ? ' WHERE p.store = ?' : '';
    const params = store ? [store] : [];
    const [rows, total, stores] = await Promise.all([
      db.rows<PurchaseRow>(
        `SELECT p.id, p.user_id, u.username, p.store, p.product_id, p.order_id, p.coins, p.created_at
           FROM coin_purchases p LEFT JOIN users u ON u.id = p.user_id${where}
          ORDER BY p.id DESC LIMIT ? OFFSET ?`,
        [...params, parseLimit(req.query.limit), offsetOf(req.query.offset)],
      ),
      db.one<{ n: number }>(`SELECT COUNT(*) AS n FROM coin_purchases p${where}`, params),
      db.rows<{ store: CoinStore; n: number; coins: number | null }>('SELECT p.store, COUNT(*) AS n, SUM(p.coins) AS coins FROM coin_purchases p GROUP BY p.store'),
    ]);
    const out: AdminPurchasesResponse = {
      purchases: rows.map(adminPurchase),
      total: Number(total?.n ?? 0),
      stores: stores.map((s) => ({ store: s.store, purchases: Number(s.n), coins: Number(s.coins ?? 0) })),
    };
    res.json(out);
  });

  return r;
}
