/**
 * Jaddeh's figures for the admin panel (routes/admin-race.ts): how much each level and vehicle has been played and by
 * how many, and everything one player has done. A play is a run the server counted (race_runs, finished) by a player
 * with an account: a guest's runs have no user_id until they come into one (race-coins.ts).
 */
import { BRANDS, CARS, carId, fullName } from '@race/game/car/carData';
import { LEVELS } from '@race/game/levels';
import { cleanSettings, DEFAULT_SETTINGS, themeById, userLevelId } from '@race/game/userLevels';
import type { RaceEndReason, RaceLevelStatus } from '@race/net/types';
import {
  raceLevelState,
  type AdminCoinKind,
  type AdminCoinsBought,
  type AdminPerson,
  type AdminRaceChallenge,
  type AdminRaceChecks,
  type AdminRaceLevel,
  type AdminRaceLevelDetails,
  type AdminRaceLevelKind,
  type AdminRaceLevelSort,
  type AdminRaceLevelsResponse,
  type AdminRaceLevelState,
  type AdminRaceOverview,
  type AdminRacePeriod,
  type AdminRacePlayer,
  type AdminRacePlayerDetails,
  type AdminRacePlayerFilter,
  type AdminRacePlayersResponse,
  type AdminRacePlays,
  type AdminRacePlayerSort,
  type AdminRaceRun,
  type AdminRaceVehicle,
  type SignupGame,
} from './admin-api';
import { allChallenges, type ChallengeRow } from './challenges';
import type { Queryable } from './db';
import { checksOpen, levelReports, reportedLevels } from './level-checks';
import { iso, json } from './model';
import { coinItem, levelRefs, vehicleRef } from './race-names';
import { adminReports, countReports, listReports } from './reports';
import { userSearch } from './search';
import { averageStars, levelNumber } from './userlevels';
import { readSave } from './wallet';

const DAY_MS = 24 * 3600 * 1000;
/** Seconds one run counts at most: the clock keeps going while a run is paused, or the phone is in a pocket. */
const MAX_RUN_SECONDS = 1800;
/** The day turns over at midnight in Iran (UTC+3:30 all year). */
const IRAN_OFFSET_MIN = 210;
/** Players on a level's page: those with the most plays, and the latest to open it. */
export const LEVEL_PEOPLE = 50;
/** Levels waiting for approval, and reported ones, listed at once; and the reports shown for each. */
const CHECKS_LIST = 50;
const LEVEL_REPORTS_LIST = 20;

const NO_PLAYS: AdminRacePlays = { plays: 0, players: 0, distance: 0, seconds: 0, best: 0, lastPlayedAt: null };

// ---------------------------------------------------------------- plays

type RunColumn = 'level_id' | 'car_id' | 'user_id';

interface PlaysRow {
  id: string | number;
  plays: number;
  players: number;
  distance: number | null;
  seconds: number | null;
  best: number | null;
  last_played_at: Date | null;
}

const playsOf = (r: PlaysRow): AdminRacePlays => ({
  plays: Number(r.plays),
  players: Number(r.players),
  distance: Number(r.distance ?? 0),
  seconds: Number(r.seconds ?? 0),
  best: Number(r.best ?? 0),
  lastPlayedAt: iso(r.last_played_at),
});

/**
 * Plays by level, vehicle or player, most plays first: all of them, or those since a time, on some levels, or by a
 * player. Returned with the id each is for (a player's as a string too).
 */
async function playsBy(
  q: Queryable,
  column: RunColumn,
  only: { since?: Date | null; levels?: readonly string[]; user?: number; limit?: number } = {},
): Promise<(AdminRacePlays & { id: string })[]> {
  if (only.levels?.length === 0) return [];
  const conds = ["r.status = 'finished'", 'r.user_id IS NOT NULL'];
  const params: unknown[] = [MAX_RUN_SECONDS];
  if (only.since) {
    conds.push('r.finished_at >= ?');
    params.push(only.since);
  }
  if (only.levels) {
    conds.push(`r.level_id IN (${only.levels.map(() => '?').join(', ')})`);
    params.push(...only.levels);
  }
  if (only.user !== undefined) {
    conds.push('r.user_id = ?');
    params.push(only.user);
  }
  if (only.limit !== undefined) params.push(only.limit);
  const rows = await q.rows<PlaysRow>(
    `SELECT r.${column} AS id, COUNT(*) AS plays, COUNT(DISTINCT r.user_id) AS players, SUM(r.distance) AS distance,
            SUM(LEAST(TIMESTAMPDIFF(SECOND, r.started_at, r.finished_at), ?)) AS seconds, MAX(r.distance) AS best, MAX(r.finished_at) AS last_played_at
       FROM race_runs r
      WHERE ${conds.join(' AND ')}
      GROUP BY r.${column}
      ORDER BY plays DESC, last_played_at DESC${only.limit === undefined ? '' : ' LIMIT ?'}`,
    params,
  );
  return rows.map((r) => ({ id: String(r.id), ...playsOf(r) }));
}

