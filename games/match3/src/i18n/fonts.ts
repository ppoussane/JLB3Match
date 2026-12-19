/**
 * Persian letters for the canvas text. The game's fonts (Lilita One, Fredoka) have no Persian, so the font
 * stacks in art/fonts.ts name a Persian family after each: these faces, which cover Persian letters only, so
 * Latin text keeps the game's own look. Lilita One is a single heavy weight, so its Persian partner is
 * Vazirmatn at its heaviest, declared as the normal weight.
 */
import black from '@fontsource/vazirmatn/files/vazirmatn-arabic-900-normal.woff2';
import medium from '@fontsource/vazirmatn/files/vazirmatn-arabic-500-normal.woff2';
import bold from '@fontsource/vazirmatn/files/vazirmatn-arabic-700-normal.woff2';
import { FONT_FA_BODY, FONT_FA_DISPLAY } from '../art/fonts';
import { isFa } from '.';

const PERSIAN_RANGE = 'U+0600-06FF, U+0750-077F, U+200C-200F, U+2066-2069, U+FB50-FDFF, U+FE70-FEFF';

/** Registers the Persian faces and, when the game is in Persian, waits until they are loaded. */
export async function loadPersianFonts(): Promise<void> {
  const faces = [
    new FontFace(FONT_FA_DISPLAY, `url(${black}) format('woff2')`, { weight: '400', unicodeRange: PERSIAN_RANGE }),
    new FontFace(FONT_FA_BODY, `url(${medium}) format('woff2')`, { weight: '400', unicodeRange: PERSIAN_RANGE }),
    new FontFace(FONT_FA_BODY, `url(${bold}) format('woff2')`, { weight: '600 900', unicodeRange: PERSIAN_RANGE }),
  ];
  for (const face of faces) document.fonts.add(face);
  if (isFa) await Promise.all(faces.map((f) => f.load()));
}
