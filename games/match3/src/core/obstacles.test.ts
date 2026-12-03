import { describe, expect, it } from 'vitest';
import { BOARD_SIZES, checkLevel, presetsFor, resizeBoard, shapeSize, SHAPES } from '../content/board';
import { DEFAULT_SEASONS } from '../content/defaults';
import { Match3 } from './match3';
import { replay, scoreRun } from './replay';
import type { BoardItem, Goal, LevelDef, Step } from './types';

type FallStep = Extract<Step, { kind: 'fall' }>;
const firstOf = <K extends Step['kind']>(steps: Step[], kind: K): Extract<Step, { kind: K }> =>
  steps.find((s): s is Extract<Step, { kind: K }> => s.kind === kind)!;

const FULL5 = ['#####', '#####', '#####', '#####', '#####'];

function small(items: BoardItem[], goals: Goal[] = [{ type: 'score', target: 10_000_000 }], shape = FULL5): LevelDef {
  return {
    id: 0,
    name: 'test',
    rows: 5,
    cols: 5,
    colors: 5,
    moves: 99,
    times: { average: 60, top10: 40, record: 30 },
    goals,
    stars: [1, 2, 3],
    board: { shape, items },
  };
}

/** No duplicate tiles, nothing outside the shape or under a stone or bus, and no match left on the board. */
function expectHealthy(m: Match3): void {
  const ids = new Set<number>();
  for (let r = 0; r < m.rows; r++)
    for (let c = 0; c < m.cols; c++) {
      const t = m.grid[r][c];
      if (!m.isCell({ r, c }) || m.blockAt({ r, c })) expect(t).toBeNull();
      if (!t) continue;
      expect(ids.has(t.id)).toBe(false);
      ids.add(t.id);
    }
  expect(m.hasMatches()).toBe(false);
}

const LINE_OF_THREE = ['0 0 1 0 2', '3 4 2 3 4', '1 2 3 4 1', '2 3 4 1 2', '4 1 2 3 3'];

