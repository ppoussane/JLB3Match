import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../content/defaults';
import { RANDOM_INTROS, RANDOM_NAMES } from '../content/generate';
import { hasRtl } from '.';
import { FA } from './fa';

// The built-in seasons and levels keep their English in content/ (the server seeds its database from it), and the
// scenes show their names and intros through t(season.name), t(level.name) and t(level.intro). i18n.test.ts only
// sees texts written into t('…'), so this checks the built-in ones (and the names and intros random levels get): a
// new built-in level can't come in without them.

type Text = [where: string, text: string];

const TEXTS: Text[] = [
  ...DEFAULT_CONTENT.seasons.flatMap((s): Text[] => [
    [`season ${s.id}`, s.name],
    ...s.levels.flatMap((l): Text[] => [[`level ${l.id} name`, l.name], ...(l.intro ? [[`level ${l.id} intro`, l.intro] as Text] : [])]),
  ]),
  // The names and intros the admin's random levels get.
  ...Object.entries(RANDOM_NAMES).flatMap(([kind, names]) => names.map((n): Text => [`random ${kind} name`, n])),
  ...Object.entries(RANDOM_INTROS).flatMap(([kind, intros]) => intros.map((n): Text => [`random ${kind} intro`, n])),
];

describe('Persian for the built-in content', () => {
  it('has every season name, level name and level intro', () => {
    expect(TEXTS.length).toBeGreaterThan(0);
    expect(TEXTS.filter(([, text]) => !(text in FA)).map(([where, text]) => `${where}: ${text}`)).toEqual([]);
  });

  it('writes them in Persian letters, with no Western digits', () => {
    const wrong = TEXTS.filter(([, text]) => text in FA && (!hasRtl(FA[text]) || /[0-9]/.test(FA[text])));
    expect(wrong.map(([where, text]) => `${where}: ${text} → ${FA[text]}`)).toEqual([]);
  });
});
