import { CITY_NIGHT, DESERT_CITY, JUNGLE, SEASIDE, SKY, VALLEY, type Theme } from './art/theme';
import type { TrackSpec } from './world/track';

// Levels: a place, a theme pack, and a track. A level is just data, so adding
// cities is a matter of adding entries here (later: from the admin panel).

export interface LevelDef {
  id: string;
  name: string;
  place: string; // country or region
  theme: Theme;
  price: number; // coins to unlock (0 = open from the start)
  difficulty: 1 | 2 | 3;
  feature: string; // what makes it play differently
  track: TrackSpec;
  goals: [number, number, number]; // distances for 1, 2 and 3 stars
}

const track = (seed: number, hillHeight: number, bumpiness: number, rampLength: number, wavelength: number): TrackSpec => ({
  seed,
  hillHeight,
  bumpiness,
  rampLength,
  wavelength,
  flatStart: 14,
  length: 20000,
});

export const LEVELS: LevelDef[] = [
  {
    id: 'alps',
    name: 'Alpine Valley',
    place: 'Switzerland',
    theme: VALLEY,
    price: 0,
    difficulty: 1,
    feature: 'Rolling hills',
    track: track(20261128, 1, 1, 1200, 1),
    goals: [500, 1000, 2000],
  },
  {
    id: 'tokyo',
    name: 'Tokyo',
    place: 'Japan',
    theme: CITY_NIGHT,
    price: 800,
    difficulty: 1,
    feature: 'Grippy asphalt',
    track: track(3307, 0.65, 0.35, 1500, 1.2),
    goals: [600, 1200, 2400],
  },
  {
    id: 'rio',
    name: 'Rio de Janeiro',
    place: 'Brazil',
    theme: SEASIDE,
    price: 2000,
    difficulty: 2,
    feature: 'Soft sand',
    track: track(9121, 0.85, 0.6, 1200, 1.1),
    goals: [500, 1000, 2000],
  },
  {
    id: 'dubai',
    name: 'Dubai',
    place: 'United Arab Emirates',
    theme: DESERT_CITY,
    price: 3500,
    difficulty: 2,
    feature: 'Long dunes',
    track: track(5150, 1.15, 0.45, 1000, 1.5),
    goals: [450, 900, 1800],
  },
  {
    id: 'amazon',
    name: 'Amazon Rainforest',
    place: 'Brazil',
    theme: JUNGLE,
    price: 5000,
    difficulty: 3,
    feature: 'Slippery mud',
    track: track(7781, 0.95, 2.0, 900, 0.85),
    goals: [400, 800, 1600],
  },
  {
    id: 'sky',
    name: 'Sky Islands',
    place: 'Above the clouds',
    theme: SKY,
    price: 8000,
    difficulty: 3,
    feature: 'Low gravity',
    track: track(4242, 1.35, 0.8, 900, 1.3),
    goals: [500, 1000, 2000],
  },
];

export const FIRST_LEVEL = LEVELS[0].id;

export function getLevel(id: string): LevelDef {
  return LEVELS.find((l) => l.id === id) ?? LEVELS[0];
}

export function starsFor(level: LevelDef, distance: number): number {
  return level.goals.filter((g) => distance >= g).length;
}
