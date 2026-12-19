import { describe, expect, it } from 'vitest';
import { BONUS_LEVELS } from '@game/content/bonus-levels';
import { DEFAULT_CONTENT, DEFAULT_SEASONS } from '@game/content/defaults';
import { SEASON_1_LEVELS, SEASON_2_LEVELS, SEASON_3_LEVELS, SEASON_4_LEVELS } from '@game/content/default-levels';
import type { SeasonDef } from '@game/content/types';
import { BUILTIN_UPDATES, applyBuiltinUpdates, seedIfEmpty, seedRows } from '../src/seed';
import { FakeDb } from './fakedb';

/** The built-in seasons as they were before the bonus levels: what an older database has. */
const BEFORE_BONUS: SeasonDef[] = [SEASON_1_LEVELS, SEASON_2_LEVELS, SEASON_3_LEVELS, SEASON_4_LEVELS].map((levels, i) => {
  const s = DEFAULT_SEASONS[i];
  const stadiums = s.id === 3 ? [3, 6, 1, 8, 4, 7, 2, 5, 12, 9] : s.id === 4 ? [10, 2, 5, 11, 7, 4, 12, 1, 8, 9] : s.stadiums;
  return { ...s, levels, stadiums };
});
const CUP_RUN = BEFORE_BONUS[2];
const TITLE_RACE = BEFORE_BONUS[3];
const BONUS = 'bonus-levels-1';

