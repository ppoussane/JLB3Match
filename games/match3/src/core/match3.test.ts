import { describe, expect, it } from 'vitest';
import { Match3 } from './match3';
import type { LevelDef, Step } from './types';

const level = (over: Partial<LevelDef> = {}): LevelDef => ({
  id: 0,
  name: 'test',
  rows: 8,
  cols: 8,
  colors: 5,
  moves: 99,
  times: { average: 60, top10: 40, record: 30 },
  goals: [{ type: 'score', target: 10_000_000 }],
  stars: [1, 2, 3],
  ...over,
});

const small = (over: Partial<LevelDef> = {}): LevelDef => level({ rows: 5, cols: 5, ...over });

type ClearStep = Extract<Step, { kind: 'clear' }>;
const firstClear = (steps: Step[]): ClearStep => steps.find((s): s is ClearStep => s.kind === 'clear')!;

function expectHealthy(m: Match3): void {
  const ids = new Set<number>();
  for (const row of m.grid)
    for (const t of row) {
      expect(t).not.toBeNull();
      expect(ids.has(t!.id)).toBe(false);
      ids.add(t!.id);
    }
  expect(m.hasMatches()).toBe(false);
}

describe('board generation', () => {
  it('starts full, with no matches and at least one move', () => {
    for (const colors of [4, 5, 6]) {
      for (let seed = 1; seed <= 150; seed++) {
        const m = new Match3(level({ colors }), seed);
        expectHealthy(m);
        expect(m.findHint()).not.toBeNull();
      }
    }
  });

  it('is deterministic for a seed, including after moves', () => {
    const a = new Match3(level(), 42);
    const b = new Match3(level(), 42);
    expect(a.toString()).toBe(b.toString());
    for (let i = 0; i < 40; i++) {
      const hint = a.findHint()!;
      expect(a.trySwap(...hint).valid).toBe(true);
      expect(b.trySwap(...hint).valid).toBe(true);
      expect(a.toString()).toBe(b.toString());
      expect(a.score).toBe(b.score);
    }
  });
});

