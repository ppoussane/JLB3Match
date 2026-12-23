/**
 * Jaddeh's own pages in the admin panel (/api/admin/race; the contract is in admin-api.ts): how much the levels and
 * vehicles are played, what each player has done, the coins bought in the stores, and the bugs players report. An
 * admin can also give a player's level another name, unpublish it or remove it, stop a player from making levels, and
 * answer the reports.
 */
import { Router } from 'express';
import { cleanLevelName, userLevelId } from '@race/game/userLevels';
import type { CoinStore } from '@race/net/store';
import type { RaceLevelStatus } from '@race/net/types';
import {
  MAX_REPORT_ANSWER,
  RACE_LEVEL_KINDS,
  RACE_LEVEL_SORTS,
  RACE_LEVEL_STATES,
  RACE_PERIODS,
  RACE_PLAYER_FILTERS,
  RACE_PLAYER_SORTS,
  RACE_REPORT_STATUSES,
  type AdminCoinKind,
  type AdminPurchase,
  type AdminPurchasesResponse,
  type AdminRaceReport,
  type AdminRaceReportsOpen,
  type AdminRaceReportsResponse,
  type AdminRaceVehiclesResponse,
} from '../admin-api';
import type { Deps } from '../app';
import { conflict, invalid, notFound } from '../errors';
import { parseLimit } from '../leaderboard';
import { iso } from '../model';
import { coinsBought, levelDetails, levelList, levelRow, oneLevel, onePlayer, overview, periodStart, playerDetails, playerList, vehicleList } from '../race-stats';
import { adminReports, answerReport, countReports, findReport, listReports, type ReportRow } from '../reports';
import { levelNumber } from '../userlevels';
import { idOf, obj, oneOf, str } from '../validate';

const LEVEL_STATUSES: readonly RaceLevelStatus[] = ['published', 'hidden', 'removed'];
const STORES: readonly CoinStore[] = ['bazaar', 'myket', 'test'];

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

const adminPurchase = (r: PurchaseRow): AdminPurchase => ({
  id: Number(r.id),
  user: r.user_id === null || r.username === null ? null : { id: Number(r.user_id), username: r.username },
  store: r.store,
  productId: r.product_id,
  coins: Number(r.coins),
  orderId: r.order_id,
  createdAt: iso(r.created_at)!,
});

/** One of a query parameter's choices; the first when it's missing or unknown. */
const choice = <T extends string>(raw: unknown, values: readonly T[]): T => values.find((v) => v === raw) ?? values[0];
const maybe = <T extends string>(raw: unknown, values: readonly T[]): T | null => values.find((v) => v === raw) ?? null;
const offsetOf = (raw: unknown): number => (typeof raw === 'string' && /^\d{1,7}$/.test(raw) ? Number(raw) : 0);
const searchOf = (raw: unknown): string => (typeof raw === 'string' ? raw.trim().slice(0, 40) : '');