/** Several counts as one (`players` can't be told from the parts: the caller knows it). */
function together(list: readonly AdminRacePlays[], players: number): AdminRacePlays {
  return {
    plays: list.reduce((n, x) => n + x.plays, 0),
    players,
    distance: list.reduce((n, x) => n + x.distance, 0),
    seconds: list.reduce((n, x) => n + x.seconds, 0),
    best: Math.max(0, ...list.map((x) => x.best)),
    lastPlayedAt: list.map((x) => x.lastPlayedAt).reduce((a, b) => (a === null || (b !== null && b > a) ? b : a), null),
  };
}

const byId = (list: readonly (AdminRacePlays & { id: string })[]): Map<string, AdminRacePlays> => new Map(list.map(({ id, ...plays }) => [id, plays]));

export const periodStart = (period: AdminRacePeriod, now: Date): Date | null => (period === 'all' ? null : new Date(now.getTime() - (period === '7d' ? 7 : 30) * DAY_MS));

interface RunRow {
  id: number;
  user_id: number;
  username: string;
  level_id: string;
  car_id: string;
  distance: number | null;
  coins: number | null;
  bonus: number | null;
  reason: RaceEndReason | null;
  started_at: Date;
  finished_at: Date;
}

/** The latest counted runs: everyone's, on a level, or by a player. */
async function recentRuns(q: Queryable, by: { level: string } | { user: number } | null, limit: number): Promise<AdminRaceRun[]> {
  const [where, params] = !by ? ['', []] : 'level' in by ? [' AND r.level_id = ?', [by.level]] : [' AND r.user_id = ?', [by.user]];
  const rows = await q.rows<RunRow>(
    `SELECT r.id, r.user_id, u.username, r.level_id, r.car_id, r.distance, r.coins, r.bonus, r.reason, r.started_at, r.finished_at
       FROM race_runs r JOIN users u ON u.id = r.user_id
      WHERE r.status = 'finished'${where}
      ORDER BY r.id DESC LIMIT ?`,
    [...params, limit],
  );
  const level = await levelRefs(
    q,
    rows.map((r) => r.level_id),
  );
  return rows.map((r) => ({
    id: Number(r.id),
    user: { id: Number(r.user_id), username: r.username },
    level: level(r.level_id),
    vehicle: vehicleRef(r.car_id),
    distance: Number(r.distance ?? 0),
    coins: Number(r.coins ?? 0) + Number(r.bonus ?? 0),
    reason: r.reason,
    startedAt: iso(r.started_at)!,
    finishedAt: iso(r.finished_at)!,
  }));
}

async function challengeList(q: Queryable, rows: ChallengeRow[]): Promise<AdminRaceChallenge[]> {
  const level = await levelRefs(
    q,
    rows.map((c) => c.level_id),
  );
  return rows.map((c) => ({
    id: Number(c.id),
    level: level(c.level_id),
    challenger: { id: Number(c.challenger_id), username: c.challenger_name },
    opponent: { id: Number(c.opponent_id), username: c.opponent_name },
    target: Number(c.target),
    best: c.best === null ? null : Number(c.best),
    status: c.status,
    winnerId: c.winner_id === null ? null : Number(c.winner_id),
    createdAt: iso(c.created_at)!,
    endsAt: iso(c.ends_at)!,
    finishedAt: iso(c.finished_at),
  }));
}

// ---------------------------------------------------------------- levels

export interface AdminLevelRow {
  id: number;
  creator_id: number;
  username: string;
  creator_banned: number;
  levels_banned_at: Date | null;
  name: string;
  admin_named_at: Date | null;
  settings: unknown;
  price: number;
  status: RaceLevelStatus;
  approved_at: Date | null;
  admin_hidden_at: Date | null;
  plays: number;
  unlocks: number;
  rating_sum: number;
  rating_count: number;
  earned: number;
  created_at: Date;
}

const LEVEL_SELECT = `SELECT l.id, l.creator_id, u.username, u.banned AS creator_banned, u.levels_banned_at, l.name, l.admin_named_at, l.settings, l.price, l.status,
    l.approved_at, l.admin_hidden_at, l.plays, l.unlocks, l.rating_sum, l.rating_count, l.earned, l.created_at
  FROM race_levels l JOIN users u ON u.id = l.creator_id`;

