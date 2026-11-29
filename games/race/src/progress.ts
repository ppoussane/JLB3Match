// Garage actions: buying cars, choosing one, buying upgrades.
// Each returns the new save, or null if it isn't allowed (e.g. not enough coins).
// When accounts arrive, these become server calls so coins can't be faked.

import { getCar } from './game/car/carData';
import { MAX_LEVEL, upgradeCost, type UpgradeId } from './game/car/upgrades';
import { getLevel } from './game/levels';
import { levelsFor, loadSave, writeSave, type SaveData } from './storage';

export function unlockLevel(levelId: string): SaveData | null {
  const save = loadSave();
  const level = getLevel(levelId);
  if (save.levels.includes(level.id) || save.bank < level.price) return null;
  return writeSave({ bank: save.bank - level.price, levels: [...save.levels, level.id], level: level.id });
}

export function selectLevel(levelId: string): SaveData | null {
  const save = loadSave();
  if (!save.levels.includes(levelId)) return null;
  return writeSave({ level: levelId });
}

export function buyCar(carId: string): SaveData | null {
  const save = loadSave();
  const { cls } = getCar(carId);
  if (save.owned.includes(cls.id) || save.bank < cls.price) return null;
  return writeSave({ bank: save.bank - cls.price, owned: [...save.owned, cls.id], selected: cls.id });
}

export function selectCar(carId: string): SaveData | null {
  const save = loadSave();
  if (!save.owned.includes(carId)) return null;
  return writeSave({ selected: carId });
}

export function buyUpgrade(carId: string, id: UpgradeId): SaveData | null {
  const save = loadSave();
  const { cls } = getCar(carId);
  if (!save.owned.includes(cls.id)) return null;
  const levels = levelsFor(save, cls.id);
  if (levels[id] >= MAX_LEVEL) return null;
  const cost = upgradeCost(cls, levels[id]);
  if (save.bank < cost) return null;
  return writeSave({
    bank: save.bank - cost,
    upgrades: { ...save.upgrades, [cls.id]: { ...levels, [id]: levels[id] + 1 } },
  });
}
