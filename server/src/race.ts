/** Road Atlas rules on the server: which runs are believable, and the leaderboards. */
import { findCar, type CarModel } from '@race/game/car/carData';
import { applyUpgrades, MAX_LEVEL, UPGRADES, type UpgradeLevels } from '@race/game/car/upgrades';
import { LEVELS, type LevelDef } from '@race/game/levels';
import type { RaceBoard, RaceBoardRow } from '@race/net/types';
import type { Queryable } from './db';

/** While the games are being tested, a signed-in admin's wallet is topped up to this when the game starts. */
export const ADMIN_TEST_COINS = 10_000_000;

export const raceLevel = (id: string): LevelDef | null => LEVELS.find((l) => l.id === id) ?? null;
/** A vehicle by id; the first cars' old ids still work (older game versions send them). */
export const raceCar = (id: string): CarModel | null => findCar(id);

const MAXED = Object.fromEntries(UPGRADES.map((u) => [u.id, MAX_LEVEL])) as UpgradeLevels;

/**
 * How much faster than its top speed a car may average over a run: downhill stretches, jumps and low
 * gravity push past the engine's limit. The clock includes the start lights and pauses, so this is generous.
 */
export const SPEED_SLACK = 1.35;
/** Meters allowed on top, so a very short run is never refused. */
const DISTANCE_SLACK = 30;

/** The furthest a car can get in `seconds`, fully upgraded and with slack. Runs further than this aren't counted. */
export function maxRunDistance(carId: string, seconds: number): number {
  const car = raceCar(carId);
  if (!car) return 0;
  const topSpeed = applyUpgrades(car.cls, MAXED).topSpeed;
  return topSpeed * SPEED_SLACK * Math.max(0, seconds) + DISTANCE_SLACK;
}

/** Place for a distance on a level's board: 1 + the players further along (equal distances share a place). */
export async function raceRank(q: Queryable, levelId: string, distance: number): Promise<number> {
  const r = await q.one<{ ahead: number }>(
    `SELECT COUNT(*) AS ahead
       FROM race_bests b JOIN users u ON u.id = b.user_id
      WHERE b.level_id = ? AND u.banned = 0 AND b.distance > ?`,
    [levelId, distance],
  );
  return Number(r?.ahead ?? 0) + 1;
}

interface BestRow {
  user_id: number;
  username: string;
  distance: number;
  car_id: string;
}

/**
 * The top `limit` players on a level (who got there first goes first on a tie), and the viewer's own row. Their
 * challenge wins are 0 here: boardWithWins (challenges.ts) fills them in.
 */
export async function raceBoard(q: Queryable, levelId: string, limit: number, viewerId: number | null): Promise<RaceBoard> {
  const rows = await q.rows<BestRow>(
    `SELECT b.user_id, u.username, b.distance, b.car_id
       FROM race_bests b JOIN users u ON u.id = b.user_id
      WHERE b.level_id = ? AND u.banned = 0
      ORDER BY b.distance DESC, b.updated_at ASC, b.user_id ASC
      LIMIT ?`,
    [levelId, limit],
  );
  const out: RaceBoardRow[] = [];
  rows.forEach((r, i) => {
    const distance = Number(r.distance);
    const prev = out[i - 1];
    out.push({ rank: prev && prev.distance === distance ? prev.rank : i + 1, userId: r.user_id, username: r.username, distance, carId: r.car_id, wins: 0 });
  });

  let me: RaceBoardRow | null = viewerId === null ? null : (out.find((r) => r.userId === viewerId) ?? null);
  if (viewerId !== null && !me) {
    const mine = await q.one<BestRow>(
      `SELECT b.user_id, u.username, b.distance, b.car_id
         FROM race_bests b JOIN users u ON u.id = b.user_id
        WHERE b.user_id = ? AND b.level_id = ?`,
      [viewerId, levelId],
    );
    if (mine) {
      const distance = Number(mine.distance);
      me = { rank: await raceRank(q, levelId, distance), userId: viewerId, username: mine.username, distance, carId: mine.car_id, wins: 0 };
    }
  }
  return { levelId, rows: out, me };
}