/** A player's level by its number, as the admin panel reads it (`lock`: until the end of the transaction, to change it). */
export const levelRow = (q: Queryable, id: number, lock = false): Promise<AdminLevelRow | undefined> =>
  q.one<AdminLevelRow>(`${LEVEL_SELECT} WHERE l.id = ?${lock ? ' FOR UPDATE' : ''}`, [id]);

const settingsOf = (r: AdminLevelRow) => cleanSettings(json(r.settings)) ?? DEFAULT_SETTINGS;

const playerLevel = (r: AdminLevelRow, plays: AdminRacePlays): AdminRaceLevel => ({
  ...plays,
  id: userLevelId(Number(r.id)),
  name: r.name,
  place: themeById(settingsOf(r).theme)?.name ?? '',
  creator: { id: Number(r.creator_id), username: r.username, banned: !!Number(r.creator_banned), levelsBanned: !!r.levels_banned_at },
  price: Number(r.price),
  status: r.status,
  approved: !!r.approved_at,
  unpublished: r.status === 'hidden' && !!r.admin_hidden_at,
  renamed: !!r.admin_named_at,
  opened: Number(r.unlocks),
  rating: averageStars(Number(r.rating_sum), Number(r.rating_count)),
  ratings: Number(r.rating_count),
  earned: Number(r.earned),
  createdAt: iso(r.created_at)!,
});

/** How many saves have each of the game's own levels open. */
async function openedLevels(q: Queryable): Promise<Map<string, number>> {
  const rows = await q.rows<{ id: string; n: number }>(
    "SELECT t.id, COUNT(*) AS n FROM race_saves s, JSON_TABLE(s.progress, '$.levels[*]' COLUMNS (id VARCHAR(40) PATH '$')) t GROUP BY t.id",
  );
  return new Map(rows.map((r) => [r.id, Number(r.n)]));
}

const gameLevels = (plays: ReadonlyMap<string, AdminRacePlays>, opened: ReadonlyMap<string, number>): AdminRaceLevel[] =>
  LEVELS.map((l) => ({
    ...(plays.get(l.id) ?? NO_PLAYS),
    id: l.id,
    name: l.name,
    place: l.place,
    creator: null,
    price: l.price,
    status: 'published',
    approved: true,
    unpublished: false,
    renamed: false,
    opened: opened.get(l.id) ?? 0,
    rating: 0,
    ratings: 0,
    earned: 0,
    createdAt: null,
  }));

/** One level as the lists show it, all its plays counted, or null when there's no such level. */
export async function oneLevel(q: Queryable, id: string): Promise<AdminRaceLevel | null> {
  const number = levelNumber(id);
  const row = number ? await levelRow(q, number) : undefined;
  if (number && !row) return null;
  const levelId = row ? userLevelId(number!) : id;
  const plays = byId(await playsBy(q, 'level_id', { levels: [levelId] }));
  return row ? playerLevel(row, plays.get(levelId) ?? NO_PLAYS) : (gameLevels(plays, await openedLevels(q)).find((l) => l.id === levelId) ?? null);
}

type Compare<T> = (a: T, b: T) => number;
/** Players' levels are numbered as they're made; the game's own were there before them. */
const order = (l: AdminRaceLevel): number => levelNumber(l.id) ?? 0;

/** Ties keep the order of the list: the game's own levels as the game has them, then players' levels, newest first. */
const LEVEL_ORDER: Record<AdminRaceLevelSort, Compare<AdminRaceLevel>> = {
  most_played: (a, b) => b.plays - a.plays || b.players - a.players,
  least_played: (a, b) => a.plays - b.plays || a.players - b.players,
  most_opened: (a, b) => b.opened - a.opened || b.plays - a.plays,
  least_opened: (a, b) => a.opened - b.opened || a.plays - b.plays,
  newest: (a, b) => order(b) - order(a),
  oldest: (a, b) => order(a) - order(b),
  best_rated: (a, b) => b.rating - a.rating || b.ratings - a.ratings,
  most_earned: (a, b) => b.earned - a.earned || b.opened - a.opened,
};

