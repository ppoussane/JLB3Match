/**
 * Road Atlas levels made by players (/api/race/levels; see the contract in @race/net/types): listing them top
 * rated first, making them, buying them with coins (the creator gets a share), and rating them after a run.
 */
import { Router } from 'express';
import { CREATOR_SHARE, cleanLevelName, cleanSettings, isLevelPrice, LEVEL_PRICES, userLevelId } from '@race/game/userLevels';
import type { RaceCreatorProfile, RaceLevelInfo, RaceLevelList, RaceLevelUnlocked } from '@race/net/types';
import type { Deps } from '../app';
import { userAuth } from '../auth';
import { challengeWins } from '../challenges';
import { HttpError, invalid } from '../errors';
import { RateLimiter, rateLimit } from '../ratelimit';
import { Serial } from '../serial';
import { averageStars, canDrive, findLevel, levelInfo, levelNumber, listLevels, MAX_LEVELS_PER_DAY, MAX_LEVELS_PER_PLAYER, mayNotMakeLevels, type ListSort } from '../userlevels';
import { obj, int } from '../validate';
import { changeCoins, readSave } from '../wallet';

export const levelLimits = {
  writes: new RateLimiter(60, 60 * 1000),
};

const SORTS: readonly ListSort[] = ['top', 'new', 'mine', 'bought'];
const NAME_HINT = 'Level names are 3 to 32 letters, digits or spaces.';
const notFound = () => new HttpError(404, 'level_not_found', "That level isn't available.");

