import { describe, expect, it } from 'vitest';
import { addGuest, cleanProgress, freshProgress, isFresh, MAX_BANK, rebase, sameProgress } from '../src/net/progress';
import type { RaceProgress } from '../src/net/types';

const progress = (patch: Partial<RaceProgress>): RaceProgress => ({ ...freshProgress(), ...patch });

describe('cleanProgress', () => {
  it('turns anything into a fresh save', () => {
    for (const raw of [null, undefined, 42, 'x', [], {}]) expect(cleanProgress(raw)).toEqual(freshProgress());
    expect(isFresh(cleanProgress(null))).toBe(true);
  });

  it('keeps known cars, levels, upgrades and bests, and drops the rest', () => {
    const p = cleanProgress({
      bank: 1234.9,
      selected: 'sedan',
      owned: ['sedan', 'hovercraft', 7, 'sedan'],
      upgrades: { sedan: { engine: 3, tires: 99, wings: 4, fuel: -2 }, suv: { engine: 2 }, __proto__: { engine: 1 } },
      level: 'tokyo',
      levels: ['tokyo', 'moon'],
      levelBest: { alps: 1950.7, tokyo: -5, moon: 300, rio: 'far' },
    });
    expect(p).toEqual({
      bank: 1234,
      selected: 'sedan',
      owned: ['crossover', 'sedan'],
      upgrades: { sedan: { engine: 3, tires: 8 } },
      level: 'tokyo',
      levels: ['alps', 'tokyo'],
      levelBest: { alps: 1950 },
    });
  });

  it('falls back to the starter car and first level when the selection is not unlocked', () => {
    const p = cleanProgress({ selected: 'bigsuv', level: 'sky', bank: 1e12 });
    expect(p.selected).toBe('crossover');
    expect(p.level).toBe('alps');
    expect(p.bank).toBe(MAX_BANK);
  });

  it('reads a save from the first prototype', () => {
    const old = { best: 1237, bank: 971, muted: false, selected: 'sedan', owned: ['crossover', 'sedan'], upgrades: {}, level: 'alps', levels: ['alps'], levelBest: { alps: 1950 } };
    expect(cleanProgress(old)).toEqual(progress({ bank: 971, selected: 'sedan', owned: ['crossover', 'sedan'], levelBest: { alps: 1950 } }));
  });
});

describe('merging', () => {
  it('adds a guest save to an account: wallets add up and every purchase stays', () => {
    const account = progress({ bank: 500, owned: ['crossover', 'suv'], upgrades: { crossover: { engine: 2, body: 1 } }, levels: ['alps', 'rio'], levelBest: { alps: 800, rio: 300 } });
    const guest = progress({ bank: 300, selected: 'sedan', owned: ['crossover', 'sedan'], upgrades: { crossover: { engine: 4 } }, level: 'tokyo', levels: ['alps', 'tokyo'], levelBest: { alps: 1200 } });
    const merged = addGuest(account, guest);
    expect(merged.bank).toBe(800);
    expect(merged.owned.sort()).toEqual(['crossover', 'sedan', 'suv']);
    expect(merged.levels.sort()).toEqual(['alps', 'rio', 'tokyo']);
    expect(merged.upgrades).toEqual({ crossover: { engine: 4, body: 1 } });
    expect(merged.levelBest).toEqual({ alps: 1200, rio: 300 });
    // The guest was just playing, so their car and level stay selected.
    expect(merged.selected).toBe('sedan');
    expect(merged.level).toBe('tokyo');
  });

  it('rebases on another device: keeps both purchases and adds this device coin change', () => {
    const base = progress({ bank: 1000 });
    // This device earned 400 and bought nothing.
    const local = progress({ bank: 1400, levelBest: { alps: 900 } });
    // The other device spent 800 on the sedan.
    const server = progress({ bank: 200, owned: ['crossover', 'sedan'], selected: 'sedan', levelBest: { alps: 700 } });
    const merged = rebase(server, local, base);
    expect(merged.bank).toBe(600);
    expect(merged.owned.sort()).toEqual(['crossover', 'sedan']);
    expect(merged.levelBest).toEqual({ alps: 900 });
  });

  it('never goes below zero coins', () => {
    const base = progress({ bank: 1000 });
    const local = progress({ bank: 0, levels: ['alps', 'tokyo'] });
    const server = progress({ bank: 100 });
    expect(rebase(server, local, base).bank).toBe(0);
  });

  it('compares saves without caring about list order', () => {
    expect(sameProgress(progress({ owned: ['sedan', 'crossover'] }), progress({ owned: ['crossover', 'sedan'] }))).toBe(true);
    expect(sameProgress(progress({ bank: 1 }), progress({ bank: 2 }))).toBe(false);
  });
});
