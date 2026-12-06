/** The server's Persian messages (src/i18n.ts). */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PERSIAN_MESSAGES, toPersian } from '../src/i18n';

const SRC = path.join(__dirname, '../src');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') && !p.endsWith('i18n.ts') ? [p] : [];
  });
const code = files(SRC)
  .map((f) => readFileSync(f, 'utf8'))
  .join('\n');

describe("the server's Persian", () => {
  it('translates messages the server still sends (so a reworded English message is noticed)', () => {
    const gone = Object.keys(PERSIAN_MESSAGES).filter((en) => !code.includes(en));
    expect(gone).toEqual([]);
  });

  it('is written with Persian letters and digits', () => {
    for (const fa of Object.values(PERSIAN_MESSAGES)) {
      expect(fa).not.toMatch(/[يكة0-9]/);
    }
  });

  it('fills numbers and names into the messages that have them, in Persian digits', () => {
    expect(toPersian('Too many requests. Try again in 42 s.')).toBe('درخواست‌ها زیاد شد. تا ۴۲ ثانیه‌ی دیگر دوباره امتحان کن.');
    expect(toPersian('The price must be one of: 100, 200, 300 coins.')).toBe('قیمت باید یکی از این‌ها باشد: ۱۰۰، ۲۰۰، ۳۰۰ سکه.');
    expect(toPersian('The price of “Big hill” is now 1,200 coins.')).toBe('قیمت «Big hill» حالا ۱٬۲۰۰ سکه است.');
    expect(toPersian('You need 2,000 coins; your account has 150.')).toBe('۲٬۰۰۰ سکه لازم داری؛ در حسابت ۱۵۰ سکه هست.');
    expect(toPersian('Bazaar is busy. Try again in a moment; your purchase is safe.')).toBe('فروشگاه فعلاً جواب نمی‌دهد. کمی بعد دوباره امتحان کن؛ خریدت محفوظ است.');
    expect(toPersian('Some admin-only message.')).toBe('Some admin-only message.');
  });
});