export function raceLevelRoutes(deps: Deps): Router {
  const { db, log, now } = deps;
  const r = Router();
  const onSeenError = (e: unknown) => log.error('last_seen_at update failed', e);
  const signedIn = userAuth(db, true, now, onSeenError);
  const maybeSignedIn = userAuth(db, false, now, onSeenError);
  const byUser = (req: { user?: { id: number }; ip?: string }) => `race-levels:${req.user?.id ?? req.ip}`;
  // One new level per player at a time, so two sent at once can't both slip under the limits.
  const making = new Serial();

  r.get('/', maybeSignedIn, async (req, res) => {
    const sort = (SORTS as readonly string[]).includes(String(req.query.sort)) ? (String(req.query.sort) as ListSort) : 'top';
    const viewer = req.user?.id ?? null;
    if ((sort === 'mine' || sort === 'bought') && viewer === null) throw new HttpError(401, 'unauthorized', 'Sign in first.');
    const limit = Math.min(50, Math.max(1, Number.parseInt(String(req.query.limit ?? '30'), 10) || 30));
    const offset = Math.min(100_000, Math.max(0, Number.parseInt(String(req.query.offset ?? '0'), 10) || 0));
    const { rows, total } = await listLevels(db, sort, viewer, limit, offset);
    // The player's own list also says when an admin has stopped them from making levels, before they build another.
    const stopped = sort === 'mine' && (await mayNotMakeLevels(db, viewer!));
    const out: RaceLevelList = { levels: rows.map((row) => levelInfo(row, viewer)), total, ...(stopped ? { stopped } : {}) };
    res.json(out);
  });

  r.get('/:id', maybeSignedIn, async (req, res) => {
    const id = levelNumber(req.params.id);
    const viewer = req.user?.id ?? null;
    const row = id ? await findLevel(db, id, viewer) : undefined;
    // Removed levels are gone; hidden ones stay visible to their creator and buyers.
    if (!row || row.status === 'removed' || row.creator_banned || (row.status === 'hidden' && !canDrive(row, viewer))) throw notFound();
    res.json(levelInfo(row, viewer));
  });

  r.post('/', signedIn, rateLimit(levelLimits.writes, byUser), async (req, res) => {
    const u = req.user!;
    if (await mayNotMakeLevels(db, u.id)) throw new HttpError(403, 'levels_banned', 'An admin has stopped you from making levels.');
    const body = obj(req.body);
    const name = cleanLevelName(body.name);
    if (!name) throw invalid(NAME_HINT);
    const settings = cleanSettings(body.settings);
    if (!settings) throw invalid("Pick one of the game's places for the level.");
    if (!isLevelPrice(body.price)) throw invalid(`The price must be one of: ${LEVEL_PRICES.join(', ')} coins.`);
    const price = body.price;
    const insertId = await making.run(String(u.id), async () => {
      const t = now();
      const counts = await db.one<{ total: number; today: number | null }>(
        "SELECT COUNT(*) AS total, SUM(created_at > ?) AS today FROM race_levels WHERE creator_id = ? AND status <> 'removed'",
        [new Date(t.getTime() - 24 * 3600 * 1000), u.id],
      );
      if (Number(counts?.total ?? 0) >= MAX_LEVELS_PER_PLAYER) throw new HttpError(409, 'too_many_levels', `You can have ${MAX_LEVELS_PER_PLAYER} levels at most. Hide or remove one first.`);
      if (Number(counts?.today ?? 0) >= MAX_LEVELS_PER_DAY) throw new HttpError(429, 'rate_limited', `You can make ${MAX_LEVELS_PER_DAY} levels a day. Come back tomorrow!`);
      const made = await db.run(
        "INSERT INTO race_levels (creator_id, name, settings, price, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'published', ?, ?)",
        [u.id, name, JSON.stringify(settings), price, t, t],
      );
      return made.insertId;
    });
    const row = await findLevel(db, insertId, u.id);
    log.info(`Road Atlas level ${userLevelId(insertId)} "${name}" made by ${u.username}`);
    res.status(201).json(levelInfo(row!, u.id));
  });

  r.put('/:id', signedIn, rateLimit(levelLimits.writes, byUser), async (req, res) => {
    const u = req.user!;
    const id = levelNumber(req.params.id);
    const row = id ? await findLevel(db, id, u.id) : undefined;
    if (!row || row.creator_id !== u.id || row.status === 'removed') throw notFound();
    const body = obj(req.body);
    const name = body.name === undefined ? row.name : cleanLevelName(body.name);
    if (!name) throw invalid(NAME_HINT);
    if (body.price !== undefined && !isLevelPrice(body.price)) throw invalid(`The price must be one of: ${LEVEL_PRICES.join(', ')} coins.`);
    const price = body.price === undefined ? Number(row.price) : (body.price as number);
    const status = body.status === undefined ? row.status : body.status;
    if (status !== 'published' && status !== 'hidden') throw invalid('status must be published or hidden.');
    // What an admin decided about a level (routes/admin-race.ts) stays.
    if (row.admin_named_at && name !== row.name) throw new HttpError(409, 'level_renamed', "An admin gave this level its name, so you can't change it.");
    if (row.admin_hidden_at && status === 'published') throw new HttpError(409, 'level_unpublished', "An admin unpublished this level, so you can't list it.");
    await db.run('UPDATE race_levels SET name = ?, price = ?, status = ?, updated_at = ? WHERE id = ?', [name, price, status, now(), row.id]);
    const updated = await findLevel(db, row.id, u.id);
    res.json(levelInfo(updated!, u.id));
  });

  r.post('/:id/unlock', signedIn, rateLimit(levelLimits.writes, byUser), async (req, res) => {
    const u = req.user!;
    const id = levelNumber(req.params.id);
    if (!id) throw notFound();
    // The price the player saw: if the creator has changed it since, they get to see the new one first.
    const seen = int(obj(req.body).price, 'price', 0, 1_000_000);
    const t = now();
    const out = await db.tx(async (q): Promise<RaceLevelUnlocked> => {
      const row = await findLevel(q, id, u.id, true);
      if (!row || row.status === 'removed' || row.creator_banned) throw notFound();
      if (row.creator_id === u.id) throw new HttpError(409, 'own_level', "It's your own level: it's open for you already.");
      const ref = userLevelId(id);
      if (row.unlocked) {
        // Bought before (an answer that got lost): nothing to pay.
        return { level: levelInfo(row, u.id), save: await readSave(q, u.id) };
      }
      if (row.status !== 'published') throw notFound();
      const price = Number(row.price);
      if (price !== seen) {
        throw new HttpError(409, 'price_changed', `The price of “${row.name}” is now ${price.toLocaleString('en')} coins.`, { level: levelInfo(row, u.id) });
      }
      const save = await changeCoins(q, u.id, -price, 'level_unlock', ref, t);
      await q.run('INSERT INTO race_level_unlocks (level_id, user_id, price, created_at) VALUES (?, ?, ?, ?)', [id, u.id, price, t]);
      const share = Math.floor(price * CREATOR_SHARE);
      if (share > 0) await changeCoins(q, row.creator_id, share, 'level_earning', ref, t);
      await q.run('UPDATE race_levels SET unlocks = unlocks + 1, earned = earned + ? WHERE id = ?', [share, id]);
      const level: RaceLevelInfo = { ...levelInfo(row, u.id), unlocked: true, unlocks: Number(row.unlocks) + 1 };
      return { level, save };
    });
    res.json(out);
  });

  r.post('/:id/rate', signedIn, rateLimit(levelLimits.writes, byUser), async (req, res) => {
    const u = req.user!;
    const id = levelNumber(req.params.id);
    if (!id) throw notFound();
    const stars = int(obj(req.body).stars, 'stars', 1, 5);
    const t = now();
    const info = await db.tx(async (q) => {
      const row = await findLevel(q, id, u.id, true);
      if (!row || row.status === 'removed' || row.creator_banned) throw notFound();
      if (row.creator_id === u.id) throw new HttpError(409, 'own_level', "You can't rate your own level.");
      const played = await q.one("SELECT id FROM race_runs WHERE user_id = ? AND level_id = ? AND status = 'finished' LIMIT 1", [u.id, userLevelId(id)]);
      if (!played) throw new HttpError(409, 'not_played', 'Finish a run on this level first, then rate it.');
      const prev = await q.one<{ stars: number }>('SELECT stars FROM race_level_ratings WHERE level_id = ? AND user_id = ? FOR UPDATE', [id, u.id]);
      if (prev) {
        await q.run('UPDATE race_level_ratings SET stars = ?, updated_at = ? WHERE level_id = ? AND user_id = ?', [stars, t, id, u.id]);
        await q.run('UPDATE race_levels SET rating_sum = rating_sum + ? WHERE id = ?', [stars - Number(prev.stars), id]);
      } else {
        await q.run('INSERT INTO race_level_ratings (level_id, user_id, stars, updated_at) VALUES (?, ?, ?, ?)', [id, u.id, stars, t]);
        await q.run('UPDATE race_levels SET rating_sum = rating_sum + ?, rating_count = rating_count + 1 WHERE id = ?', [stars, id]);
      }
      return levelInfo((await findLevel(q, id, u.id))!, u.id);
    });
    res.json(info);
  });

  return r;
}