describe('board shapes', () => {
  it('fills only the cells inside every preset shape, with no matches and a move to make', { timeout: 30_000 }, () => {
    for (const [name, { shape }] of Object.entries(SHAPES)) {
      const { rows, cols } = shapeSize(shape);
      for (const colors of [4, 5, 6]) {
        for (let seed = 1; seed <= 25; seed++) {
          const m = new Match3({ ...small([]), rows, cols, colors, board: { shape, items: [] } }, seed);
          expectHealthy(m);
          for (let r = 0; r < rows; r++)
            for (let c = 0; c < cols; c++) expect(!!m.at({ r, c }), `${name} ${r},${c}`).toBe(shape[r][c] === '#');
          expect(m.findHint(), name).not.toBeNull();
        }
      }
    }
  });

  it('has presets for every size the level editor offers, each the size it says', () => {
    for (const size of BOARD_SIZES) expect(presetsFor(size.rows, size.cols).length, size.name).toBeGreaterThan(5);
    for (const { name, shape } of Object.values(SHAPES)) {
      const { rows, cols } = shapeSize(shape);
      expect(BOARD_SIZES.some((b) => b.rows === rows && b.cols === cols), name).toBe(true);
      expect(shape.every((row) => row.length === cols), name).toBe(true);
    }
  });

  it('changes a board size, keeping what fits', () => {
    const items: BoardItem[] = [
      { type: 'stone', r: 1, c: 1, hp: 1 },
      { type: 'stone', r: 3, c: 8, hp: 1 },
      { type: 'bus', r: 8, c: 6, hp: 3 },
    ];
    const tall = resizeBoard({ shape: SHAPES.plus.shape, items }, 11, 8);
    expect(shapeSize(tall.shape)).toEqual({ rows: 11, cols: 8 });
    expect(tall.shape[0]).toBe(SHAPES.plus.shape[0].slice(0, 8));
    expect(tall.shape[10]).toBe('########');
    expect(tall.items).toEqual(items.filter((it) => it.c + (it.type === 'bus' ? 2 : 0) < 8 && tall.shape[it.r][it.c] === '#'));
    expect(resizeBoard(tall, 11, 8)).toEqual(tall);
  });

  it('refuses boards too big or small for a phone', () => {
    const at = (rows: number, cols: number): string[] => checkLevel({ ...small([]), rows, cols, board: { shape: Array.from({ length: rows }, () => '#'.repeat(cols)), items: [] } }).errors;
    expect(at(11, 8)).toEqual([]);
    expect(at(9, 9)).toEqual([]);
    expect(at(13, 8)[0]).toContain('tall');
    expect(at(9, 10)[0]).toContain('wide');
    expect(at(4, 9)[0]).toContain('tall');
  });

  it('drops pieces straight through a gap in the shape', () => {
    const shape = ['#####', '#####', '##.##', '#####', '#####'];
    const m = new Match3(small([], undefined, shape), 1, ['1 2 3 4 1', '2 3 4 1 2', '3 4 _ 2 3', '0 0 1 0 4', '4 1 2 3 3']);
    const above = m.at({ r: 1, c: 2 })!;
    const res = m.trySwap({ r: 3, c: 3 }, { r: 3, c: 2 });
    expect(firstOf(res.steps, 'clear').removed).toHaveLength(3);
    const fall = firstOf(res.steps, 'fall');
    const move = fall.moves.find((mv) => mv.id === above.id)!;
    expect(move.from).toEqual({ r: 1, c: 2 });
    expect(move.path).toEqual([{ r: 3, c: 2, t: 1 }]);
    expect(m.at({ r: 2, c: 2 })).toBeNull();
    expectHealthy(m);
  });

  it('brings new pieces in at the top cell of each column and footballs score at the bottom cell of theirs', () => {
    const shape = ['#####', '#####', '#####', '.###.', '.###.'];
    const m = new Match3(small([], [{ type: 'balls', count: 1 }], shape), 3, ['1 2 3 4 1', 'B 3 4 1 2', '0 1 0 2 3', '_ 0 4 1 _', '_ 2 1 3 _']);
    expect(m.exitRow(0)).toBe(2);
    const res = m.trySwap({ r: 3, c: 1 }, { r: 2, c: 1 });
    expect(res.valid).toBe(true);
    expect(res.steps.some((s) => s.kind === 'goal')).toBe(true);
    expect(m.isComplete()).toBe(true);
    const spawns = res.steps.filter((s): s is FallStep => s.kind === 'fall').flatMap((s) => s.spawns);
    for (const s of spawns) expect(s.path![0].r).toBe(m.topRow(s.to.c));
  });
});

describe('ice', () => {
  it('cracks a layer when the piece on top is cleared, and counts the sheet when all its layers are gone', () => {
    const items: BoardItem[] = [
      { type: 'ice', r: 0, c: 0, hp: 1 },
      { type: 'ice', r: 0, c: 1, hp: 2 },
    ];
    const m = new Match3(small(items, [{ type: 'ice', count: 2 }]), 1, LINE_OF_THREE);
    const clear = firstOf(m.trySwap({ r: 0, c: 3 }, { r: 0, c: 2 }).steps, 'clear');
    expect(clear.hits!.filter((h) => h.type === 'ice').map((h) => [h.pos.c, h.hp]).sort()).toEqual([
      [0, 0],
      [1, 1],
    ]);
    expect(m.iceAt({ r: 0, c: 0 })).toBe(0);
    expect(m.iceAt({ r: 0, c: 1 })).toBe(1);
    expect(m.goals[0].progress).toBe(1);
    expect(m.obstacleHp('ice')).toBe(1);
  });
});

