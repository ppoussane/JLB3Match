/** Names for Jaddeh's levels and vehicles in the admin panel (English, as the game's own data has them). */
import { findCar, fullName } from '@race/game/car/carData';
import { FINISHES } from '@race/game/car/paints';
import { UPGRADES } from '@race/game/car/upgrades';
import { LEVELS } from '@race/game/levels';
import { isUserLevelId, userLevelId, userLevelNumber } from '@race/game/userLevels';
import type { AdminRef } from './admin-api';
import type { Queryable } from './db';

/** A vehicle by its id ("Toyota Corolla Cross"); one the game doesn't have (any more) keeps its id. */
export function vehicleRef(id: string): AdminRef {
  const car = findCar(id);
  return car ? { id: car.cls.id, name: fullName(car) } : { id, name: id, gone: true };
}

/**
 * What a change to a player's coins was for (race_wallet_log.ref): the id of a level, or the name of a vehicle, an upgrade
 * step ("Engine 3 for the Toyota Corolla") or a paint finish. Neither for the rest (runs, gifts, purchases).
 */
export function coinItem(ref: string): { level: string | null; name: string | null } {
  if (isUserLevelId(ref)) return { level: ref, name: null };
  const [kind, id, part, step] = ref.split(':');
  if (kind === 'level') return { level: id, name: null };
  if (kind !== 'car' && kind !== 'upgrade' && kind !== 'finish') return { level: null, name: null };
  const car = vehicleRef(id).name;
  if (kind === 'car') return { level: null, name: car };
  const what = kind === 'upgrade' ? `${UPGRADES.find((u) => u.id === part)?.name ?? part} ${step}` : `${FINISHES.find((f) => f.id === part)?.name ?? part} paint`;
  return { level: null, name: `${what} for the ${car}` };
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