export function adminRaceRoutes(deps: Deps): Router {
  const { db, log, now } = deps;
  const r = Router();
  const by = (req: { admin?: { username: string } }): string => req.admin?.username ?? 'an admin';

  r.get('/overview', async (_req, res) => {
    res.json(await overview(db, now()));
  });

  // ---- levels

  r.get('/levels', async (req, res) => {
    res.json(
      await levelList(db, {
        kind: choice(req.query.kind, RACE_LEVEL_KINDS),
        status: maybe(req.query.status, RACE_LEVEL_STATES),
        search: searchOf(req.query.search),
        sort: choice(req.query.sort, RACE_LEVEL_SORTS),
        since: periodStart(choice(req.query.period, RACE_PERIODS), now()),
        limit: parseLimit(req.query.limit),
        offset: offsetOf(req.query.offset),
      }),
    );
  });

  r.get('/levels/:id', async (req, res) => {
    const level = await levelDetails(db, req.params.id);
    if (!level) throw notFound('Level');
    res.json(level);
  });

  /**
   * What an admin decides about a player's level stays decided: its maker can't change a name an admin gave it, nor list
   * a level an admin hid (routes/race-levels.ts). Publishing it again gives it back to them.
   */
  r.put('/levels/:id', async (req, res) => {
    const id = levelNumber(req.params.id);
    const level = id ? await levelRow(db, id) : undefined;
    if (!level) throw notFound('Level');
    const body = obj(req.body);
    const t = now();
    const what = `Jaddeh level ${userLevelId(level.id)} "${level.name}"`;
    const name = body.name === undefined ? null : cleanLevelName(body.name);
    if (body.name !== undefined && !name) throw invalid('Level names are 3 to 32 letters, digits or spaces.');
    const status = body.status === undefined ? null : oneOf(body.status, 'status', LEVEL_STATUSES);
    if (!name && !status) throw invalid('Nothing to change: give a name or a status.');
    if (name && name !== level.name) {
      await db.run('UPDATE race_levels SET name = ?, admin_named_at = ?, updated_at = ? WHERE id = ?', [name, t, t, level.id]);
      log.info(`${what} is now called "${name}" (by ${by(req)})`);
    }
    if (status) {
      await db.run('UPDATE race_levels SET status = ?, admin_hidden_at = ?, updated_at = ? WHERE id = ?', [status, status === 'hidden' ? t : null, t, level.id]);
      log.info(`${what} is now ${status === 'hidden' ? 'unpublished' : status} (by ${by(req)})`);
    }
    res.json({ level: await oneLevel(db, userLevelId(level.id)) });
  });

  // ---- vehicles

  r.get('/vehicles', async (req, res) => {
    const out: AdminRaceVehiclesResponse = { vehicles: await vehicleList(db, periodStart(choice(req.query.period, RACE_PERIODS), now())) };
    res.json(out);
  });

  // ---- players

  r.get('/players', async (req, res) => {
    res.json(
      await playerList(db, {
        filter: choice(req.query.filter, RACE_PLAYER_FILTERS),
        search: searchOf(req.query.search),
        sort: choice(req.query.sort, RACE_PLAYER_SORTS),
        limit: parseLimit(req.query.limit),
        offset: offsetOf(req.query.offset),
      }),
    );
  });

  r.get('/players/:id', async (req, res) => {
    const player = await playerDetails(db, idOf(req.params, 'Player'));
    if (!player) throw notFound('Player');
    res.json(player);
  });

  /** Stops a player from making levels (those they made stay as they are), or lets them again. */
  const setLevelsBan = async (id: number, at: Date | null, who: string) => {
    const found = await onePlayer(db, id);
    if (!found) throw notFound('Player');
    await db.run('UPDATE users SET levels_banned_at = ? WHERE id = ?', [at, id]);
    log.info(`${found.player.username} may ${at ? 'not make Jaddeh levels any more' : 'make Jaddeh levels again'} (by ${who})`);
    return { player: (await onePlayer(db, id))!.player };
  };

  r.post('/players/:id/levels-ban', async (req, res) => {
    res.json(await setLevelsBan(idOf(req.params, 'Player'), now(), by(req)));
  });

  r.post('/players/:id/levels-unban', async (req, res) => {
    res.json(await setLevelsBan(idOf(req.params, 'Player'), null, by(req)));
  });

  // ---- coins bought

  r.get('/purchases', async (req, res) => {
    const store = maybe(req.query.store, STORES);
    const where = store ? ' WHERE p.store = ?' : '';
    const params = store ? [store] : [];
    const [rows, total, stores, bought, buyers, moved] = await Promise.all([
      db.rows<PurchaseRow>(
        `SELECT p.id, p.user_id, u.username, p.store, p.product_id, p.order_id, p.coins, p.created_at
           FROM coin_purchases p LEFT JOIN users u ON u.id = p.user_id${where}
          ORDER BY p.id DESC LIMIT ? OFFSET ?`,
        [...params, parseLimit(req.query.limit), offsetOf(req.query.offset)],
      ),
      db.one<{ n: number }>(`SELECT COUNT(*) AS n FROM coin_purchases p${where}`, params),
      db.rows<{ store: CoinStore; n: number; coins: number | null }>('SELECT p.store, COUNT(*) AS n, SUM(p.coins) AS coins FROM coin_purchases p GROUP BY p.store'),
      coinsBought(db),
      db.rows<{ id: number; username: string; n: number; coins: number }>(
        `SELECT u.id, u.username, COUNT(*) AS n, SUM(p.coins) AS coins FROM coin_purchases p JOIN users u ON u.id = p.user_id
          WHERE p.store <> 'test' GROUP BY u.id, u.username ORDER BY coins DESC, u.id LIMIT 10`,
      ),
      db.rows<{ kind: AdminCoinKind; n: number; coins: number | null }>(
        "SELECT w.kind, COUNT(*) AS n, SUM(w.delta) AS coins FROM race_wallet_log w WHERE w.kind <> 'purchase' GROUP BY w.kind",
      ),
    ]);
    const out: AdminPurchasesResponse = {
      purchases: rows.map(adminPurchase),
      total: Number(total?.n ?? 0),
      stores: stores.map((s) => ({ store: s.store, purchases: Number(s.n), coins: Number(s.coins ?? 0) })),
      bought,
      buyers: buyers.map((b) => ({ id: Number(b.id), username: b.username, purchases: Number(b.n), coins: Number(b.coins) })),
      moved: moved.map((m) => ({ kind: m.kind, times: Number(m.n), coins: Number(m.coins ?? 0) })),
    };
    res.json(out);
  });

  // ---- bug reports

  const reportOf = async (params: Record<string, string>): Promise<ReportRow> => {
    const report = await findReport(db, idOf(params, 'Report'));
    if (!report) throw notFound('Report');
    return report;
  };
  const asSent = async (id: number): Promise<{ report: AdminRaceReport }> => ({ report: (await adminReports(db, [(await findReport(db, id))!]))[0] });

  r.get('/reports', async (req, res) => {
    const status = maybe(req.query.status, RACE_REPORT_STATUSES);
    const [rows, total, open] = await Promise.all([
      listReports(db, status ? { status } : null, parseLimit(req.query.limit), offsetOf(req.query.offset)),
      countReports(db, status),
      countReports(db, 'open'),
    ]);
    const out: AdminRaceReportsResponse = { reports: await adminReports(db, rows), total, open };
    res.json(out);
  });

  r.get('/reports/open', async (_req, res) => {
    const out: AdminRaceReportsOpen = { open: await countReports(db, 'open') };
    res.json(out);
  });

  r.post('/reports/:id/answer', async (req, res) => {
    const report = await reportOf(req.params);
    const answer = str(obj(req.body).answer, 'The answer', { min: 1, max: MAX_REPORT_ANSWER });
    await answerReport(db, report, answer, req.admin!.id, now());
    log.info(`Jaddeh bug report ${report.id} answered (by ${by(req)})`);
    res.json(await asSent(report.id));
  });

  r.put('/reports/:id', async (req, res) => {
    const report = await reportOf(req.params);
    const status = oneOf(obj(req.body).status, 'status', ['open', 'closed'] as const);
    if (report.answer !== null) throw conflict('report_answered', 'This report has been answered already.');
    await db.run('UPDATE race_reports SET status = ? WHERE id = ?', [status, report.id]);
    res.json(await asSent(report.id));
  });

  return r;
}
