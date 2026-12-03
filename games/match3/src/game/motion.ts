/**
 * How pieces move on the board, with no graphics: falling under gravity, and the springs that make a piece
 * squash when it lands, rock when it is knocked and lean after the player's finger.
 */
import type { PathPoint, Pos } from '../core/types';

/** Gravity and top speed of falling pieces, in cells and seconds. */
const GRAVITY = 190;
const TOP_SPEED = 24;
/** Time and distance it takes to reach the top speed. */
const SPEEDUP = TOP_SPEED / GRAVITY;
const SPEEDUP_CELLS = (TOP_SPEED * SPEEDUP) / 2;

/** Cells fallen `ms` after being let go. */
export function cellsFallen(ms: number): number {
  const t = ms / 1000;
  if (t <= 0) return 0;
  return t < SPEEDUP ? (GRAVITY * t * t) / 2 : SPEEDUP_CELLS + (t - SPEEDUP) * TOP_SPEED;
}

/** How long a fall of `cells` takes, in ms. */
export function fallTime(cells: number): number {
  if (cells <= 0) return 0;
  return 1000 * (cells < SPEEDUP_CELLS ? Math.sqrt((2 * cells) / GRAVITY) : SPEEDUP + (cells - SPEEDUP_CELLS) / TOP_SPEED);
}

/** The same fall as a tween ease: from rest, speeding up like a piece that falls `cells`. */
export function fallEase(cells: number): (k: number) => number {
  const ms = fallTime(cells);
  return (k) => cellsFallen(k * ms) / cells;
}

/**
 * Where a piece is at gravity tick `t` (a fraction between two whole ticks) on the path the engine gave it.
 * It waits in a cell until the tick in which the engine moves it on.
 */
export function onPath(from: Pos, path: readonly PathPoint[], t: number): Pos {
  let at: Pos = from;
  for (const p of path) {
    if (t <= p.t - 1) break;
    if (t < p.t) {
      const k = t - (p.t - 1);
      return { r: at.r + (p.r - at.r) * k, c: at.c + (p.c - at.c) * k };
    }
    at = p;
  }
  return { r: at.r, c: at.c };
}

/** Stiffness and damping of each spring: a quick nudge, a jelly squash and a slower rocking. */
const NUDGE = { k: 430, d: 21 };
const SQUASH = { k: 560, d: 16 };
const TILT = { k: 300, d: 12 };
/** Longest step the springs are worked out in, in seconds. */
const MAX_STEP = 1 / 90;

/** One piece's springs. Each value is pulled back to 0; give its speed a push to set it off. */
export class Jiggle {
  /** Offset from where the piece belongs, in game units. */
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  /** Flattened (above 0) or stretched (below 0), as a share of the piece's height. */
  squash = 0;
  vs = 0;
  /** Degrees. */
  tilt = 0;
  vt = 0;

  /** Moves the springs on by `dt` seconds. False once they have settled. */
  step(dt: number): boolean {
    const n = Math.max(1, Math.ceil(dt / MAX_STEP));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.vx += (-NUDGE.k * this.x - NUDGE.d * this.vx) * h;
      this.vy += (-NUDGE.k * this.y - NUDGE.d * this.vy) * h;
      this.vs += (-SQUASH.k * this.squash - SQUASH.d * this.vs) * h;
      this.vt += (-TILT.k * this.tilt - TILT.d * this.vt) * h;
      this.x += this.vx * h;
      this.y += this.vy * h;
      this.squash += this.vs * h;
      this.tilt += this.vt * h;
    }
    const still =
      Math.abs(this.x) + Math.abs(this.y) < 0.15 &&
      Math.abs(this.vx) + Math.abs(this.vy) < 6 &&
      Math.abs(this.squash) < 0.002 &&
      Math.abs(this.vs) < 0.06 &&
      Math.abs(this.tilt) < 0.1 &&
      Math.abs(this.vt) < 3;
    if (still) this.stop();
    return !still;
  }

  stop(): void {
    this.x = this.y = this.vx = this.vy = this.squash = this.vs = this.tilt = this.vt = 0;
  }
}
