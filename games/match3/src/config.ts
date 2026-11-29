/** The game is always 1080 units wide. Its height follows the screen's shape: see ui/layout.ts. */
export const GAME_W = 1080;

/** Board cell size in game units (a 9 x 9 board fills 972 of the 1080), and the tile texture size. */
export const CELL = 108;
/** Tile sprites were drawn for 118-unit cells; this scales them to the cell. */
export const TILE_SCALE = CELL / 118;
export const TILE_TEX = 128;

export const BOARD_PAD = 22;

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