/**
 * A creator's profile (/api/race/creators/:id): who they are, their listed levels best rated first, and how those
 * have done. Anyone may look (the viewer's own purchases and stars show when signed in); banned players have none.
 */
export function raceCreatorRoutes(deps: Deps): Router {
  const { db, log, now } = deps;
  const r = Router();
  const maybeSignedIn = userAuth(db, false, now, (e: unknown) => log.error('last_seen_at update failed', e));

  r.get('/:id', maybeSignedIn, async (req, res) => {
    const raw = req.params.id;
    const id = typeof raw === 'string' && /^\d{1,10}$/.test(raw) ? Number(raw) : 0;
    const user = id > 0 ? await db.one<{ id: number; username: string; banned: number; created_at: Date }>('SELECT id, username, banned, created_at FROM users WHERE id = ?', [id]) : undefined;
    if (!user || Number(user.banned)) throw new HttpError(404, 'creator_not_found', "That player isn't here.");
    const viewer = req.user?.id ?? null;
    const { rows } = await listLevels(db, 'creator', viewer, MAX_LEVELS_PER_PLAYER, 0, user.id);
    const levels = rows.map((row) => levelInfo(row, viewer));
    const ratings = rows.reduce((n, l) => n + Number(l.rating_count), 0);
    const out: RaceCreatorProfile = {
      creator: { id: user.id, username: user.username, since: new Date(user.created_at).toISOString() },
      levels,
      stats: {
        levels: levels.length,
        plays: levels.reduce((n, l) => n + l.plays, 0),
        unlocks: levels.reduce((n, l) => n + l.unlocks, 0),
        rating: averageStars(rows.reduce((n, l) => n + Number(l.rating_sum), 0), ratings),
        ratings,
      },
      wins: await challengeWins(db, user.id),
    };
    res.json(out);
  });

  return r;
}
