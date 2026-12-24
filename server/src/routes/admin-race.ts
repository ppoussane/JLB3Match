/**
 * Jaddeh's own pages in the admin panel (/api/admin/race; the contract is in admin-api.ts): how much the levels and
 * vehicles are played, what each player has done, the coins bought in the stores, and the bugs players report. An
 * admin approves players' new levels before others see them, looks at the ones players report, can give a level another
 * name, unpublish it or remove it, stop a player from making levels, and answer the bug reports.
 */
import { Router } from 'express';
import { cleanLevelName, userLevelId } from '@race/game/userLevels';
import type { CoinStore } from '@race/net/store';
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
  type AdminRaceLevelChange,
  type AdminRaceReport,
  type AdminRaceReportsOpen,
  type AdminRaceReportsResponse,
  type AdminRaceVehiclesResponse,
} from '../admin-api';
import type { Deps } from '../app';
import { conflict, invalid, notFound } from '../errors';
import { parseLimit } from '../leaderboard';
import { checksOpen, closeLevelReports } from '../level-checks';
import { iso } from '../model';
import { notify } from '../notifications';
import { coinsBought, levelChecks, levelDetails, levelList, levelRow, oneLevel, onePlayer, overview, periodStart, playerDetails, playerList, vehicleList } from '../race-stats';
import { adminReports, answerReport, countReports, findReport, listReports, type ReportRow } from '../reports';
import { levelNumber } from '../userlevels';
import { idOf, obj, oneOf, str } from '../validate';

const LEVEL_STATUSES: readonly NonNullable<AdminRaceLevelChange['status']>[] = ['published', 'hidden', 'removed'];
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
   * What an admin decides about a player's level stays decided: its maker can't change a name an admin gave it or
   * approved, nor list a level an admin hid (routes/race-levels.ts). Publishing it again gives it back to them. The maker
   * of a new level hears whether it was approved; and what players reported about a level is dealt with once it's off the
   * list, or, if it was the name, has another one.
   */
  r.put('/levels/:id', async (req, res) => {
    const number = levelNumber(req.params.id);
    const admin = req.admin!.id;
    const t = now();
    const done: string[] = [];
    const id = await db.tx(async (q) => {
      const level = number ? await levelRow(q, number, true) : undefined;
      if (!level) throw notFound('Level');
      const body = obj(req.body);
      const what = `Jaddeh level ${userLevelId(level.id)} "${level.name}"`;
      const name = body.name === undefined ? null : cleanLevelName(body.name);
      if (body.name !== undefined && !name) throw invalid('Level names are 3 to 32 letters, digits or spaces.');
      const status = body.status === undefined ? null : oneOf(body.status, 'status', LEVEL_STATUSES);
      if (!name && !status) throw invalid('Nothing to change: give a name or a status.');
      if (name && name !== level.name) {
        await q.run('UPDATE race_levels SET name = ?, admin_named_at = ?, updated_at = ? WHERE id = ?', [name, t, t, level.id]);
        await closeLevelReports(q, level.id, admin, t, 'name');
        done.push(`${what} is now called "${name}"`);
      }
      if (status) {
        const approved = status === 'published' && !level.approved_at;
        const refused = status === 'hidden' && level.status === 'pending';
        await q.run('UPDATE race_levels SET status = ?, approved_at = ?, admin_hidden_at = ?, updated_at = ? WHERE id = ?', [
          status,
          approved ? t : level.approved_at,
          status === 'hidden' ? t : null,
          t,
          level.id,
        ]);
        if (status !== 'published') await closeLevelReports(q, level.id, admin, t);
        if (approved || refused)
          await notify(q, { userId: level.creator_id, kind: approved ? 'level_approved' : 'level_refused', actorId: null, levelId: userLevelId(level.id), at: t });
        done.push(`${what} is now ${approved ? 'approved' : refused ? 'refused' : status === 'hidden' ? 'unpublished' : status}`);
      }
      return userLevelId(level.id);
    });
    for (const line of done) log.info(`${line} (by ${by(req)})`);
    res.json({ level: await oneLevel(db, id) });
  });

  // Nothing wrong with it: the level stays as it is, and what players reported about it is put away.
  r.post('/levels/:id/reports/close', async (req, res) => {
    const number = levelNumber(req.params.id);
    const level = number ? await levelRow(db, number) : undefined;
    if (!level) throw notFound('Level');
    await closeLevelReports(db, level.id, req.admin!.id, now());
    log.info(`Jaddeh level ${userLevelId(level.id)} "${level.name}" stays as it is: the reports about it are closed (by ${by(req)})`);
    res.json({ ok: true });
  });

  r.get('/checks', async (_req, res) => {
    res.json(await levelChecks(db));
  });

  r.get('/checks/open', async (_req, res) => {
    res.json(await checksOpen(db));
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
