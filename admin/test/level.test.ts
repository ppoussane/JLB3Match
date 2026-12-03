import { describe, expect, it } from 'vitest';
import { SHAPES, checkLevel, countItems } from '@game/content/board';
import type { BoardDef, LevelDef } from '@game/core/types';
import { base64url, defaultGoal, fromBase64url, gameUrl, levelsPerStadium, newLevel, paint, playtestUrl, setCell, stableStringify, withBoard } from '../src/lib/level';

const full = (): BoardDef => ({ shape: [...SHAPES.full.shape], items: [] });
const level = (board: BoardDef): LevelDef => withBoard({ ...newLevel(), id: 7 }, board);

describe('painting the board', () => {
  it('turns cells off and on, dropping obstacles left outside', () => {
    let b = paint(full(), { kind: 'item', type: 'ice', hp: 2 }, { r: 4, c: 4 });
    expect(b.items).toEqual([{ type: 'ice', r: 4, c: 4, hp: 2 }]);
    b = paint(b, { kind: 'cells' }, { r: 4, c: 4 }, false);
    expect(b.shape[4]).toBe('####.####');
    expect(b.items).toEqual([]);
    b = paint(b, { kind: 'cells' }, { r: 4, c: 4 }, true);
    expect(b.shape[4]).toBe('#########');
  });

  it('returns the same board when nothing changes', () => {
    const b = paint(full(), { kind: 'item', type: 'stone', hp: 1 }, { r: 0, c: 0 });
    expect(paint(b, { kind: 'item', type: 'stone', hp: 1 }, { r: 0, c: 0 })).toBe(b);
    expect(paint(b, { kind: 'erase' }, { r: 5, c: 5 })).toBe(b);
    expect(setCell(b, { r: 0, c: 1 }, true)).toBe(b);
    expect(setCell(b, { r: 20, c: 1 }, false)).toBe(b);
  });

  it('follows the game rules for what can share a cell', () => {
    let b = paint(full(), { kind: 'item', type: 'ice', hp: 1 }, { r: 2, c: 2 });
    b = paint(b, { kind: 'item', type: 'frozen', hp: 2 }, { r: 2, c: 2 });
    expect(countItems(b)).toMatchObject({ ice: 1, frozen: 1 });
    // A stone needs the cell to itself.
    b = paint(b, { kind: 'item', type: 'stone', hp: 2 }, { r: 2, c: 2 });
    expect(b.items).toEqual([{ type: 'stone', r: 2, c: 2, hp: 2 }]);
    // Thicker ice replaces thinner ice.
    b = paint(b, { kind: 'item', type: 'ice', hp: 1 }, { r: 3, c: 3 });
    b = paint(b, { kind: 'item', type: 'ice', hp: 2 }, { r: 3, c: 3 });
    expect(b.items.filter((i) => i.type === 'ice')).toEqual([{ type: 'ice', r: 3, c: 3, hp: 2 }]);
  });

  it('parks a bus across three cells, only where it fits', () => {
    let b = paint(full(), { kind: 'item', type: 'bus', hp: 5 }, { r: 6, c: 3 });
    expect(b.items).toEqual([{ type: 'bus', r: 6, c: 3, hp: 5 }]);
    expect(paint(b, { kind: 'item', type: 'bus', hp: 5 }, { r: 6, c: 7 })).toBe(b);
    // Erasing any of its cells removes it.
    b = paint(b, { kind: 'erase' }, { r: 6, c: 5 });
    expect(b.items).toEqual([]);
  });
});

describe('new levels and goals', () => {
  it('starts every preset shape as a valid draft', () => {
    for (const key of Object.keys(SHAPES)) {
      const l = { ...newLevel(key), id: 1 } as LevelDef;
      expect(l.board!.shape).toEqual(SHAPES[key].shape);
      expect([l.rows, l.cols]).toEqual([SHAPES[key].shape.length, SHAPES[key].shape[0].length]);
      expect(checkLevel(l).errors).toEqual([]);
    }
  });

  it('suggests obstacle goals that ask for everything on the board', () => {
    let b = full();
    for (const c of [1, 3, 5]) b = paint(b, { kind: 'item', type: 'stone', hp: 1 }, { r: 4, c });
    expect(defaultGoal('stone', level(b))).toEqual({ type: 'stone', count: 3 });
    expect(defaultGoal('bus', level(b))).toEqual({ type: 'bus', count: 1 });
    expect(defaultGoal('collect', level(b))).toEqual({ type: 'collect', color: 0, count: 15 });
  });
});

describe('play test link and helpers', () => {
  it('encodes the level as base64url JSON', () => {
    const l = { ...level(full()), name: 'Ünïcode ⚽ derby' };
    const url = playtestUrl('http://localhost:5180/', l);
    expect(url.startsWith('http://localhost:5180/#playtest=')).toBe(true);
    const payload = url.split('#playtest=')[1];
    expect(payload).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(JSON.parse(fromBase64url(payload))).toEqual(l);
    expect(fromBase64url(base64url('a'.repeat(100_000)))).toHaveLength(100_000);
  });

  it("adds the season's pitch colour when there is one", () => {
    const l = level(full());
    expect(playtestUrl('/', l, '#4A9537')).toMatch(/^\/#playtest=[A-Za-z0-9_-]+&pitch=4A9537$/);
    expect(playtestUrl('/', l, 'green')).not.toContain('pitch=');
    expect(playtestUrl('/', l)).not.toContain('pitch=');
  });

  it('points at the game dev server in development and the same origin in production', () => {
    const loc = { protocol: 'http:', hostname: '192.168.1.5', origin: 'http://192.168.1.5:5181' };
    expect(gameUrl(true, loc)).toBe('http://192.168.1.5:5180/');
    expect(gameUrl(false, { protocol: 'https:', hostname: 'play.example.com', origin: 'https://play.example.com' })).toBe('https://play.example.com/');
  });

  it('shows which levels each listed stadium hosts', () => {
    expect(levelsPerStadium([9, 10, 11], 7)).toEqual([[1, 4, 7], [2, 5], [3, 6]]);
    expect(levelsPerStadium([9], 3)).toEqual([[1, 2, 3]]);
    expect(levelsPerStadium([], 3)).toEqual([]);
  });

  it('compares levels whatever the key order', () => {
    const a = level(full());
    const b = JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(a).reverse())));
    expect(stableStringify(b)).toBe(stableStringify(a));
    expect(stableStringify({ ...a, moves: 1 })).not.toBe(stableStringify(a));
  });
});

describe('drag strokes', () => {
  it('fills in the cells between sparse pointer positions', async () => {
    const { lineCells } = await import('../src/lib/level');
    expect(lineCells({ r: 0, c: 0 }, { r: 0, c: 4 })).toEqual([1, 2, 3, 4].map((c) => ({ r: 0, c })));
    expect(lineCells({ r: 2, c: 2 }, { r: 5, c: 5 })).toEqual([3, 4, 5].map((i) => ({ r: i, c: i })));
    expect(lineCells({ r: 1, c: 1 }, { r: 1, c: 1 })).toEqual([]);
    const steep = lineCells({ r: 0, c: 8 }, { r: 3, c: 8 });
    expect(steep.map((p) => p.r)).toEqual([1, 2, 3]);
  });
});
