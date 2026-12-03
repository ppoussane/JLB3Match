/**
 * When each part of a clear happens, with no graphics: balls fly out from a striker one cell after another, a
 * bomb's blast spreads, lightning picks out pieces one by one, and a special piece goes off when the blast that
 * sets it off reaches it.
 */
import { BUS_WIDTH } from '../core/match3';
import type { Blast, Hit, Pos, RemovedTile, Step } from '../core/types';

type ClearStep = Extract<Step, { kind: 'clear' }>;

/** A striker's balls: the wait before they leave, then the time they take over each cell. */
export const ROCKET = { lead: 40, cell: 30 };
/** A bomb swells, then its blast spreads. */
export const BOMB = { lead: 130, cell: 26 };
/** A golden ball winds up, then sends lightning to one piece after another; each shakes for a moment, then bursts. */
export const BOLT = { lead: 140, gap: 34, total: 480, charge: 170 };
/** Two golden balls together: everything goes, from the middle out. */
export const ALL = { lead: 150, cell: 30 };
/** Specials caught in a match go off just after it flashes. */
const FIRST_BLAST = 50;

export interface Popped {
  /** When the piece bursts, in ms from the start of the clear. */
  at: number;
  /** The blast that hit it. Missing: it was matched, or it set the blast off itself. */
  by?: Blast;
}

export interface ClearPlan {
  /** When each of the step's blasts starts. */
  blasts: number[];
  /** By the removed tile's id. */
  tiles: Map<number, Popped>;
  /** When each of the step's hits lands. */
  hits: number[];
  /** When the last of it happens. */
  end: number;
}

/** The pieces a golden ball strikes, nearest first, and when its lightning reaches each (from the blast's start). */
export function boltOrder(b: Blast): { pos: Pos; at: number }[] {
  const far = (p: Pos): number => Math.hypot(p.r - b.pos.r, p.c - b.pos.c);
  const list = b.targets.filter((p) => far(p) > 0).sort((p, q) => far(p) - far(q));
  const gap = Math.min(BOLT.gap, BOLT.total / Math.max(1, list.length));
  return list.map((pos, i) => ({ pos, at: BOLT.lead + i * gap }));
}

/** When a blast reaches each of its cells, from its start. */
function reach(b: Blast): { pos: Pos; at: number }[] {
  if (b.kind === 'color') return boltOrder(b).map((x) => ({ pos: x.pos, at: x.at + BOLT.charge }));
  return b.targets.map((pos) => {
    const dr = Math.abs(pos.r - b.pos.r);
    const dc = Math.abs(pos.c - b.pos.c);
    switch (b.kind) {
      case 'bomb':
      case 'bigBomb':
        return { pos, at: BOMB.lead + BOMB.cell * Math.hypot(dr, dc) };
      case 'all':
        return { pos, at: ALL.lead + ALL.cell * Math.hypot(dr, dc) };
      default:
        return { pos, at: ROCKET.lead + ROCKET.cell * Math.max(dr, dc) };
    }
  });
}

/** When the piece that sets a blast off is gone, from the blast's start. */
function spent(b: Blast): number {
  switch (b.kind) {
    case 'bomb':
    case 'bigBomb':
      return BOMB.lead;
    case 'all':
      return ALL.lead;
    case 'color':
      return (boltOrder(b).at(-1)?.at ?? BOLT.lead) + 60;
    default:
      return ROCKET.lead;
  }
}

export function planClear(step: ClearStep): ClearPlan {
  const key = (p: Pos): string => `${p.r},${p.c}`;
  /** For each wave, when its blasts first reach a cell and which one gets there. */
  const reached = new Map<number, Map<string, { at: number; by: Blast }>>();
  const origins = new Map<string, number>();
  const first = (wave: number, cells: Pos[]): { at: number; by: Blast } | undefined => {
    const m = reached.get(wave);
    let best: { at: number; by: Blast } | undefined;
    for (const p of cells) {
      const x = m?.get(key(p));
      if (x && (!best || x.at < best.at)) best = x;
    }
    return best;
  };

  // Blasts come in order of their wave, so the one that set a special off has already been placed.
  const blasts = step.blasts.map((b) => {
    const start = b.wave === 0 ? FIRST_BLAST : (first(b.wave - 1, [b.pos])?.at ?? FIRST_BLAST + b.wave * 140);
    const m = reached.get(b.wave) ?? new Map<string, { at: number; by: Blast }>();
    reached.set(b.wave, m);
    for (const { pos, at } of reach(b)) {
      const old = m.get(key(pos));
      if (!old || start + at < old.at) m.set(key(pos), { at: start + at, by: b });
    }
    origins.set(key(b.pos), Math.max(origins.get(key(b.pos)) ?? 0, start + spent(b)));
    return start;
  });

  // Matched pieces go one after another along their line, close enough to feel like one pop.
  const lineStart = new Map<number, number>();
  for (const r of step.removed) if (r.wave === 0) lineStart.set(r.color, Math.min(lineStart.get(r.color) ?? Infinity, r.pos.r + r.pos.c));

  let end = 0;
  const tiles = new Map<number, Popped>();
  const popped = (r: RemovedTile): Popped => {
    const own = origins.get(key(r.pos));
    if (own !== undefined) return { at: own };
    if (r.wave === 0) return { at: Math.min(60, (r.pos.r + r.pos.c - (lineStart.get(r.color) ?? 0)) * 14) };
    return first(r.wave - 1, [r.pos]) ?? { at: r.wave * 140 };
  };
  for (const r of step.removed) {
    const p = popped(r);
    tiles.set(r.id, p);
    end = Math.max(end, p.at);
  }
  const hits = (step.hits ?? []).map((h: Hit) => {
    const cells = h.type === 'bus' ? Array.from({ length: BUS_WIDTH }, (_, i) => ({ r: h.pos.r, c: h.pos.c + i })) : [h.pos];
    const at = h.wave === 0 ? 70 : (first(h.wave - 1, cells)?.at ?? h.wave * 140);
    end = Math.max(end, at);
    return at;
  });
  return { blasts, tiles, hits, end: Math.max(end, ...blasts) };
}