/** The game's own levels and players' together, narrowed down and in order, with their plays in a period. */
export async function levelList(
  q: Queryable,
  want: { kind: AdminRaceLevelKind; status: AdminRaceLevelState | null; search: string; sort: AdminRaceLevelSort; since: Date | null; limit: number; offset: number },
): Promise<AdminRaceLevelsResponse> {
  const [rows, counted, opened] = await Promise.all([q.rows<AdminLevelRow>(`${LEVEL_SELECT} ORDER BY l.id DESC`), playsBy(q, 'level_id', { since: want.since }), openedLevels(q)]);
  const plays = byId(counted);
  const text = want.search.toLowerCase();
  const number = levelNumber(want.search);
  const found = [
    ...(want.kind === 'players' ? [] : gameLevels(plays, opened)),
    ...(want.kind === 'game' ? [] : rows.map((r) => playerLevel(r, plays.get(userLevelId(Number(r.id))) ?? NO_PLAYS))),
  ].filter(
    (l) =>
      (!want.status || raceLevelState(l) === want.status) &&
      // By name, place or maker, or an id ("u12", 12).
      (!text || [l.name, l.place, l.creator?.username ?? ''].some((s) => s.toLowerCase().includes(text)) || (number !== null && l.id === userLevelId(number))),
  );
  found.sort(LEVEL_ORDER[want.sort]);
  return {
    levels: found.slice(want.offset, want.offset + want.limit),
    total: found.length,
    plays: found.reduce((n, l) => n + l.plays, 0),
    mostPlays: Math.max(0, ...found.map((l) => l.plays)),
  };
}

/** Players' levels as the lists show them, all their plays counted, in the order of `rows`. */
async function withPlays(q: Queryable, rows: readonly AdminLevelRow[]): Promise<AdminRaceLevel[]> {
  const plays = byId(await playsBy(q, 'level_id', { levels: rows.map((r) => userLevelId(Number(r.id))) }));
  return rows.map((r) => playerLevel(r, plays.get(userLevelId(Number(r.id))) ?? NO_PLAYS));
}

/** What waits for an admin: new levels to approve, and those players reported (level-checks.ts). */
export async function levelChecks(q: Queryable): Promise<AdminRaceChecks> {
  const [open, pending, reported] = await Promise.all([
    checksOpen(q),
    q.rows<AdminLevelRow>(`${LEVEL_SELECT} WHERE l.status = 'pending' AND u.banned = 0 ORDER BY l.id LIMIT ?`, [CHECKS_LIST]),
    reportedLevels(q, CHECKS_LIST),
  ]);
  const rows = reported.length
    ? await q.rows<AdminLevelRow>(
        `${LEVEL_SELECT} WHERE l.id IN (${reported.map(() => '?').join(', ')})`,
        reported.map((r) => r.levelId),
      )
    : [];
  const levels = new Map((await withPlays(q, rows)).map((l) => [levelNumber(l.id), l]));
  const reports = await Promise.all(reported.map((r) => levelReports(q, r.levelId, LEVEL_REPORTS_LIST, true)));
  return {
    open,
    waiting: await withPlays(q, pending),
    reported: reported.flatMap(({ levelId, count }, i) => {
      const level = levels.get(levelId);
      return level ? [{ level, count, reports: reports[i] }] : [];
    }),
  };
}

interface OpenerRow {
  id: number;
  username: string;
  price: number | null;
  opened_at: Date | null;
}

/** Everything about one level ("tehran", "u12"), or null when there's no such level. */
export async function levelDetails(q: Queryable, id: string): Promise<AdminRaceLevelDetails | null> {
  const level = await oneLevel(q, id);
  if (!level) return null;
  const row = level.creator ? await levelRow(q, levelNumber(level.id)!) : null;
  const [vehicles, drivers, ends, openers, recent, challenges, reports, inappropriate] = await Promise.all([
    playsBy(q, 'car_id', { levels: [level.id] }),
    playsBy(q, 'user_id', { levels: [level.id], limit: LEVEL_PEOPLE }),
    q.rows<{ reason: RaceEndReason | null; n: number }>(
      "SELECT r.reason, COUNT(*) AS n FROM race_runs r WHERE r.status = 'finished' AND r.user_id IS NOT NULL AND r.level_id = ? GROUP BY r.reason",
      [level.id],
    ),
    row
      ? q.rows<OpenerRow>(
          'SELECT u.id, u.username, k.price, k.created_at AS opened_at FROM race_level_unlocks k JOIN users u ON u.id = k.user_id WHERE k.level_id = ? ORDER BY k.created_at DESC LIMIT ?',
          [row.id, LEVEL_PEOPLE],
        )
      : // Saves don't say when: the players whose game saved last come first.
        q.rows<OpenerRow>(
          `SELECT u.id, u.username, NULL AS price, NULL AS opened_at
             FROM race_saves s JOIN users u ON u.id = s.user_id
            WHERE JSON_CONTAINS(s.progress, JSON_QUOTE(?), '$.levels') ORDER BY s.updated_at DESC LIMIT ?`,
          [level.id, LEVEL_PEOPLE],
        ),
    recentRuns(q, { level: level.id }, 20),
    allChallenges(q, { levelId: level.id }, 20).then((c) => challengeList(q, c)),
    listReports(q, { levelId: level.id }, 20).then((r) => adminReports(q, r)),
    row ? levelReports(q, Number(row.id), LEVEL_REPORTS_LIST) : [],
  ]);
  const people = await persons(
    q,
    drivers.map((d) => Number(d.id)),
  );
  const endings: Record<RaceEndReason, number> = { fuel: 0, wreck: 0, flip: 0, quit: 0 };
  for (const e of ends) if (e.reason) endings[e.reason] = Number(e.n);
  return {
    level,
    settings: row ? settingsOf(row) : null,
    starts: row ? Number(row.plays) : null,
    endings,
    vehicles: vehicles.map(({ id: car, ...p }) => ({ ...p, ...vehicleRef(car) })),
    drivers: drivers.flatMap(({ id: user, ...p }) => {
      const who = people.get(Number(user));
      return who ? [{ ...p, ...who }] : [];
    }),
    openers: openers.map((o) => ({ id: Number(o.id), username: o.username, price: o.price === null ? null : Number(o.price), at: iso(o.opened_at) })),
    recent,
    challenges,
    reports,
    levelReports: inappropriate,
  };
}

