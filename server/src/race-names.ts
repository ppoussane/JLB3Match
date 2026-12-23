/** Names for Jaddeh's levels and vehicles in the admin panel (English, as the game's own data has them). */
import { findCar, fullName } from '@race/game/car/carData';
import { LEVELS } from '@race/game/levels';
import { isUserLevelId, userLevelId, userLevelNumber } from '@race/game/userLevels';
import type { AdminRef } from './admin-api';
import type { Queryable } from './db';

/** A vehicle by its id ("Toyota Corolla Cross"); one the game doesn't have (any more) keeps its id. */
export function vehicleRef(id: string): AdminRef {
  const car = findCar(id);
  return car ? { id: car.cls.id, name: fullName(car) } : { id, name: id, gone: true };
}

/** Names the levels in `ids`: the game's own, and players' levels as they're called now. */
export async function levelRefs(q: Queryable, ids: Iterable<string>): Promise<(id: string) => AdminRef> {
  const numbers = [...new Set(ids)].flatMap((id) => userLevelNumber(id) ?? []);
  const rows = numbers.length ? await q.rows<{ id: number; name: string }>(`SELECT id, name FROM race_levels WHERE id IN (${numbers.map(() => '?').join(', ')})`, numbers) : [];
  const names = new Map(rows.map((r) => [userLevelId(Number(r.id)), r.name]));
  // (A level goes from the table when its maker's account is deleted; runs on it stay with those who drove it.)
  return (id) => {
    const name = isUserLevelId(id) ? names.get(id) : LEVELS.find((l) => l.id === id)?.name;
    return name === undefined ? { id, name: `Deleted level ${id}`, gone: true } : { id, name };
  };
}
