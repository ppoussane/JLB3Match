import { describe, expect, it } from 'vitest';
import { Match3 } from '../core/match3';
import type { Blast, LevelDef, RemovedTile, Step } from '../core/types';
import { Jiggle, cellsFallen, fallEase, fallTime, onPath } from './motion';
import { BOMB, ROCKET, boltOrder, planClear } from './timing';

type ClearStep = Extract<Step, { kind: 'clear' }>;

describe('falling', () => {
  it('speeds up from rest to a top speed, and fallTime is its inverse', () => {
    expect(cellsFallen(0)).toBe(0);
    expect(cellsFallen(-50)).toBe(0);
    for (const n of [0.2, 1, 1.5, 2, 5, 11]) expect(cellsFallen(fallTime(n))).toBeCloseTo(n, 6);
    const perCell = [1, 2, 3, 4, 8, 9].map((n) => fallTime(n) - fallTime(n - 1));
    for (let i = 1; i < perCell.length; i++) expect(perCell[i]).toBeLessThanOrEqual(perCell[i - 1] + 1e-9);
    const ease = fallEase(7);
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBeCloseTo(1, 6);
    expect(ease(0.5)).toBeLessThan(0.5);
  });

  it('follows the path, waiting for cells that empty later', () => {
    const from = { r: 2, c: 3 };
    const path = [
      { r: 3, c: 3, t: 1 },
      { r: 4, c: 4, t: 4 },
    ];
    expect(onPath(from, path, 0)).toEqual(from);
    expect(onPath(from, path, 0.5)).toEqual({ r: 2.5, c: 3 });
    expect(onPath(from, path, 2)).toEqual({ r: 3, c: 3 });
    expect(onPath(from, path, 3.5)).toEqual({ r: 3.5, c: 3.5 });
    expect(onPath(from, path, 9)).toEqual({ r: 4, c: 4 });
  });
});

describe('springs', () => {
  it('swings out, comes back and settles within a second, at any frame rate', () => {
    for (const fps of [30, 60, 120]) {
      const j = new Jiggle();
      j.vs = 6;
      j.vx = 700;
      j.vt = 200;
      let most = 0;
      let wide = 0;
      let frames = 0;
      while (j.step(1 / fps)) {
        most = Math.max(most, j.squash);
        wide = Math.max(wide, j.x);
        if (++frames > fps) break;
      }
      expect(frames, `${fps} fps`).toBeLessThan(fps);
      expect(most).toBeGreaterThan(0.1);
      expect(most).toBeLessThan(0.25);
      expect(wide).toBeGreaterThan(8);
      expect(wide).toBeLessThan(30);
      expect([j.x, j.squash, j.tilt]).toEqual([0, 0, 0]);
    }
  });
});

const tile = (id: number, r: number, c: number, wave: number): RemovedTile => ({ id, pos: { r, c }, color: 0, special: 'none', kind: 'piece', wave, dist: 0 });
const clear = (removed: RemovedTile[], blasts: Blast[]): ClearStep => ({ kind: 'clear', combo: 1, removed, created: [], blasts, hits: [], points: 0, score: 0, goals: [] });

describe('the timing of a clear', () => {
  it("bursts pieces as a striker's balls pass, and sets off a bomb when a ball reaches it", () => {
    const row: Blast = { kind: 'row', pos: { r: 4, c: 1 }, wave: 0, targets: Array.from({ length: 8 }, (_, c) => ({ r: 4, c })) };
    const bomb: Blast = { kind: 'bomb', pos: { r: 4, c: 6 }, wave: 1, targets: [{ r: 3, c: 6 }, { r: 4, c: 6 }] };
    const plan = planClear(clear([tile(1, 4, 1, 0), tile(2, 4, 2, 1), tile(3, 4, 5, 1), tile(4, 4, 6, 1), tile(5, 3, 6, 2)], [row, bomb]));
    const at = (id: number): number => plan.tiles.get(id)!.at;
    expect(at(3) - at(2)).toBeCloseTo(3 * ROCKET.cell);
    expect(plan.tiles.get(2)!.by).toBe(row);
    expect(plan.blasts[1]).toBeCloseTo(plan.blasts[0] + ROCKET.lead + 5 * ROCKET.cell);
    // The bomb itself stays until it goes off.
    expect(at(4)).toBeCloseTo(plan.blasts[1] + BOMB.lead);
    expect(at(5)).toBeCloseTo(plan.blasts[1] + BOMB.lead + BOMB.cell);
    expect(plan.end).toBe(at(5));
  });

  it('keeps a golden ball until its last bolt, and strikes the nearest pieces first', () => {
    const targets = [{ r: 0, c: 0 }, { r: 3, c: 4 }, { r: 8, c: 8 }];
    const b: Blast = { kind: 'color', pos: { r: 3, c: 3 }, wave: 0, targets };
    expect(boltOrder(b).map((x) => x.pos)).toEqual([targets[1], targets[0], targets[2]]);
    const plan = planClear(clear([{ ...tile(9, 3, 3, 0), special: 'golden', color: -1 }, tile(1, 3, 4, 1), tile(2, 8, 8, 1)], [b]));
    expect(plan.tiles.get(1)!.at).toBeLessThan(plan.tiles.get(2)!.at);
    expect(plan.tiles.get(9)!.at).toBeGreaterThan(plan.blasts[0] + boltOrder(b)[2].at);
  });

  it('gives every removed piece and hit of real games a time, in order and not too late', () => {
    const level: LevelDef = {
      id: 0,
      name: 'timing',
      rows: 11,
      cols: 8,
      colors: 4,
      moves: 99,
      times: { average: 3, top10: 2, record: 1 },
      goals: [{ type: 'score', target: 1e9 }],
      stars: [1, 2, 3],
      board: {
        shape: Array.from({ length: 11 }, () => '########'),
        items: [
          { type: 'bus', r: 7, c: 2, hp: 5 },
          { type: 'stone', r: 4, c: 4, hp: 2 },
          { type: 'ice', r: 9, c: 1, hp: 2 },
          { type: 'frozen', r: 9, c: 6, hp: 2 },
        ],
      },
    };
    let clears = 0;
    let chains = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const m = new Match3(level, seed);
      for (let i = 0; i < 40; i++) {
        const hint = m.findHint();
        if (!hint) break;
        for (const s of m.trySwap(hint[0], hint[1]).steps) {
          if (s.kind !== 'clear') continue;
          clears++;
          const plan = planClear(s);
          expect(plan.tiles.size).toBe(s.removed.length);
          expect(plan.hits).toHaveLength(s.hits!.length);
          for (const x of [...plan.blasts, ...plan.hits, ...[...plan.tiles.values()].map((t) => t.at)]) {
            expect(Number.isFinite(x)).toBe(true);
            expect(x).toBeGreaterThanOrEqual(0);
            expect(x).toBeLessThanOrEqual(plan.end);
          }
          s.blasts.forEach((b, j) => {
            if (b.wave > 0) chains++;
            expect(plan.end).toBeGreaterThanOrEqual(plan.blasts[j]);
          });
          expect(plan.end).toBeLessThan(4000);
        }
      }
    }
    expect(clears).toBeGreaterThan(100);
    expect(chains).toBeGreaterThan(0);
  });
});