async function persons(q: Queryable, ids: number[]): Promise<Map<number, AdminPerson>> {
  if (ids.length === 0) return new Map();
  const rows = await q.rows<AdminPerson>(`SELECT id, username FROM users WHERE id IN (${ids.map(() => '?').join(', ')})`, ids);
  return new Map(rows.map((r) => [Number(r.id), { id: Number(r.id), username: r.username }]));
}

// ---------------------------------------------------------------- vehicles

/** Every vehicle in garage order, with its plays in a period, and how many players own it or have it picked now. */
export async function vehicleList(q: Queryable, since: Date | null): Promise<AdminRaceVehicle[]> {
  const [counted, owned, picked] = await Promise.all([
    playsBy(q, 'car_id', { since }),
    q.rows<{ id: string; n: number }>("SELECT t.id, COUNT(*) AS n FROM race_saves s, JSON_TABLE(s.progress, '$.owned[*]' COLUMNS (id VARCHAR(40) PATH '$')) t GROUP BY t.id"),
    q.rows<{ id: string; n: number }>("SELECT s.progress->>'$.selected' AS id, COUNT(*) AS n FROM race_saves s GROUP BY id"),
  ]);
  const plays = byId(counted);
  // (Saves nobody has opened since the first cars got their real names still have the old ids.)
  const add = (rows: { id: string; n: number }[]) => {
    const out = new Map<string, number>();
    for (const r of rows) out.set(carId(r.id), (out.get(carId(r.id)) ?? 0) + Number(r.n));
    return out;
  };
  const owners = add(owned);
  const pickers = add(picked);
  return CARS.map((c) => ({
    ...(plays.get(c.cls.id) ?? NO_PLAYS),
    id: c.cls.id,
    name: fullName(c),
    brand: BRANDS.find((b) => b.id === c.brand)?.name ?? c.brand,
    kind: c.body.kind,
    segment: c.segment,
    price: c.cls.price,
    owners: owners.get(c.cls.id) ?? 0,
    picked: pickers.get(c.cls.id) ?? 0,
  }));
}

// ---------------------------------------------------------------- players

/** Jaddeh's players: accounts made there, and those that have played it (a save, or a counted run) or made a level. */
const PLAYER_FROM = `FROM users u
  LEFT JOIN race_saves s ON s.user_id = u.id
  LEFT JOIN (SELECT user_id, COUNT(*) AS plays, SUM(distance) AS distance, MAX(finished_at) AS last_played_at FROM race_runs WHERE status = 'finished' GROUP BY user_id) r ON r.user_id = u.id
  LEFT JOIN (SELECT creator_id, COUNT(*) AS n FROM race_levels GROUP BY creator_id) l ON l.creator_id = u.id
  LEFT JOIN (SELECT user_id, SUM(coins) AS coins FROM coin_purchases WHERE store <> 'test' GROUP BY user_id) p ON p.user_id = u.id
  LEFT JOIN (SELECT challenger_id, COUNT(*) AS n FROM race_challenges GROUP BY challenger_id) cs ON cs.challenger_id = u.id
  LEFT JOIN (SELECT opponent_id, COUNT(*) AS n FROM race_challenges GROUP BY opponent_id) co ON co.opponent_id = u.id
  LEFT JOIN (SELECT winner_id, COUNT(*) AS n FROM race_challenges GROUP BY winner_id) cw ON cw.winner_id = u.id`;
