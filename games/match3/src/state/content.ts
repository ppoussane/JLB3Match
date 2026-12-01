import { DEFAULT_CONTENT } from '../content/defaults';
import { type Content, DEFAULT_PITCH, type SeasonDef, type StadiumDef, type TeamDef } from '../content/types';
import type { LevelDef } from '../core/types';
import { api } from './api';

/**
 * Teams, stadiums and seasons. The game asks the server for them at start-up; if it can't be reached it
 * uses the copy from the last visit, and the very first time the content built into the game.
 */
const CACHE_KEY = 'matchday.content.v1';

export let content: Content = DEFAULT_CONTENT;
/** True when the content came from the server on this visit (so runs can be played for the season tables). */
export let contentOnline = false;

function usable(c: unknown): c is Content {
  const x = c as Content;
  return !!x && Array.isArray(x.teams) && x.teams.length > 0 && Array.isArray(x.stadiums) && Array.isArray(x.seasons);
}

export async function loadContent(): Promise<void> {
  try {
    const fresh = await api.content();
    if (usable(fresh)) {
      content = fresh;
      contentOnline = true;
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(fresh));
      } catch {
        // storage full or blocked: fine, we have it for this visit
      }
      return;
    }
  } catch {
    // offline or no server: fall back below
  }
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as unknown;
    if (usable(cached)) content = cached;
  } catch {
    // corrupt cache: use the built-in content
  }
}

/** A team by id, or by the slug old saves stored ('crimson'). Falls back to the first team. */
export function teamById(id: number | string | null | undefined): TeamDef {
  return content.teams.find((t) => t.id === id || t.slug === id || String(t.id) === id) ?? content.teams[0];
}

export function stadiumById(id: number | null | undefined): StadiumDef | undefined {
  return content.stadiums.find((s) => s.id === id);
}

const FALLBACK_STADIUM: StadiumDef = {
  id: 0,
  name: 'Matchday Park',
  city: '',
  capacity: 40000,
  sky: 'night',
  seats: '#2a3a66',
  accent: '#ffcf3a',
  grass: '#1f8a3e',
  image: null,
};

/** The team's home ground. */
export function homeStadium(team: TeamDef): StadiumDef {
  return stadiumById(team.stadiumId) ?? content.stadiums[0] ?? FALLBACK_STADIUM;
}

/** The grass colour of a season's pitch (content cached from an older server has none). */
export function pitchFor(season: SeasonDef | undefined): string {
  return season?.pitch && /^#[0-9a-f]{6}$/i.test(season.pitch) ? season.pitch : DEFAULT_PITCH;
}

/**
 * Where a level is played: the player's home stadium in a 'home' season, otherwise the season's stadiums
 * in turn (level 1 at the first, level 2 at the second, round again when the list runs out).
 */
export function venueFor(season: SeasonDef | undefined, index: number, team: TeamDef): StadiumDef {
  if (!season || season.venue === 'home' || season.stadiums.length === 0) return homeStadium(team);
  return stadiumById(season.stadiums[index % season.stadiums.length]) ?? homeStadium(team);
}

export interface LevelRef {
  season: SeasonDef;
  level: LevelDef;
  /** Position in the season, from 0. */
  index: number;
}

export function findLevel(levelId: number): LevelRef | null {
  for (const season of content.seasons) {
    const index = season.levels.findIndex((l) => l.id === levelId);
    if (index >= 0) return { season, level: season.levels[index], index };
  }
  return null;
}

/** Is the season's competition running now? (No dates: always.) */
export function seasonOpen(season: SeasonDef, now = Date.now()): boolean {
  const start = season.startsAt ? Date.parse(season.startsAt) : -Infinity;
  const end = season.endsAt ? Date.parse(season.endsAt) : Infinity;
  return now >= start && now <= end;
}

/** Seasons whose competition has started (or that have no dates), in order. */
export function playableSeasons(): SeasonDef[] {
  const now = Date.now();
  const list = content.seasons.filter((s) => s.levels.length > 0 && (!s.startsAt || Date.parse(s.startsAt) <= now));
  return list.length > 0 ? list : content.seasons.filter((s) => s.levels.length > 0);
}
