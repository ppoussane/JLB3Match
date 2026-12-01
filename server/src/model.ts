/** Database rows and how they map to the shared content types. */
import type { KitPattern, PlayerDef, PlayerFace, Position, Sky, StadiumDef, Status, TeamDef, Venue } from '@game/content/types';
import type { LevelDef } from '@game/core/types';

export interface StadiumRow {
  id: number;
  name: string;
  city: string;
  capacity: number;
  sky: Sky;
  seats: string;
  accent: string;
  grass: string;
  image: string | null;
}

export interface TeamRow {
  id: number;
  slug: string;
  name: string;
  short: string;
  kit_primary: string;
  kit_secondary: string;
  kit_trim: string;
  kit_pattern: KitPattern;
  badge: string | null;
  stadium_id: number;
  sort_order: number;
}

export interface PlayerRow {
  id: number;
  team_id: number;
  name: string;
  shirt_number: number;
  position: Position;
  face: unknown;
  photo: string | null;
  sort_order: number;
}

export interface SeasonRow {
  id: number;
  name: string;
  venue: Venue;
  stadium_ids: unknown;
  pitch: string;
  starts_at: Date | null;
  ends_at: Date | null;
  status: Status;
  sort_order: number;
}

export interface LevelRow {
  id: number;
  season_id: number;
  sort_order: number;
  status: Status;
  name: string;
  definition: unknown;
  version: number;
}

/** mysql2 parses JSON columns; accept a string too, in case a driver setting changes. */
export function json<T>(v: unknown): T {
  return (typeof v === 'string' ? JSON.parse(v) : v) as T;
}

export const iso = (d: Date | string | null | undefined): string | null => (d ? new Date(d).toISOString() : null);

export function toStadium(r: StadiumRow): StadiumDef {
  return {
    id: r.id,
    name: r.name,
    city: r.city,
    capacity: Number(r.capacity),
    sky: r.sky,
    seats: r.seats,
    accent: r.accent,
    grass: r.grass,
    image: r.image ?? null,
  };
}

export function toPlayer(r: PlayerRow): PlayerDef {
  return { id: r.id, name: r.name, number: Number(r.shirt_number), position: r.position, face: json<PlayerFace>(r.face), photo: r.photo ?? null };
}

export function toTeam(r: TeamRow, players: PlayerDef[]): TeamDef {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    short: r.short,
    primary: r.kit_primary,
    secondary: r.kit_secondary,
    trim: r.kit_trim,
    pattern: r.kit_pattern,
    badge: r.badge ?? null,
    stadiumId: r.stadium_id,
    players,
  };
}

/** The stored definition plus the level's id. */
export function toLevel(r: Pick<LevelRow, 'id' | 'definition'>): LevelDef {
  const def = json<Omit<LevelDef, 'id'>>(r.definition);
  return { ...def, id: r.id };
}

/** Sort by sort_order, then id. */
export const byOrder = <T extends { sort_order: number; id: number }>(a: T, b: T): number => a.sort_order - b.sort_order || a.id - b.id;

/** JSON with object keys sorted, so two definitions can be compared whatever order MySQL returns keys in. */
export function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? 'null' : stableStringify(x))).join(',')}]`;
  if (v && typeof v === 'object') {
    const entries = Object.entries(v as Record<string, unknown>)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, x]) => `${JSON.stringify(k)}:${stableStringify(x)}`).join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

/** The level definition without its id, as stored. */
export function definitionOf(level: LevelDef | Omit<LevelDef, 'id'>): Omit<LevelDef, 'id'> {
  const { id: _id, ...def } = level as LevelDef;
  return def;
}