const IS_PLAYER = "(u.signup_game = 'jaddeh' OR s.user_id IS NOT NULL OR r.user_id IS NOT NULL OR l.creator_id IS NOT NULL)";

const PLAYER_SELECT = `SELECT u.id, u.username, u.email, u.phone, u.phone_verified_at, u.signup_game, u.banned, u.levels_banned_at, u.created_at, u.last_seen_at,
    COALESCE(r.plays, 0) AS plays, COALESCE(r.distance, 0) AS distance, r.last_played_at, COALESCE(l.n, 0) AS levels,
    CAST(COALESCE(s.progress->>'$.bank', '0') AS UNSIGNED) AS coins, COALESCE(p.coins, 0) AS coins_bought,
    COALESCE(cs.n, 0) AS challenges_sent, COALESCE(co.n, 0) AS challenges_received, COALESCE(cs.n, 0) + COALESCE(co.n, 0) AS challenges, COALESCE(cw.n, 0) AS challenges_won
  ${PLAYER_FROM}`;

export interface AdminPlayerRow {
  id: number;
  username: string;
  email: string | null;
  phone: string | null;
  phone_verified_at: Date | null;
  signup_game: SignupGame | null;
  banned: number;
  levels_banned_at: Date | null;
  created_at: Date;
  last_seen_at: Date | null;
  plays: number;
  distance: number;
  last_played_at: Date | null;
  levels: number;
  coins: number;
  coins_bought: number;
  challenges_sent: number;
  challenges_received: number;
  challenges_won: number;
}

const FILTERS: Record<AdminRacePlayerFilter, string | null> = {
  all: null,
  makers: 'l.creator_id IS NOT NULL',
  buyers: 'p.user_id IS NOT NULL',
  challengers: '(cs.challenger_id IS NOT NULL OR co.opponent_id IS NOT NULL)',
  stopped: 'u.levels_banned_at IS NOT NULL',
  banned: 'u.banned = 1',
};

const PLAYER_ORDER: Record<AdminRacePlayerSort, string> = {
  most_played: 'plays DESC, distance DESC, u.id DESC',
  least_played: 'plays ASC, distance ASC, u.id DESC',
  most_levels: 'levels DESC, plays DESC, u.id DESC',
  most_challenges: 'challenges DESC, plays DESC, u.id DESC',
  most_bought: 'coins_bought DESC, plays DESC, u.id DESC',
  most_coins: 'coins DESC, u.id DESC',
  last_seen: 'u.last_seen_at DESC, u.id DESC',
  newest: 'u.created_at DESC, u.id DESC',
};

const adminPlayer = (r: AdminPlayerRow): AdminRacePlayer => ({
  id: Number(r.id),
  username: r.username,
  banned: !!Number(r.banned),
  levelsBanned: !!r.levels_banned_at,
  createdAt: iso(r.created_at)!,
  lastSeenAt: iso(r.last_seen_at),
  plays: Number(r.plays),
  distance: Number(r.distance),
  lastPlayedAt: iso(r.last_played_at),
  levels: Number(r.levels),
  coins: Number(r.coins),
  coinsBought: Number(r.coins_bought),
  challengesSent: Number(r.challenges_sent),
  challengesReceived: Number(r.challenges_received),
  challengesWon: Number(r.challenges_won),
});

export async function playerList(
  q: Queryable,
  want: { filter: AdminRacePlayerFilter; search: string; sort: AdminRacePlayerSort; limit: number; offset: number },
): Promise<AdminRacePlayersResponse> {
  const conds = [IS_PLAYER];
  const params: unknown[] = [];
  const only = FILTERS[want.filter];
  if (only) conds.push(only);
  if (want.search) {
    const s = userSearch(want.search);
    conds.push(s.where);
    params.push(...s.params);
  }
  const where = `WHERE ${conds.join(' AND ')}`;
  const [rows, total] = await Promise.all([
    q.rows<AdminPlayerRow>(`${PLAYER_SELECT} ${where} ORDER BY ${PLAYER_ORDER[want.sort]} LIMIT ? OFFSET ?`, [...params, want.limit, want.offset]),
    q.one<{ n: number }>(`SELECT COUNT(*) AS n ${PLAYER_FROM} ${where}`, params),
  ]);
  return { players: rows.map(adminPlayer), total: Number(total?.n ?? 0) };
}

/** One player as the list shows them (any account: they may not have played Jaddeh), or null. */
export async function onePlayer(q: Queryable, id: number): Promise<{ player: AdminRacePlayer; row: AdminPlayerRow } | null> {
  const row = await q.one<AdminPlayerRow>(`${PLAYER_SELECT} WHERE u.id = ?`, [id]);
  return row ? { player: adminPlayer(row), row } : null;
}

