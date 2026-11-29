import { CARS, type CarClass } from './carData';

// Upgrades are bought with coins, per car, up to MAX_LEVEL each. They scale
// the car class's base numbers; the physics code only ever sees the result.

export type UpgradeId = 'engine' | 'tires' | 'suspension' | 'fuel' | 'body';
export type UpgradeLevels = Record<UpgradeId, number>;

export const MAX_LEVEL = 8;

export const UPGRADES: { id: UpgradeId; name: string; desc: string }[] = [
  { id: 'engine', name: 'Engine', desc: 'More power and top speed' },
  { id: 'tires', name: 'Tires', desc: 'More grip on steep hills' },
  { id: 'suspension', name: 'Suspension', desc: 'Softer landings, better air control' },
  { id: 'fuel', name: 'Fuel tank', desc: 'Drive further on one tank' },
  { id: 'body', name: 'Body armor', desc: 'Take more hits before wrecking' },
];

export const NO_UPGRADES: UpgradeLevels = { engine: 0, tires: 0, suspension: 0, fuel: 0, body: 0 };
const MAXED: UpgradeLevels = { engine: MAX_LEVEL, tires: MAX_LEVEL, suspension: MAX_LEVEL, fuel: MAX_LEVEL, body: MAX_LEVEL };

/** Coins needed to go from `level` to `level + 1`. */
export function upgradeCost(cls: CarClass, level: number): number {
  return Math.round((cls.upgradeBase * Math.pow(1.55, level)) / 50) * 50;
}

/** The class numbers after upgrades. */
export function applyUpgrades(cls: CarClass, lv: UpgradeLevels): CarClass {
  return {
    ...cls,
    torque: cls.torque * (1 + 0.1 * lv.engine),
    topSpeed: cls.topSpeed * (1 + 0.04 * lv.engine),
    grip: cls.grip * (1 + 0.06 * lv.tires),
    suspensionDamping: Math.min(0.95, cls.suspensionDamping + 0.025 * lv.suspension),
    airTorque: cls.airTorque * (1 + 0.07 * lv.suspension),
    bodyHitScale: cls.bodyHitScale * (1 - 0.06 * lv.suspension),
    fuelCapacity: cls.fuelCapacity * (1 + 0.15 * lv.fuel),
    health: cls.health * (1 + 0.15 * lv.body),
  };
}

export type StatId = 'speed' | 'power' | 'grip' | 'range' | 'armor';

export const STATS: { id: StatId; name: string }[] = [
  { id: 'speed', name: 'Speed' },
  { id: 'power', name: 'Power' },
  { id: 'grip', name: 'Grip' },
  { id: 'range', name: 'Fuel' },
  { id: 'armor', name: 'Armor' },
];

function rawStats(c: CarClass): Record<StatId, number> {
  return {
    speed: c.topSpeed,
    power: c.torque / (c.mass + 2),
    grip: c.grip,
    range: c.fuelCapacity / c.fuelUse,
    armor: c.health,
  };
}

// Bars are scaled against the best fully upgraded car, so every bar fits.
const STAT_MAX = (() => {
  const max: Record<StatId, number> = { speed: 0, power: 0, grip: 0, range: 0, armor: 0 };
  for (const car of CARS) {
    const s = rawStats(applyUpgrades(car.cls, MAXED));
    for (const k of Object.keys(max) as StatId[]) max[k] = Math.max(max[k], s[k]);
  }
  return max;
})();

/** Stats as 0..1 bar lengths. */
export function statBars(c: CarClass): Record<StatId, number> {
  const s = rawStats(c);
  const out = { ...s };
  for (const k of Object.keys(s) as StatId[]) out[k] = s[k] / STAT_MAX[k];
  return out;
}
