/** Road Atlas levels made by players (race_levels): reading them for a viewer, and their rules on the server. */
import { cleanSettings, DEFAULT_SETTINGS, isUserLevelId, userLevelId, userLevelNumber } from '@race/game/userLevels';
import type { RaceLevelInfo, RaceLevelSort, RaceLevelStatus } from '@race/net/types';
import type { Queryable } from './db';
import { json } from './model';

/** Levels a player may have (not counting removed ones), and make per day. */
export const MAX_LEVELS_PER_PLAYER = 30;
export const MAX_LEVELS_PER_DAY = 5;
/** "Top" sorts by average stars pulled towards 3 by this many imaginary votes, so one 5-star vote isn't the top. */
export const PRIOR_VOTES = 3;
export const PRIOR_STARS = 3;

export interface LevelRow {
  id: number;
  creator_id: number;
  username: string;
  creator_banned: number;
  name: string;
  /** When an admin named it: its maker can't change the name any more. */
  admin_named_at: Date | null;
  settings: unknown;
  price: number;
  status: RaceLevelStatus;
  /** When an admin let other players see it (null: not yet, or never). */
  approved_at: Date | null;
  /** When an admin unpublished it, or refused it (status hidden): its maker can't list it again. */
  admin_hidden_at: Date | null;
  plays: number;
  unlocks: number;
  rating_sum: number;
  rating_count: number;
  earned: number;
  created_at: Date;
  /** For the viewer: 1 when they bought it, and their stars. */
  unlocked: number | null;
  my_stars: number | null;
}

const COLUMNS = `l.id, l.creator_id, u.username, u.banned AS creator_banned, l.name, l.admin_named_at, l.settings, l.price, l.status, l.approved_at,
  l.admin_hidden_at, l.plays, l.unlocks, l.rating_sum, l.rating_count, l.earned, l.created_at, k.user_id IS NOT NULL AS unlocked, r.stars AS my_stars`;
const FROM = `FROM race_levels l
  JOIN users u ON u.id = l.creator_id
  LEFT JOIN race_level_unlocks k ON k.level_id = l.id AND k.user_id = ?
  LEFT JOIN race_level_ratings r ON r.level_id = l.id AND r.user_id = ?`;

const TOP = `(l.rating_sum + ${PRIOR_VOTES * PRIOR_STARS}) / (l.rating_count + ${PRIOR_VOTES}) DESC, l.rating_count DESC, l.plays DESC, l.id DESC`;
/** creator: one player's listed levels, for their profile. */
const WHERE: Record<ListSort, string> = {
  top: "l.status = 'published' AND u.banned = 0",
  new: "l.status = 'published' AND u.banned = 0",
  mine: "l.creator_id = ? AND l.status <> 'removed'",
  bought: "k.user_id IS NOT NULL AND l.status <> 'removed' AND u.banned = 0",
  creator: "l.creator_id = ? AND l.status = 'published' AND u.banned = 0",
};
const ORDER: Record<ListSort, string> = {
  top: TOP,
  // As other players got to see them, which is when an admin approved them.
  new: 'l.approved_at DESC, l.id DESC',
  mine: 'l.id DESC',
  bought: 'l.id DESC',
  creator: TOP,
};

export type ListSort = RaceLevelSort | 'creator';

/** A page of levels for a viewer (null: a guest), and how many there are in all. `creatorId`: whose, for 'creator'. */
export async function listLevels(
  q: Queryable,
  sort: ListSort,
  viewerId: number | null,
  limit: number,
  offset: number,
  creatorId = 0,
): Promise<{ rows: LevelRow[]; total: number }> {
  const viewer = viewerId ?? 0;
  const where = WHERE[sort];
  const extra = sort === 'mine' ? [viewer] : sort === 'creator' ? [creatorId] : [];
  const rows = await q.rows<LevelRow>(`SELECT ${COLUMNS} ${FROM} WHERE ${where} ORDER BY ${ORDER[sort]} LIMIT ? OFFSET ?`, [viewer, viewer, ...extra, limit, offset]);
  const count = await q.one<{ n: number }>(`SELECT COUNT(*) AS n ${FROM} WHERE ${where}`, [viewer, viewer, ...extra]);
  return { rows, total: Number(count?.n ?? 0) };
}