describe('frozen players', () => {
  it("can't be swapped, and a match that includes one cracks its ice but leaves the player", () => {
    const m = new Match3(small([{ type: 'frozen', r: 0, c: 1, hp: 1 }], [{ type: 'frozen', count: 1 }]), 1, LINE_OF_THREE);
    const frozen = m.at({ r: 0, c: 1 })!;
    expect(frozen.frozen).toBe(1);
    expect(m.canSwap({ r: 0, c: 1 }, { r: 1, c: 1 })).toBe(false);
    expect(m.forceSwap({ r: 0, c: 1 }, { r: 1, c: 1 }).valid).toBe(false);
    const clear = firstOf(m.trySwap({ r: 0, c: 3 }, { r: 0, c: 2 }).steps, 'clear');
    expect(clear.removed.map((t) => t.pos.c).sort()).toEqual([0, 2]);
    expect(clear.hits).toContainEqual(expect.objectContaining({ type: 'frozen', id: frozen.id, hp: 0 }));
    expect(m.goals[0].progress).toBe(1);
    expect(frozen.frozen).toBe(0);
  });

  it("doesn't fall: the cell under it is filled by a piece sliding in diagonally", () => {
    const m = new Match3(small([{ type: 'frozen', r: 1, c: 2, hp: 1 }]), 1, ['1 2 3 4 1', '2 3 4 1 2', '0 0 1 0 4', '3 4 2 3 3', '4 1 3 2 1']);
    const frozen = m.at({ r: 1, c: 2 })!;
    const res = m.trySwap({ r: 2, c: 3 }, { r: 2, c: 2 });
    const fall = firstOf(res.steps, 'fall');
    expect(fall.moves.some((mv) => mv.id === frozen.id)).toBe(false);
    const slide = fall.moves.find((mv) => mv.to.r === 2 && mv.to.c === 2)!;
    expect(Math.abs(slide.from.c - 2)).toBe(1);
    expect(m.at({ r: 1, c: 2 })).toBe(frozen);
    expectHealthy(m);
  });
});

describe('stones', () => {
  it('break when a match is made next to them, and the cell refills', () => {
    const m = new Match3(small([{ type: 'stone', r: 1, c: 1, hp: 1 }], [{ type: 'stone', count: 1 }]), 1, LINE_OF_THREE);
    expect(m.at({ r: 1, c: 1 })).toBeNull();
    const clear = firstOf(m.trySwap({ r: 0, c: 3 }, { r: 0, c: 2 }).steps, 'clear');
    expect(clear.hits).toContainEqual(expect.objectContaining({ type: 'stone', hp: 0 }));
    expect(m.blockAt({ r: 1, c: 1 })).toBeNull();
    expect(m.at({ r: 1, c: 1 })).not.toBeNull();
    expect(m.goals[0].progress).toBe(1);
    expectHealthy(m);
  });

  it('take two hits when hard, and pieces slide in diagonally under them', () => {
    const m = new Match3(small([{ type: 'stone', r: 1, c: 2, hp: 2 }]), 1, ['1 2 3 4 1', '2 3 # 1 2', '0 0 1 0 4', '3 4 2 3 3', '4 1 3 2 1']);
    const res = m.trySwap({ r: 2, c: 3 }, { r: 2, c: 2 });
    expect(firstOf(res.steps, 'clear').hits).toContainEqual(expect.objectContaining({ type: 'stone', hp: 1 }));
    expect(m.blockAt({ r: 1, c: 2 })?.hp).toBe(1);
    const slide = firstOf(res.steps, 'fall').moves.find((mv) => mv.to.r === 2 && mv.to.c === 2)!;
    expect(Math.abs(slide.from.c - 2)).toBe(1);
    expect(slide.from.r).toBe(1);
    expect(m.at({ r: 2, c: 2 })).not.toBeNull();
  });

  it('take a hit from the red card', () => {
    const m = new Match3(small([{ type: 'stone', r: 2, c: 2, hp: 1 }], [{ type: 'stone', count: 1 }]), 4);
    expect(m.smash({ r: 2, c: 2 }).valid).toBe(true);
    expect(m.goals[0].progress).toBe(1);
    expect(m.history.at(-1)).toEqual({ type: 'smash', a: { r: 2, c: 2 } });
  });
});