describe('swaps and matches', () => {
  it('rejects a swap that makes no match and leaves the board alone', () => {
    const m = new Match3(small(), 1, ['0 0 1 0 2', '3 4 2 3 4', '1 2 3 4 1', '2 3 4 1 2', '4 1 2 3 3']);
    const before = m.toString();
    expect(m.trySwap({ r: 2, c: 0 }, { r: 2, c: 1 }).valid).toBe(false);
    expect(m.toString()).toBe(before);
    expect(m.trySwap({ r: 0, c: 0 }, { r: 2, c: 0 }).valid).toBe(false); // not neighbours
  });

  it('clears a line of three', () => {
    const m = new Match3(small(), 1, ['0 0 1 0 2', '3 4 2 3 4', '1 2 3 4 1', '2 3 4 1 2', '4 1 2 3 3']);
    const ids = [m.at({ r: 0, c: 0 })!.id, m.at({ r: 0, c: 1 })!.id, m.at({ r: 0, c: 3 })!.id];
    const res = m.trySwap({ r: 0, c: 3 }, { r: 0, c: 2 });
    expect(res.valid).toBe(true);
    expect(res.steps[0].kind).toBe('swap');
    const clear = firstClear(res.steps);
    expect(clear.removed.map((t) => t.id).sort()).toEqual(ids.sort());
    expect(clear.created).toHaveLength(0);
    expectHealthy(m);
  });

  it('makes a column striker from four in a line when the swipe was up or down, where the player moved', () => {
    const m = new Match3(small(), 1, ['0 0 1 0 3', '2 3 0 4 1', '1 2 3 1 4', '3 4 2 3 2', '4 1 4 2 3']);
    const clear = firstClear(m.trySwap({ r: 1, c: 2 }, { r: 0, c: 2 }).steps);
    expect(clear.removed).toHaveLength(4);
    expect(clear.removed.every((t) => t.pos.r === 0)).toBe(true); // the four are in a row
    expect(clear.created).toHaveLength(1);
    expect(clear.created[0].tile.special).toBe('lineV');
    expect(clear.created[0].pos).toEqual({ r: 0, c: 2 });
    expect(clear.removed.every((t) => t.mergeTo?.r === 0 && t.mergeTo?.c === 2)).toBe(true);
  });

  it('makes a row striker from four in a line when the swipe was sideways', () => {
    // The board above turned on its side.
    const m = new Match3(small(), 1, ['0 2 1 3 4', '0 3 2 4 1', '1 0 3 2 4', '0 4 1 3 2', '3 1 4 2 3']);
    const clear = firstClear(m.trySwap({ r: 2, c: 1 }, { r: 2, c: 0 }).steps);
    expect(clear.removed.every((t) => t.pos.c === 0)).toBe(true); // the four are in a column
    expect(clear.created[0].tile.special).toBe('lineH');
    expect(clear.created[0].pos).toEqual({ r: 2, c: 0 });
  });

  it('points a striker made by falling pieces along its line', () => {
    // The swap clears three 0s in the middle column, and the 2 above drops in to finish 2 2 2 2 on row 3.
    const m = new Match3(small(), 1, ['3 4 2 1 0', '1 3 0 4 2', '4 1 0 3 4', '2 2 1 2 3', '0 4 0 3 1']);
    const clears = m.trySwap({ r: 4, c: 2 }, { r: 3, c: 2 }).steps.filter((s): s is ClearStep => s.kind === 'clear');
    expect(clears[0].created).toHaveLength(0);
    expect(clears[1].removed.filter((t) => t.pos.r === 3)).toHaveLength(4);
    expect(clears[1].created.map((cs) => cs.tile.special)).toEqual(['lineH']);
  });

  it('makes a bomb from an L shape', () => {
    const m = new Match3(small(), 1, ['0 0 1 0 2', '3 4 0 2 1', '2 3 0 4 3', '4 1 3 1 4', '1 2 4 3 2']);
    const clear = firstClear(m.trySwap({ r: 0, c: 3 }, { r: 0, c: 2 }).steps);
    expect(clear.removed).toHaveLength(5);
    expect(clear.created[0].tile.special).toBe('bomb');
    expect(clear.created[0].pos).toEqual({ r: 0, c: 2 });
  });

  it('makes a golden ball from five in a row', () => {
    const m = new Match3(small(), 1, ['0 0 1 0 0', '2 3 0 4 1', '1 2 3 1 4', '3 4 2 3 2', '4 1 4 2 3']);
    const clear = firstClear(m.trySwap({ r: 1, c: 2 }, { r: 0, c: 2 }).steps);
    expect(clear.created[0].tile.special).toBe('golden');
    expect(clear.created[0].tile.color).toBe(-1);
  });
});

describe('specials', () => {
  it('golden ball clears every piece of the colour it is swapped with', () => {
    const m = new Match3(small(), 1, ['G 1 2 3 4', '2 3 4 1 2', '3 4 1 2 3', '4 1 2 3 4', '1 2 3 4 1']);
    const clear = firstClear(m.trySwap({ r: 0, c: 0 }, { r: 0, c: 1 }).steps);
    expect(clear.removed).toHaveLength(7); // six 1s plus the golden ball
    expect(clear.removed.filter((t) => t.special === 'golden')).toHaveLength(1);
    expect(clear.removed.filter((t) => t.color === 1)).toHaveLength(6);
  });

  it('a striker caught in a match clears its whole row', () => {
    const m = new Match3(small(), 1, ['1 2 3 4 1', '2 3 4 1 2', '0h 0 3 0 4', '4 1 2 3 4', '1 2 4 2 1']);
    const clear = firstClear(m.trySwap({ r: 2, c: 3 }, { r: 2, c: 2 }).steps);
    expect(clear.blasts.some((b) => b.kind === 'row')).toBe(true);
    expect(clear.removed).toHaveLength(5);
    expect(clear.removed.every((t) => t.pos.r === 2)).toBe(true);
  });

  it('swapping two strikers fires a cross', () => {
    const m = new Match3(small(), 1, ['1 2 3 4 1', '2 3 4 1 2', '3 4 0h 1v 3', '4 1 2 3 4', '1 2 3 4 1']);
    const res = m.trySwap({ r: 2, c: 2 }, { r: 2, c: 3 });
    expect(res.valid).toBe(true);
    const clear = firstClear(res.steps);
    expect(clear.blasts[0].kind).toBe('cross');
    expect(clear.removed).toHaveLength(9);
  });

  it('red card removes one tile', () => {
    const m = new Match3(small(), 1, ['1 2 3 4 1', '2 3 4 1 2', '3 4 0 1 3', '4 1 2 3 4', '1 2 3 4 1']);
    const id = m.at({ r: 2, c: 2 })!.id;
    const clear = firstClear(m.smash({ r: 2, c: 2 }).steps);
    expect(clear.removed.map((t) => t.id)).toEqual([id]);
  });
});

