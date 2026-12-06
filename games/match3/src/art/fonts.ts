/** Font stacks for text and canvas-drawn art. Kept apart from config.ts so non-Phaser code (the admin panel) can use them. */

/** Persian partners of the game's fonts (Persian letters only: see i18n/fonts.ts). */
export const FONT_FA_DISPLAY = 'Matchday Persian Display';
export const FONT_FA_BODY = 'Matchday Persian';

export const FONT_DISPLAY = `"Lilita One", "${FONT_FA_DISPLAY}", "Arial Black", sans-serif`;
export const FONT_BODY = `"Fredoka", "${FONT_FA_BODY}", "Trebuchet MS", sans-serif`;
