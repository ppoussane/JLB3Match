/**
 * Notifications (the notifications table): what happened that a Jaddeh player should hear about, for the bell in the
 * game. Challenges sent to them, and how the ones they sent or took on went (challenges.ts, routes/race-challenges.ts);
 * players who went past their best on a level (routes/race.ts); admins' answers to the bugs they reported (reports.ts);
 * and whether an admin approved a level they made (routes/admin-race.ts). The game asks for the list about once a minute
 * while it's open (routes/race-notifications.ts) and pops up the new ones.
 */
import type { RaceNotification, RaceNotificationKind, RaceNotificationList } from '@race/net/types';
import type { Queryable } from './db';
import { playerLevels } from './userlevels';

/** How long notifications are kept (index.ts deletes older ones). */
export const NOTIFICATION_DAYS = 30;
/** The most notifications the game is sent at once, newest first. */
export const NOTIFICATION_LIST = 50;
/** The most players one run tells it went past their best: those nearest the top first. */
export const MAX_PASSED = 100;

export interface NewNotification {
  userId: number;
  kind: RaceNotificationKind;
  /** The other player (null: there is none, for what an admin answered or decided). */
  actorId: number | null;
  levelId: string | null;
  challengeId?: number;
  reportId?: number;
  mine?: number | null;
  theirs?: number | null;
  flag?: boolean;
  at: Date;
}

const meters = (v: number | null | undefined): number | null => (v === null || v === undefined ? null : Number(v));

/** Adds a notification for a Jaddeh player. */
export async function notify(q: Queryable, n: NewNotification): Promise<void> {
  await q.run(
    "INSERT INTO notifications (user_id, game, kind, actor_id, level_id, challenge_id, report_id, mine, theirs, flag, created_at) VALUES (?, 'jaddeh', ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [n.userId, n.kind, n.actorId, n.levelId, n.challengeId ?? null, n.reportId ?? null, meters(n.mine), meters(n.theirs), n.flag ? 1 : 0, n.at],
  );
}

/**
 * A new best on a level (`best`, up from `before`): tells the players it went past, those whose best was at least the
 * runner's old one and is short of the new one (MAX_PASSED at most, nearest the top first), except those in `skip`
 * (a challenge result told them already). Whoever held the level's record is told it was the record. An unread note
 * about the same runner on the same level makes way for the new one. Returns how many were told.
 */
export async function bestPassed(q: Queryable, runnerId: number, levelId: string, before: number, best: number, skip: readonly number[], at: Date): Promise<number> {
  const passed = await q.rows<{ user_id: number; distance: number }>(
    `SELECT b.user_id, b.distance
       FROM race_bests b JOIN users u ON u.id = b.user_id
      WHERE b.level_id = ? AND b.user_id <> ? AND u.banned = 0 AND b.distance >= ? AND b.distance < ?
      ORDER BY b.distance DESC, b.updated_at ASC
      LIMIT ${MAX_PASSED}`,
    [levelId, runnerId, before, best],
  );
  const told = passed.filter((p) => !skip.includes(p.user_id));
  if (told.length === 0) return 0;
  // The record was the top one's if nobody else is level with the new best or past it.
  const ahead = await q.one<{ n: number }>(
    'SELECT COUNT(*) AS n FROM race_bests b JOIN users u ON u.id = b.user_id WHERE b.level_id = ? AND b.user_id <> ? AND u.banned = 0 AND b.distance >= ?',
    [levelId, runnerId, best],
  );
  const record = Number(ahead?.n ?? 0) === 0 ? Number(passed[0].distance) : null;
  const ids = told.map((p) => p.user_id);
  await q.run(`DELETE FROM notifications WHERE user_id IN (${ids.map(() => '?').join(', ')}) AND kind = 'record_beaten' AND level_id = ? AND actor_id = ? AND read_at IS NULL`, [
    ...ids,
    levelId,
    runnerId,
  ]);
  await q.run(
    `INSERT INTO notifications (user_id, game, kind, actor_id, level_id, mine, theirs, flag, created_at) VALUES ${told.map(() => "(?, 'jaddeh', 'record_beaten', ?, ?, ?, ?, ?, ?)").join(', ')}`,
    told.flatMap((p) => [p.user_id, runnerId, levelId, Number(p.distance), best, Number(p.distance) === record ? 1 : 0, at]),
  );
  return told.length;
}

interface NotificationRow {
  id: number;
  kind: RaceNotificationKind;
  actor_id: number | null;
  actor_name: string | null;
  level_id: string | null;
  challenge_id: number | null;
  mine: number | null;
  theirs: number | null;
  flag: number;
  report_id: number | null;
  report_car: string | null;
  report_message: string | null;
  report_answer: string | null;
  created_at: Date;
  read_at: Date | null;
}

/**
 * Games from before bug reports (`reports` false; the store apps carry their own copy) stop working at a kind they don't
 * know, so they never get to see the kinds that came with those or later. (The ones after say that they need an update.)
 */
export const LATER_KINDS = "('report_answered', 'level_approved', 'level_refused')";
const known = (reports: boolean): string => (reports ? '' : ` AND n.kind NOT IN ${LATER_KINDS}`);

/** How many of a player's Jaddeh notifications they haven't read (as the list shows them). */
export async function unreadNotifications(q: Queryable, userId: number, reports: boolean): Promise<number> {
  const r = await q.one<{ n: number }>(
    `SELECT COUNT(*) AS n FROM notifications n LEFT JOIN users a ON a.id = n.actor_id
      WHERE n.user_id = ? AND n.game = 'jaddeh' AND n.read_at IS NULL AND (a.id IS NULL OR a.banned = 0)${known(reports)}`,
    [userId],
  );
  return Number(r?.n ?? 0);
}

/** A player's latest Jaddeh notifications, newest first. Those about players banned since don't show. */
export async function notificationList(q: Queryable, userId: number, reports: boolean): Promise<RaceNotificationList> {
  const rows = await q.rows<NotificationRow>(
    `SELECT n.id, n.kind, n.actor_id, a.username AS actor_name, n.level_id, n.challenge_id, n.mine, n.theirs, n.flag,
            n.report_id, p.car_id AS report_car, p.message AS report_message, p.answer AS report_answer, n.created_at, n.read_at
       FROM notifications n LEFT JOIN users a ON a.id = n.actor_id LEFT JOIN race_reports p ON p.id = n.report_id
      WHERE n.user_id = ? AND n.game = 'jaddeh' AND (a.id IS NULL OR a.banned = 0)${known(reports)}
      ORDER BY n.id DESC
      LIMIT ${NOTIFICATION_LIST}`,
    [userId],
  );
  const levels = await playerLevels(
    q,
    rows.flatMap((r) => (r.level_id ? [r.level_id] : [])),
    userId,
  );
  const notifications: RaceNotification[] = rows.map((r) => ({
    id: Number(r.id),
    kind: r.kind,
    actor: r.actor_id !== null && r.actor_name !== null ? { id: r.actor_id, username: r.actor_name } : null,
    levelId: r.level_id,
    level: r.level_id ? (levels.get(r.level_id) ?? null) : null,
    challengeId: r.challenge_id,
    mine: meters(r.mine),
    theirs: meters(r.theirs),
    flag: Number(r.flag) === 1,
    report: r.report_id === null ? null : { id: Number(r.report_id), carId: r.report_car, message: r.report_message ?? '', answer: r.report_answer ?? '' },
    createdAt: new Date(r.created_at).toISOString(),
    read: r.read_at !== null,
  }));
  return { notifications, unread: await unreadNotifications(q, userId, reports) };
}