describe('free kick', () => {
  it('clears the whole row of the cell it is aimed at, without using a move', () => {
    const m = new Match3(small({ moves: 5 }), 1, ['1 2 3 4 1', '2 3 4 1 2', '3 4 0 1 3', '4 1 2 3 4', '1 2 3 4 1']);
    const ids = [0, 1, 2, 3, 4].map((c) => m.at({ r: 2, c })!.id);
    const res = m.freeKick({ r: 2, c: 3 });
    expect(res.valid).toBe(true);
    expect(firstClear(res.steps).removed.map((t) => t.id).sort()).toEqual([...ids].sort());
    expect(m.movesLeft).toBe(5);
    expect(m.history.at(-1)).toEqual({ type: 'kick', a: { r: 2, c: 3 } });
  });
});

describe('footballs and stuck boards', () => {
  it('brings the next football down another column, the second or third to refill after the goal', () => {
    let goals = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const m = new Match3(level({ colors: 4, goals: [{ type: 'balls', count: 4 }], ballsOnBoard: 1 }), seed);
      const balls = (): Map<number, number> => {
        const out = new Map<number, number>();
        m.grid.forEach((row) => row.forEach((t, c) => t?.kind === 'ball' && out.set(t.id, c)));
        return out;
      };
      let lastGoal = -1;
      let known = balls();
      for (let move = 0; move < 150 && !m.isComplete(); move++) {
        const steps = m.trySwap(...m.findHint()!).steps;
        for (const s of steps) if (s.kind === 'goal') lastGoal = s.removed.find((r) => r.kind === 'ball')!.pos.c;
        const now = balls();
        for (const [id, c] of now) {
          if (known.has(id)) continue;
          // A new football: never down the column the last one went in by.
          expect(c).not.toBe(lastGoal);
          goals++;
        }
        known = now;
      }
    }
    expect(goals).toBeGreaterThan(12);
  });

  it('changes some players when no arrangement of them has a move', () => {
    const items = [1, 2, 3, 4].flatMap((r) => [0, 1, 2, 3, 4].map((c) => ({ type: 'stone' as const, r, c, hp: 1 })));
    const board = { shape: ['#####', '#####', '#####', '#####', '#####'], items };
    const m = new Match3(small({ colors: 5, board }), 3, ['0 1 2 3 4', '. . . . .', '. . . . .', '. . . . .', '. . . . .']);
    expect(m.findHint()).toBeNull();
    const shuffle = m.shuffleIfStuck().find((s): s is Extract<Step, { kind: 'shuffle' }> => s.kind === 'shuffle');
    expect(shuffle?.recolor?.length).toBeGreaterThan(0);
    expect(m.findHint()).not.toBeNull();
    expect(m.hasMatches()).toBe(false);
    for (const { id, color } of shuffle!.recolor!) expect(m.grid[0].find((t) => t?.id === id)?.color).toBe(color);
  });

  it('scores a football that reaches the goal line', () => {
    const m = new Match3(small({ goals: [{ type: 'balls', count: 1 }] }), 3, [
      '1 2 3 4 1',
      '2 3 4 1 2',
      '3 4 1 2 3',
      '4 1 B 3 4',
      '0 0 2 0 1',
    ]);
    const res = m.trySwap({ r: 4, c: 3 }, { r: 4, c: 2 });
    expect(res.valid).toBe(true);
    expect(res.steps.some((s) => s.kind === 'goal')).toBe(true);
    expect(m.isComplete()).toBe(true);
  });

  it('shuffles a board with no possible move', () => {
    const dead = [
      '0 1 2 3 0 1 2 3',
      '2 3 0 1 2 3 0 1',
      '0 1 2 3 0 1 2 3',
      '2 3 0 1 2 3 0 1',
      '0 1 2 3 0 1 2 3',
      '2 3 0 1 2 3 0 1',
      '0 1 2 3 0 1 2 3',
      '2 3 0 1 2 3 0 1',
    ];
    const m = new Match3(level({ colors: 4 }), 7, dead);
    expect(m.findHint()).toBeNull();
    const steps = m.shuffleIfStuck();
    expect(steps.some((s) => s.kind === 'shuffle')).toBe(true);
    expect(m.findHint()).not.toBeNull();
    expectHealthy(m);
  });

  it('counts moves: a swap uses one, invalid swaps and boosters use none', () => {
    const m = new Match3(level({ moves: 3 }), 42);
    let bad: [{ r: number; c: number }, { r: number; c: number }] | null = null;
    for (let c = 0; c < 7 && !bad; c++) if (!m.canSwap({ r: 0, c }, { r: 0, c: c + 1 })) bad = [{ r: 0, c }, { r: 0, c: c + 1 }];
    expect(m.trySwap(...bad!).valid).toBe(false);
    expect(m.movesLeft).toBe(3);
    expect(m.trySwap(...m.findHint()!).valid).toBe(true);
    expect(m.movesLeft).toBe(2);
    expect(m.smash({ r: 4, c: 4 }).valid).toBe(true);
    expect(m.forceSwap({ r: 2, c: 2 }, { r: 2, c: 3 }).valid).toBe(true);
    expect(m.movesLeft).toBe(2);
    m.addMoves(5);
    expect(m.movesLeft).toBe(7);
    expect(m.history.at(-1)).toEqual({ type: 'extraMoves', count: 5 });
  });

  it('stops taking swaps when the moves run out', () => {
    const m = new Match3(level({ moves: 1 }), 42);
    expect(m.trySwap(...m.findHint()!).valid).toBe(true);
    expect(m.isOutOfMoves()).toBe(true);
    expect(m.trySwap(...m.findHint()!).valid).toBe(false);
    m.addMoves(5);
    expect(m.isOutOfMoves()).toBe(false);
    expect(m.trySwap(...m.findHint()!).valid).toBe(true);
  });

  it('pays for unused moves, but not for moves bought with boosters', () => {
    const m = new Match3(level({ moves: 10 }), 42);
    for (let i = 0; i < 3; i++) m.trySwap(...m.findHint()!);
    expect(m.unusedMoves()).toBe(7);
    m.addMoves(5);
    expect(m.movesLeft).toBe(12);
    expect(m.unusedMoves()).toBe(7);
    for (let i = 0; i < 6; i++) m.trySwap(...m.findHint()!);
    expect(m.movesLeft).toBe(6);
    expect(m.unusedMoves()).toBe(1);
  });

  it('stays healthy over many random games', { timeout: 30_000 }, () => {
    for (let seed = 1; seed <= 40; seed++) {
      const m = new Match3(level({ colors: 4 + (seed % 3), goals: [{ type: 'balls', count: 3 }] }), seed);
      let lastScore = 0;
      for (let move = 0; move < 60 && !m.isComplete(); move++) {
        const hint = m.findHint();
        expect(hint).not.toBeNull();
        expect(m.trySwap(...hint!).valid).toBe(true);
        expectHealthy(m);
        expect(m.score).toBeGreaterThanOrEqual(lastScore);
        lastScore = m.score;
      }
    }
  });
});