/** A database seeded before the Cup Run existed: seasons 1 and 2, stadiums 1 to 12. */
function olderDb(opts: { applied?: string[]; seasonIds?: number[]; levelIds?: number[]; stadiumIds?: number[] } = {}): FakeDb {
  return new FakeDb()
    .on(/^SELECT name FROM builtin_updates/, (opts.applied ?? []).map((name) => ({ name })))
    .on(/^SELECT id FROM stadiums/, (opts.stadiumIds ?? Array.from({ length: 12 }, (_, i) => i + 1)).map((id) => ({ id })))
    .on(/^SELECT MAX\(sort_order\) AS n FROM seasons/, [{ n: 1 }])
    .on(/^SELECT id FROM seasons WHERE id = \?/, ([id]) => ((opts.seasonIds ?? [1, 2]).includes(id as number) ? [{ id }] : []))
    .on(/^SELECT id FROM levels WHERE id IN/, ([ids]) => (ids as number[]).filter((id) => (opts.levelIds ?? []).includes(id)).map((id) => ({ id })))
    .on(/^INSERT INTO seasons \(name,/, { insertId: 41, affectedRows: 1 })
    .on(/^INSERT INTO (seasons|levels|builtin_updates)/, { insertId: 0, affectedRows: 1 });
}

describe('built-in updates', () => {
  it('adds later seasons to an older database once, with their own ids, last and published', async () => {
    const db = olderDb({ applied: [BONUS] });
    expect(await applyBuiltinUpdates(db, DEFAULT_CONTENT, new Date(0))).toEqual(['season-3-cup-run', 'season-4-title-race']);
    const seasons = db.sqlMatching(/^INSERT INTO seasons/);
    for (const s of seasons) expect(s.sql).toMatch(/^INSERT INTO seasons \(id, name, venue, stadium_ids, pitch,/);
    expect(seasons.map((s) => s.params)).toEqual([
      [3, 'Cup Run', 'list', JSON.stringify(CUP_RUN.stadiums), CUP_RUN.pitch, null, null, 2],
      [4, 'Title Race', 'list', JSON.stringify(TITLE_RACE.stadiums), TITLE_RACE.pitch, null, null, 2],
    ]);
    const levels = db.sqlMatching(/^INSERT INTO levels/);
    expect(levels.map((l) => l.params[0])).toEqual([...CUP_RUN.levels, ...TITLE_RACE.levels].map((l) => l.id));
    expect(levels.map((l) => l.params.slice(1, 4))).toEqual([CUP_RUN, TITLE_RACE].flatMap((s) => s.levels.map((_, i) => [s.id, i, 'published'])));
    expect(db.sqlMatching(/^INSERT INTO builtin_updates/).map((u) => u.params[0])).toEqual(['season-3-cup-run', 'season-4-title-race']);
  });

  it('adds only what is new to a database that already has the Cup Run', async () => {
    const db = olderDb({ applied: ['season-3-cup-run', BONUS], seasonIds: [1, 2, 3] });
    expect(await applyBuiltinUpdates(db)).toEqual(['season-4-title-race']);
    expect(db.sqlMatching(/^INSERT INTO seasons/).map((s) => s.params[1])).toEqual(['Title Race']);
    // Its tall boards are stored with their size.
    const def = JSON.parse(db.sqlMatching(/^INSERT INTO levels/)[0].params[5] as string) as { rows: number; cols: number };
    expect([def.rows, def.cols]).toEqual([11, 8]);
  });

  it('does nothing once they have been added (even if the admin deleted a season since)', async () => {
    const db = olderDb({ applied: BUILTIN_UPDATES.map((u) => u.name) });
    expect(await applyBuiltinUpdates(db)).toEqual([]);
    expect(db.sqlMatching(/^INSERT/)).toEqual([]);
  });

  it('lets MySQL pick new ids when the built-in ones are taken, and drops missing stadiums', async () => {
    const db = olderDb({ applied: ['season-4-title-race', BONUS], seasonIds: [1, 2, 3], levelIds: [23, 24], stadiumIds: [1, 2, 3, 9] });
    await applyBuiltinUpdates(db);
    const [season] = db.sqlMatching(/^INSERT INTO seasons/);
    expect(season.sql).toMatch(/^INSERT INTO seasons \(name,/);
    expect(season.params[2]).toBe(JSON.stringify(CUP_RUN.stadiums.filter((id) => [1, 2, 3, 9].includes(id))));
    const levels = db.sqlMatching(/^INSERT INTO levels/);
    expect(levels.slice(0, 2).every((l) => /^INSERT INTO levels \(season_id,/.test(l.sql) && l.params[0] === 41)).toBe(true);
    expect(levels.slice(2).every((l) => /^INSERT INTO levels \(id,/.test(l.sql) && l.params[1] === 41)).toBe(true);
  });

  it('plays a season at home when none of its stadiums are left', async () => {
    const db = olderDb({ stadiumIds: [20], applied: [BONUS] });
    await applyBuiltinUpdates(db);
    expect(db.sqlMatching(/^INSERT INTO seasons/)[0].params.slice(1, 3)).toEqual(['Cup Run', 'home']);
  });

  it('marks every update as done when it fills an empty database', async () => {
    const db = new FakeDb().on(/^SELECT COUNT\(\*\) AS n FROM teams/, [{ n: 0 }]).on(/^INSERT INTO/, { insertId: 0, affectedRows: 1 });
    expect(await seedIfEmpty(db)).toBe(true);
    const marked = db.sqlMatching(/^INSERT INTO builtin_updates/)[0].params[0] as [string, Date][];
    expect(marked.map(([name]) => name)).toEqual(BUILTIN_UPDATES.map((u) => u.name));
    expect(db.sqlMatching(/^INSERT INTO seasons/)[0].params[0]).toEqual(seedRows(DEFAULT_CONTENT).seasons);
  });

  it('puts the bonus levels into an older database once, where the built-in content has them', async () => {
    const db = bonusDb(BEFORE_BONUS);
    expect(await applyBuiltinUpdates(db.db)).toEqual([BONUS]);
    for (const s of DEFAULT_CONTENT.seasons) {
      expect(db.order(s.id)).toEqual(s.levels.map((l) => l.id));
      expect(db.stadiums(s.id)).toEqual(s.stadiums);
    }
    const inserted = db.db.sqlMatching(/^INSERT INTO levels/);
    expect(inserted).toHaveLength(BONUS_LEVELS.length);
    expect(inserted.every((l) => l.params[3] === 'published')).toBe(true);
    // Every football level's goal line and every stadium of the Cup Run stay where they were.
    const cup = DEFAULT_CONTENT.seasons.find((s) => s.id === 3)!;
    for (const [i, level] of CUP_RUN.levels.entries()) expect(cup.stadiums[cup.levels.findIndex((l) => l.id === level.id)]).toBe(CUP_RUN.stadiums[i]);
  });

  it('puts a bonus level last when the level it follows is gone, and skips seasons the database lost', async () => {
    const seasons = BEFORE_BONUS.filter((s) => s.id !== 2).map((s) => (s.id === 1 ? { ...s, levels: s.levels.filter((l) => l.id !== 3) } : s));
    const db = bonusDb(seasons);
    await applyBuiltinUpdates(db.db);
    const first = BONUS_LEVELS.find((b) => b.after === 3)!;
    const order = db.order(1);
    expect(order).not.toContain(3);
    expect(order.at(-1)).toBe(first.level.id);
    expect(db.order(2)).toEqual([]);
  });

  it('gives every built-in season its own pitch green', () => {
    const pitches = DEFAULT_CONTENT.seasons.map((s) => s.pitch);
    expect(new Set(pitches).size).toBe(pitches.length);
    for (const p of pitches) expect(p).toMatch(/^#[0-9a-f]{6}$/);
  });
});

/** A database with these seasons and levels in memory, enough for the bonus levels update. */
function bonusDb(seasons: SeasonDef[]) {
  const levels = new Map<number, { season: number; order: number }>();
  const meta = new Map(seasons.map((s) => [s.id, { venue: s.venue, stadiums: [...s.stadiums] }]));
  for (const s of seasons) s.levels.forEach((l, i) => levels.set(l.id, { season: s.id, order: i * 10 }));
  let nextId = 900;
  const ok = { insertId: 0, affectedRows: 1 };
  const db = new FakeDb()
    .on(/^SELECT name FROM builtin_updates/, BUILTIN_UPDATES.filter((u) => u.name !== BONUS).map((u) => ({ name: u.name })))
    .on(/^SELECT venue, stadium_ids FROM seasons WHERE id = \?/, ([id]) => {
      const m = meta.get(id as number);
      return m ? [{ venue: m.venue, stadium_ids: JSON.stringify(m.stadiums) }] : [];
    })
    .on(/^SELECT id, sort_order FROM levels WHERE season_id = \?/, ([sid]) =>
      [...levels].filter(([, l]) => l.season === sid).sort((a, b) => a[1].order - b[1].order).map(([id, l]) => ({ id, sort_order: l.order })),
    )
    .on(/^UPDATE levels SET sort_order = \? WHERE id = \?/, ([order, id]) => {
      levels.get(id as number)!.order = order as number;
      return ok;
    })
    .on(/^SELECT id FROM levels WHERE id = \?/, ([id]) => (levels.has(id as number) ? [{ id }] : []))
    .on(/^INSERT INTO levels \(id, season_id/, ([id, season, order]) => {
      levels.set(id as number, { season: season as number, order: order as number });
      return ok;
    })
    .on(/^INSERT INTO levels \(season_id/, ([season, order]) => {
      levels.set(nextId, { season: season as number, order: order as number });
      return { insertId: nextId++, affectedRows: 1 };
    })
    .on(/^UPDATE seasons SET stadium_ids = \? WHERE id = \?/, ([list, id]) => {
      meta.get(id as number)!.stadiums = JSON.parse(list as string) as number[];
      return ok;
    })
    .on(/^INSERT INTO builtin_updates/, ok);
  return {
    db,
    order: (sid: number): number[] =>
      [...levels]
        .filter(([, l]) => l.season === sid)
        .sort((a, b) => a[1].order - b[1].order)
        .map(([id]) => id),
    stadiums: (sid: number): number[] => meta.get(sid)?.stadiums ?? [],
  };
}