/** Everything one player has done, or null when there's no such account. */
export async function playerDetails(q: Queryable, id: number): Promise<AdminRacePlayerDetails | null> {
  const found = await onePlayer(q, id);
  if (!found) return null;
  const { player, row } = found;
  const [save, byLevel, byVehicle, recent, made, challenges, unlocks, ratings, coins, reports] = await Promise.all([
    readSave(q, id),
    playsBy(q, 'level_id', { user: id }),
    playsBy(q, 'car_id', { user: id }),
    recentRuns(q, { user: id }, 50),
    q.rows<AdminLevelRow>(`${LEVEL_SELECT} WHERE l.creator_id = ? ORDER BY l.id DESC`, [id]),
    allChallenges(q, { userId: id }, 100).then((c) => challengeList(q, c)),
    q.rows<{ level_id: number; price: number; created_at: Date }>(
      'SELECT k.level_id, k.price, k.created_at FROM race_level_unlocks k WHERE k.user_id = ? ORDER BY k.created_at DESC LIMIT 200',
      [id],
    ),
    q.rows<{ level_id: number; stars: number; updated_at: Date }>(
      'SELECT t.level_id, t.stars, t.updated_at FROM race_level_ratings t WHERE t.user_id = ? ORDER BY t.updated_at DESC LIMIT 200',
      [id],
    ),
    q.rows<{ delta: number; kind: AdminCoinKind; ref: string; created_at: Date }>(
      'SELECT w.delta, w.kind, w.ref, w.created_at FROM race_wallet_log w WHERE w.user_id = ? ORDER BY w.id DESC LIMIT 100',
      [id],
    ),
    listReports(q, { userId: id }, 50).then((r) => adminReports(q, r)),
  ]);
  const level = await levelRefs(q, [
    ...byLevel.map((l) => l.id),
    ...unlocks.map((k) => userLevelId(Number(k.level_id))),
    ...ratings.map((r) => userLevelId(Number(r.level_id))),
    ...coins.map((c) => coinItem(c.ref).level ?? ''),
    ...(save.progress ? [save.progress.level] : []),
  ]);
  // Everyone's plays on the levels they made.
  const plays = byId(await playsBy(q, 'level_id', { levels: made.map((l) => userLevelId(Number(l.id))) }));
  const p = save.progress;
  return {
    player,
    account: {
      email: row.email,
      phone: row.phone,
      phoneVerified: !!row.phone && !!row.phone_verified_at,
      signupGame: row.signup_game,
      levelsBannedAt: iso(row.levels_banned_at),
    },
    garage: p && {
      picked: vehicleRef(p.selected),
      owned: p.owned.map((car) => ({ ...vehicleRef(car), upgrades: Object.values(p.upgrades[car] ?? {}).reduce((n: number, lv) => n + (lv ?? 0), 0) })),
      levels: p.levels.map(level),
      level: level(p.level),
      savedAt: save.updatedAt!,
    },
    played: together(byLevel, byLevel.length > 0 ? 1 : 0),
    byLevel: byLevel.map(({ id: levelId, ...x }) => ({ ...x, ...level(levelId) })),
    byVehicle: byVehicle.map(({ id: car, ...x }) => ({ ...x, ...vehicleRef(car) })),
    recent,
    made: made.map((l) => playerLevel(l, plays.get(userLevelId(Number(l.id))) ?? NO_PLAYS)),
    challenges,
    opened: unlocks.map((k) => ({ level: level(userLevelId(Number(k.level_id))), price: Number(k.price), at: iso(k.created_at)! })),
    ratings: ratings.map((r) => ({ level: level(userLevelId(Number(r.level_id))), stars: Number(r.stars), at: iso(r.updated_at)! })),
    coinLog: coins.map((c) => {
      const item = coinItem(c.ref);
      return { coins: Number(c.delta), kind: c.kind, level: item.level ? level(item.level) : null, item: item.name, at: iso(c.created_at)! };
    }),
    reports,
  };
}

// ---------------------------------------------------------------- the overview, and coins bought

/** Coins bought for money (the test store's cost nothing). */
export async function coinsBought(q: Queryable): Promise<AdminCoinsBought> {
  const r = await q.one<{ n: number; coins: number | null; buyers: number }>(
    "SELECT COUNT(*) AS n, SUM(p.coins) AS coins, COUNT(DISTINCT p.user_id) AS buyers FROM coin_purchases p WHERE p.store <> 'test'",
  );
  return { coins: Number(r?.coins ?? 0), purchases: Number(r?.n ?? 0), buyers: Number(r?.buyers ?? 0) };
}

