/** The game is always 1080 units wide. Its height follows the screen's shape: see ui/layout.ts. */
export const GAME_W = 1080;

/** The cell of a 9 x 9 board, in game units: the size effects were designed for. ui/layout.ts sizes each level's cells. */
export const BASE_CELL = 108;
/** Tile art is drawn on a TILE_TEX square for a cell of ART_CELL units, then scaled to the level's cell. */
export const ART_CELL = 118;
export const TILE_TEX = 128;

/** How far the board's frame reaches out from the cells. */
export const BOARD_PAD = 22;
/** Height of the goal net under a board with footballs to bring down. */
export const NET_H = 120;

export { FONT_BODY, FONT_DISPLAY } from './art/fonts';
import { FONT_DISPLAY } from './art/fonts';

export const UI = {
  navy: 0x0b1630,
  navyLight: 0x16264d,
  panel: 0x0d1b3d,
  gold: 0xffcf3a,
  goldDark: 0xb7790a,
  white: 0xffffff,
  green: 0x3ddc6a,
  red: 0xff4d5a,
};

/** Common text styles. */
export function textStyle(
  size: number,
  color = '#ffffff',
  opts: { stroke?: string; strokeThickness?: number; font?: string; shadow?: boolean; align?: string } = {},
): Phaser.Types.GameObjects.Text.TextStyle {
  return {
    fontFamily: opts.font ?? FONT_DISPLAY,
    fontSize: `${size}px`,
    color,
    align: opts.align ?? 'center',
    stroke: opts.stroke ?? '#0a1530',
    strokeThickness: opts.strokeThickness ?? Math.max(0, Math.round(size / 9)),
    shadow: opts.shadow === false ? undefined : { offsetX: 0, offsetY: Math.round(size / 14), color: 'rgba(0,0,0,0.45)', blur: 0, fill: true, stroke: true },
  };
}