/** One level as the viewer sees it (removed ones too: callers decide), or undefined. */
export function findLevel(q: Queryable, id: number, viewerId: number | null, lock = false): Promise<LevelRow | undefined> {
  const viewer = viewerId ?? 0;
  return q.one<LevelRow>(`SELECT ${COLUMNS} ${FROM} WHERE l.id = ?${lock ? ' FOR UPDATE' : ''}`, [viewer, viewer, id]);
}

/** A level id from the game ("u12") or a route (12), or null. */
export function levelNumber(raw: unknown): number | null {
  const s = String(raw ?? '');
  const n = /^\d+$/.test(s) ? Number(s) : userLevelNumber(s);
  return n !== null && Number.isSafeInteger(n) && n > 0 && n < 2 ** 32 ? n : null;
}

/** Whether an admin has stopped a player from making levels. */
export async function mayNotMakeLevels(q: Queryable, userId: number): Promise<boolean> {
  const row = await q.one<{ levels_banned_at: Date | null }>('SELECT levels_banned_at FROM users WHERE id = ?', [userId]);
  return !!row?.levels_banned_at;
}

/** Whether the viewer may drive it: its creator, or a buyer, while an admin hasn't removed it. */
export const canDrive = (row: LevelRow, viewerId: number | null): boolean =>
  row.status !== 'removed' && !row.creator_banned && viewerId !== null && (row.creator_id === viewerId || !!row.unlocked);

/** Whether the viewer (null: a guest) may see it: a listed level, or one they may drive. One waiting for approval is its creator's only. */
export const canSee = (row: LevelRow, viewerId: number | null): boolean => canDrive(row, viewerId) || (row.status === 'published' && !row.creator_banned);

/** Average stars, to one decimal. */
export const averageStars = (sum: number, count: number): number => (count > 0 ? Math.round((sum / count) * 10) / 10 : 0);

export function levelInfo(r: LevelRow, viewerId: number | null): RaceLevelInfo {
  const mine = viewerId !== null && r.creator_id === viewerId;
  const unpublished = mine && r.status === 'hidden' && !!r.admin_hidden_at;
  const count = Number(r.rating_count);
  return {
    id: userLevelId(r.id),
    name: r.name,
    creator: { id: r.creator_id, username: r.username },
    settings: cleanSettings(json(r.settings)) ?? DEFAULT_SETTINGS,
    price: Number(r.price),
    status: r.status,
    rating: averageStars(Number(r.rating_sum), count),
    ratings: count,
    plays: Number(r.plays),
    unlocks: Number(r.unlocks),
    createdAt: new Date(r.created_at).toISOString(),
    mine,
    unlocked: mine || !!Number(r.unlocked),
    myRating: r.my_stars === null || r.my_stars === undefined ? null : Number(r.my_stars),
    earned: mine ? Number(r.earned) : 0,
    ...(unpublished ? { unpublished } : {}),
    ...(unpublished && !r.approved_at ? { refused: true as const } : {}),
  };
}

/** The players' levels among `levelIds`, as the viewer sees them, with what it takes to drive them (null once removed). */
export async function playerLevels(q: Queryable, levelIds: readonly string[], viewerId: number): Promise<Map<string, RaceLevelInfo | null>> {
  const levels = new Map<string, RaceLevelInfo | null>();
  for (const id of levelIds) {
    if (levels.has(id) || !isUserLevelId(id)) continue;
    const row = await findLevel(q, userLevelNumber(id)!, viewerId);
    levels.set(id, row && row.status !== 'removed' && !row.creator_banned ? levelInfo(row, viewerId) : null);
  }
  return levels;
}
