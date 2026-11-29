/**
 * Season tables. A player's season points are the sum of their best total on each of the season's levels;
 * a team's are the sum over its fans (players whose current club it is). Banned players don't count.
 * Rank = 1 + the number of entries with more points, so ties share a rank.
 */
import type { LeaderboardKind, LeaderboardResponse, LeaderboardRow } from '@game/content/types';
import type { Queryable } from './db';

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 100;

/** Ranks rows by points, highest first; ties share a rank (1, 2, 2, 4). The order of tied rows is kept. */
export function rankRows<T extends { points: number }>(rows: readonly T[]): (T & { rank: number })[] {
  const sorted = [...rows].sort((a, b) => b.points - a.points);
  let rank = 0;
  let prev = Number.NaN;
  return sorted.map((r, i) => {
    if (r.points !== prev) {
      rank = i + 1;
      prev = r.points;
    }
    return { ...r, rank };
  });
}

/** Rank for a score that `higher` entries beat. */
export const rankFor = (higher: number): number => 1 + Math.max(0, higher);

export function parseLimit(v: unknown): number {
  const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : DEFAULT_LIMIT;
  return Math.max(1, Math.min(MAX_LIMIT, n || DEFAULT_LIMIT));
}

export const parseKind = (v: unknown): LeaderboardKind | null => (v === undefined || v === 'players' ? 'players' : v === 'teams' ? 'teams' : null);

/** A player's season points and rank (points 0 when they have none yet). */
export async function playerStanding(q: Queryable, seasonId: number, userId: number): Promise<{ points: number; rank: number; scored: boolean }> {
  const mine = await q.one<{ total_points: number | null }>('SELECT SUM(points) AS total_points FROM season_points WHERE season_id = ? AND user_id = ?', [
    seasonId,
    userId,
  ]);
  const scored = mine?.total_points !== null && mine?.total_points !== undefined;
  const points = Number(mine?.total_points ?? 0);
  const higher = await q.one<{ higher: number }>(
    `SELECT COUNT(*) AS higher FROM (
        SELECT sp.user_id
          FROM season_points sp JOIN users u ON u.id = sp.user_id
         WHERE sp.season_id = ? AND u.banned = 0
         GROUP BY sp.user_id
        HAVING SUM(sp.points) > ?
     ) t`,
    [seasonId, points],
  );
  return { points, rank: rankFor(Number(higher?.higher ?? 0)), scored };
}

export async function seasonLeaderboard(
  q: Queryable,
  seasonId: number,
  kind: LeaderboardKind,
  limit: number,
  viewer: { userId: number; teamId: number | null } | null,
): Promise<LeaderboardResponse> {
  if (kind === 'teams') {
    const rows = await q.rows<{ id: number; name: string; total_points: number; fans: number }>(
      `SELECT t.id, t.name, SUM(sp.points) AS total_points, COUNT(DISTINCT sp.user_id) AS fans
         FROM season_points sp
         JOIN users u ON u.id = sp.user_id
         JOIN teams t ON t.id = u.team_id
        WHERE sp.season_id = ? AND u.banned = 0
        GROUP BY t.id, t.name
        ORDER BY total_points DESC, t.id ASC`,
      [seasonId],
    );
    const ranked = rankRows(rows.map((r) => ({ id: r.id, name: r.name, teamId: r.id, points: Number(r.total_points), fans: Number(r.fans) })));
    const me = viewer ? (ranked.find((r) => r.id === viewer.teamId) ?? null) : null;
    return { seasonId, kind, rows: ranked.slice(0, limit).map(teamRow), me: me ? teamRow(me) : null };
  }

  const rows = await q.rows<{ id: number; username: string; team_id: number; total_points: number }>(
    `SELECT u.id, u.username, u.team_id, SUM(sp.points) AS total_points, MAX(sp.updated_at) AS reached_at
       FROM season_points sp JOIN users u ON u.id = sp.user_id
      WHERE sp.season_id = ? AND u.banned = 0
      GROUP BY u.id, u.username, u.team_id
      ORDER BY total_points DESC, reached_at ASC, u.id ASC
      LIMIT ?`,
    [seasonId, limit],
  );
  const ranked: LeaderboardRow[] = rankRows(rows.map((r) => ({ id: r.id, name: r.username, teamId: r.team_id, points: Number(r.total_points) }))).map(playerRow);
  let me: LeaderboardRow | null = null;
  if (viewer) {
    me = ranked.find((r) => r.id === viewer.userId) ?? null;
    if (!me) {
      const s = await playerStanding(q, seasonId, viewer.userId);
      const user = await q.one<{ username: string; team_id: number }>('SELECT username, team_id FROM users WHERE id = ?', [viewer.userId]);
      if (s.scored && user) me = { rank: s.rank, id: viewer.userId, name: user.username, teamId: user.team_id, points: s.points };
    }
  }
  return { seasonId, kind, rows: ranked, me };
}

const playerRow = (r: { rank: number; id: number; name: string; teamId: number; points: number }): LeaderboardRow => ({
  rank: r.rank,
  id: r.id,
  name: r.name,
  teamId: r.teamId,
  points: r.points,
});

const teamRow = (r: { rank: number; id: number; name: string; teamId: number; points: number; fans: number }): LeaderboardRow => ({
  rank: r.rank,
  id: r.id,
  name: r.name,
  teamId: r.teamId,
  points: r.points,
  fans: r.fans,
});
