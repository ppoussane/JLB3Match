import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '@game/content/defaults';
import { BUILTIN_UPDATES, applyBuiltinUpdates, seedIfEmpty, seedRows } from '../src/seed';
import { FakeDb } from './fakedb';

const CUP_RUN = DEFAULT_CONTENT.seasons.find((s) => s.id === 3)!;
const TITLE_RACE = DEFAULT_CONTENT.seasons.find((s) => s.id === 4)!;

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
    const db = olderDb();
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
    const db = olderDb({ applied: ['season-3-cup-run'], seasonIds: [1, 2, 3] });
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
    const db = olderDb({ applied: ['season-4-title-race'], seasonIds: [1, 2, 3], levelIds: [23, 24], stadiumIds: [1, 2, 3, 9] });
    await applyBuiltinUpdates(db);
    const [season] = db.sqlMatching(/^INSERT INTO seasons/);
    expect(season.sql).toMatch(/^INSERT INTO seasons \(name,/);
    expect(season.params[2]).toBe(JSON.stringify([3, 1, 2, 9]));
    const levels = db.sqlMatching(/^INSERT INTO levels/);
    expect(levels.slice(0, 2).every((l) => /^INSERT INTO levels \(season_id,/.test(l.sql) && l.params[0] === 41)).toBe(true);
    expect(levels.slice(2).every((l) => /^INSERT INTO levels \(id,/.test(l.sql) && l.params[1] === 41)).toBe(true);
  });

  it('plays a season at home when none of its stadiums are left', async () => {
    const db = olderDb({ stadiumIds: [20] });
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

  it('gives every built-in season its own pitch green', () => {
    const pitches = DEFAULT_CONTENT.seasons.map((s) => s.pitch);
    expect(new Set(pitches).size).toBe(pitches.length);
    for (const p of pitches) expect(p).toMatch(/^#[0-9a-f]{6}$/);
  });
});