/** The last `count` days in Iran as YYYY-MM-DD, oldest first, today last. */
export function iranDays(now: Date, count: number): string[] {
  const today = now.getTime() + IRAN_OFFSET_MIN * 60_000;
  return Array.from({ length: count }, (_, i) => new Date(today - (count - 1 - i) * DAY_MS).toISOString().slice(0, 10));
}

export async function overview(q: Queryable, now: Date): Promise<AdminRaceOverview> {
  const week = new Date(now.getTime() - 7 * DAY_MS);
  const days = iranDays(now, 30);
  const firstDay = new Date(Date.parse(`${days[0]}T00:00:00.000Z`) - IRAN_OFFSET_MIN * 60_000);
  const [players, newPlayers, active, everyone, byLevel, byVehicle, daily, levels, checks, challenges, bought, openReports, recent] = await Promise.all([
    q.one<{ n: number }>(`SELECT COUNT(*) AS n ${PLAYER_FROM} WHERE ${IS_PLAYER}`),
    q.one<{ n: number }>(`SELECT COUNT(*) AS n ${PLAYER_FROM} WHERE ${IS_PLAYER} AND u.created_at >= ?`, [week]),
    q.one<{ plays: number; players: number }>(
      "SELECT COUNT(*) AS plays, COUNT(DISTINCT r.user_id) AS players FROM race_runs r WHERE r.status = 'finished' AND r.user_id IS NOT NULL AND r.finished_at >= ?",
      [week],
    ),
    q.one<{ n: number }>("SELECT COUNT(DISTINCT r.user_id) AS n FROM race_runs r WHERE r.status = 'finished'"),
    playsBy(q, 'level_id'),
    playsBy(q, 'car_id'),
    q.rows<{ day: string; plays: number; players: number }>(
      `SELECT DATE_FORMAT(r.finished_at + INTERVAL ${IRAN_OFFSET_MIN} MINUTE, '%Y-%m-%d') AS day, COUNT(*) AS plays, COUNT(DISTINCT r.user_id) AS players
         FROM race_runs r WHERE r.status = 'finished' AND r.user_id IS NOT NULL AND r.finished_at >= ? GROUP BY day`,
      [firstDay],
    ),
    q.rows<{ status: RaceLevelStatus; n: number; by_admin: number | null; refused: number | null }>(
      `SELECT l.status, COUNT(*) AS n, SUM(l.admin_hidden_at IS NOT NULL) AS by_admin, SUM(l.admin_hidden_at IS NOT NULL AND l.approved_at IS NULL) AS refused
         FROM race_levels l GROUP BY l.status`,
    ),
    checksOpen(q),
    q.one<{ n: number; going: number | null }>("SELECT COUNT(*) AS n, SUM(c.status IN ('pending', 'active')) AS going FROM race_challenges c"),
    coinsBought(q),
    countReports(q, 'open'),
    recentRuns(q, null, 10),
  ]);
  const top = byLevel.slice(0, 5);
  const level = await levelRefs(
    q,
    top.map((l) => l.id),
  );
  const made = (status: RaceLevelStatus) => levels.find((l) => l.status === status);
  const count = (status: RaceLevelStatus) => Number(made(status)?.n ?? 0);
  const byAdmin = Number(made('hidden')?.by_admin ?? 0);
  const refused = Number(made('hidden')?.refused ?? 0);
  const perDay = new Map(daily.map((d) => [d.day, d]));
  return {
    players: Number(players?.n ?? 0),
    newPlayers7d: Number(newPlayers?.n ?? 0),
    active7d: Number(active?.players ?? 0),
    played: together(byLevel, Number(everyone?.n ?? 0)),
    plays7d: Number(active?.plays ?? 0),
    levels: {
      made: levels.reduce((n, l) => n + Number(l.n), 0),
      pending: count('pending'),
      published: count('published'),
      hidden: count('hidden') - byAdmin,
      unpublished: byAdmin - refused,
      refused,
      removed: count('removed'),
    },
    checks,
    challenges: { sent: Number(challenges?.n ?? 0), going: Number(challenges?.going ?? 0) },
    bought,
    openReports,
    days: days.map((day) => ({ day, plays: Number(perDay.get(day)?.plays ?? 0), players: Number(perDay.get(day)?.players ?? 0) })),
    topLevels: top.map(({ id, ...x }) => ({ ...x, ...level(id) })),
    topVehicles: byVehicle.slice(0, 5).map(({ id, ...x }) => ({ ...x, ...vehicleRef(id) })),
    recent,
  };
}
