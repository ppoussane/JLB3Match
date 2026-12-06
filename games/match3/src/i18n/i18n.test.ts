import { describe, expect, it } from 'vitest';
import { FA } from './fa';

/** The game's code (without tests and this folder), by file. */
const SOURCES = import.meta.glob<string>(['../**/*.ts', '!../**/*.test.ts', '!./**'], { query: '?raw', import: 'default', eager: true });

/** The English texts given to t('…') as plain strings in the code, also as t(n === 1 ? '…' : '…'). */
function textsInCode(): { text: string; file: string }[] {
  const out: { text: string; file: string }[] = [];
  const str = /(['"`])((?:\\.|(?!\1)[^\\])*)\1/.source;
  const call = new RegExp(/\bt\(\s*/.source + str, 'g');
  const choice = new RegExp(/\bt\([^'"`()]*\?\s*/.source + str + /\s*:\s*/.source + str.replace(/\\1/g, '\\3'), 'g');
  const add = (file: string, quote: string, text: string): void => {
    if (quote === '`' && text.includes('${')) throw new Error(`${file}: t() needs a fixed text, with {name} places instead of \${…}: ${text}`);
    out.push({ text: text.replace(/\\n/g, '\n').replace(/\\(.)/g, '$1'), file: file.slice(3) });
  };
  for (const [file, code] of Object.entries(SOURCES)) {
    for (const m of code.matchAll(call)) add(file, m[1], m[2]);
    for (const m of code.matchAll(choice)) {
      add(file, m[1], m[2]);
      add(file, m[3], m[4]);
    }
  }
  return out;
}

const places = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('Persian', () => {
  it('has every text the code shows', () => {
    expect(textsInCode().map(({ text }) => text)).toContain('Starts in {n} days');
    const missing = textsInCode().filter(({ text }) => !(text in FA));
    expect(missing.map(({ text, file }) => `${file}: ${text}`)).toEqual([]);
  });

  it('fills in the same places as the English', () => {
    const wrong = Object.entries(FA).filter(([en, fa]) => places(en).join() !== places(fa).join());
    expect(wrong).toEqual([]);
  });

  it('is written with Persian letters (ی and ک, not the Arabic ones) and has no English left over', () => {
    const arabic = Object.entries(FA).filter(([, fa]) => /[يكة]/.test(fa));
    expect(arabic).toEqual([]);
    const untranslated = Object.entries(FA).filter(([en, fa]) => fa.trim() === '' || (fa === en && /[a-z]{3}/i.test(en)));
    expect(untranslated).toEqual([]);
  });
});