describe('the bus', () => {
  const BUS_BOARD = ['1 2 3 4 1', '0 0 1 0 2', '3 # # # 4', '2 3 4 1 2', '4 1 2 3 3'];

  it('fills three cells and loses one defender per match next to it, however many of its cells the match touches', () => {
    const m = new Match3(small([{ type: 'bus', r: 2, c: 1, hp: 2 }], [{ type: 'bus', count: 1 }]), 1, BUS_BOARD);
    expect([1, 2, 3].map((c) => m.blockAt({ r: 2, c })?.type)).toEqual(['bus', 'bus', 'bus']);
    const clear = firstOf(m.trySwap({ r: 1, c: 3 }, { r: 1, c: 2 }).steps, 'clear');
    expect(clear.hits!.filter((h) => h.type === 'bus')).toEqual([expect.objectContaining({ hp: 1, pos: { r: 2, c: 1 } })]);
  });

  it('takes one hit per blast and drives off when its last defender is gone', () => {
    const m = new Match3(small([{ type: 'bus', r: 2, c: 1, hp: 1 }], [{ type: 'bus', count: 1 }]), 1, [
      '1 2 3 4 1',
      '0 3 4 1 2',
      '0h # # # 2',
      '1 2 3 4 1',
      '0 4 1 2 4',
    ]);
    // Matching the striker at (2,0) sets off a row blast through the bus.
    const res = m.trySwap({ r: 4, c: 0 }, { r: 3, c: 0 });
    expect(res.valid).toBe(true);
    const clear = firstOf(res.steps, 'clear');
    expect(clear.blasts.some((b) => b.kind === 'row')).toBe(true);
    expect(clear.hits!.filter((h) => h.type === 'bus')).toEqual([expect.objectContaining({ hp: 0 })]);
    expect(m.blocks).toHaveLength(0);
    expect(m.isComplete()).toBe(true);
    for (const c of [1, 2, 3]) expect(m.at({ r: 2, c })).not.toBeNull();
    expectHealthy(m);
  });
});

describe('replays', () => {
  const level = DEFAULT_SEASONS[0].levels.find((l) => l.board?.items.some((it) => it.type === 'bus'))!;

  it('a copy of a game plays on exactly like the original', () => {
    const a = new Match3(level, 77);
    for (let i = 0; i < 5; i++) a.trySwap(...a.findHint()!);
    const b = a.clone();
    for (let i = 0; i < 10 && !a.isComplete(); i++) {
      const hint = a.findHint()!;
      a.trySwap(...hint);
      b.trySwap(...hint);
      expect(b.toString()).toBe(a.toString());
      expect(b.score).toBe(a.score);
    }
    expect(b.blocks).not.toBe(a.blocks);
  });

  it('replays a run from its seed and history to the same score, boosters included', () => {
    const game = new Match3(level, 1234);
    for (let i = 0; i < 12 && !game.isComplete(); i++) {
      if (i === 3) game.smash(game.findHint()![0]);
      else if (i === 5) game.forceSwap(...game.findHint()!);
      else if (i === 7) game.addMoves(5);
      else game.trySwap(...game.findHint()!);
    }
    const { game: again, ok } = replay(level, 1234, game.history);
    expect(ok).toBe(true);
    expect(again.toString()).toBe(game.toString());
    expect(again.score).toBe(game.score);
    expect(again.movesLeft).toBe(game.movesLeft);
    expect(scoreRun(again, 40, level.times)).toEqual(scoreRun(game, 40, level.times));
  });

  it('rejects a history that does not belong to the board', () => {
    const game = new Match3(level, 99);
    for (let i = 0; i < 6; i++) game.trySwap(...game.findHint()!);
    expect(replay(level, 100, game.history).ok).toBe(false);
    expect(replay(level, 99, [...game.history, { type: 'swap', a: { r: 0, c: 0 }, b: { r: 4, c: 4 } }]).ok).toBe(false);
  });
});

describe('the default seasons', () => {
  const levels = DEFAULT_SEASONS.flatMap((s) => s.levels);

  it('has valid levels with unique ids', () => {
    expect(new Set(levels.map((l) => l.id)).size).toBe(levels.length);
    for (const l of levels) expect(checkLevel(l), l.name).toEqual({ errors: [], warnings: [] });
  });

  it('stays healthy over many games on every level', { timeout: 30_000 }, () => {
    for (const level of levels) {
      for (let seed = 1; seed <= 3; seed++) {
        const m = new Match3(level, seed);
        expectHealthy(m);
        for (let move = 0; move < 25 && m.movesLeft > 0 && !m.isComplete() && !m.isStuck(); move++) {
          const frozenAt = new Map<number, string>();
          m.grid.forEach((row, r) => row.forEach((t, c) => t?.frozen && frozenAt.set(t.id, `${r},${c}`)));
          expect(m.trySwap(...m.findHint()!).valid).toBe(true);
          expectHealthy(m);
          // Frozen pieces never move while they are frozen.
          m.grid.forEach((row, r) =>
            row.forEach((t, c) => {
              if (t?.frozen) expect(frozenAt.get(t.id), level.name).toBe(`${r},${c}`);
            }),
          );
        }
      }
    }
  });
});
