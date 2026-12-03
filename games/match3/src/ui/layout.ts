import type Phaser from 'phaser';
import { BOARD_PAD, GAME_W, NET_H } from '../config';

/** The height every screen was designed for (9:16). */
export const DESIGN_H = 1920;
/** Tallest supported shape, about 9:21. Even taller screens get thin bands above and below. */
const MAX_H = 2560;

/**
 * The game is always 1080 units wide and as tall as the screen's shape allows, from 1920 (9:16) up to
 * 2560. Most phones are 19.5:9 or 20:9, so they get about 2340 to 2400.
 *
 * Positions in the scenes are written for the 1080x1920 design. Add `top`, `mid` or `bottom` to a design
 * y to anchor it to the top, the middle or the bottom of the real screen: top bars stay at the top and
 * bottom buttons at the bottom, both clear of the status bar, camera notch and home indicator, and the
 * extra height is shared out in between.
 */
export const layout = {
  W: GAME_W,
  H: DESIGN_H,
  /** Game units hidden behind the status bar or camera notch, and behind the home indicator. */
  safeTop: 0,
  safeBottom: 0,
  top: 0,
  mid: 0,
  bottom: 0,
};

/** Reads the screen's shape and safe-area insets into `layout`. */
export function measureLayout(): void {
  const host = document.getElementById('game');
  const cw = host?.clientWidth || window.innerWidth;
  const ch = host?.clientHeight || window.innerHeight;
  const H = Math.min(MAX_H, Math.max(DESIGN_H, Math.round((GAME_W * ch) / cw)));

  // Where the canvas lands on screen (scaled to fit, centred), to turn CSS-pixel insets into game units.
  const unit = Math.min(cw / GAME_W, ch / H);
  const band = (ch - H * unit) / 2;
  const insets = readSafeArea();
  const safeTop = Math.round(Math.max(0, insets.top - band) / unit);
  const safeBottom = Math.round(Math.max(0, insets.bottom - band) / unit);

  const extra = H - DESIGN_H;
  const spare = extra - safeTop - safeBottom;
  const bottom = extra - safeBottom;
  // A quarter of the spare room goes above the top bar and most of the rest between the top bar and the
  // middle, so the board sits lower (closer to the thumb) with more of the crowd showing above it.
  const top = spare >= 0 ? safeTop + spare * 0.25 : safeTop;
  const mid = spare >= 0 ? safeTop + spare * 0.7 : (top + bottom) / 2;
  Object.assign(layout, { H, safeTop, safeBottom, top: Math.round(top), mid: Math.round(mid), bottom });
}

/** Design y of a level's booster buttons, and how far they reach above (the count badge) and below (the label). */
const BOOSTER = { y: 1690, above: 92, below: 124 };
/** Design y where the goals, moves and score panels end. */
const HUD_END = 402;
/** Design y of a 9 x 9 board's middle. */
const BOARD_MID = 956;
/** Room kept clear round the board's frame. */
const BOARD_GAP = 14;
/** The biggest cell: small boards don't get giant pieces. */
const MAX_CELL = 150;

/** Where a level's board goes on this screen, and how far the top bar and boosters move to make room for it. */
export interface BoardPlace {
  /** Cell size in game units. Even, so pieces sit on whole units and stay sharp. */
  cell: number;
  /** Top-left corner of the board's first cell. */
  x: number;
  y: number;
  /** Offset of the top bar and panels, like `layout.top`. */
  topY: number;
  /** Centre of the booster buttons. */
  boosterY: number;
}

/**
 * Fits a board to the screen. The width decides the cell size (fewer columns, bigger pieces) unless a tall
 * board would not fit: then the top bar and boosters first move towards the edges of the screen, and only
 * after that do the cells shrink. `net` leaves room for the goal net under the board.
 */
export function placeBoard(rows: number, cols: number, net: boolean, L: typeof layout = layout): BoardPlace {
  const frame = BOARD_PAD + BOARD_GAP;
  const under = net ? NET_H + BOARD_PAD - 4 + BOARD_GAP : frame;
  const minTop = L.safeTop - 12;
  const maxBooster = L.H - L.safeBottom - 24 - BOOSTER.below;
  // Nine columns leave a view of the stadium at the sides; narrower boards use more of the width.
  const byWidth = (cols >= 9 ? 972 : 1016) / cols;
  const byHeight = (maxBooster - BOOSTER.above - under - (minTop + HUD_END + frame)) / rows;
  const cell = 2 * Math.floor(Math.min(byWidth, byHeight, MAX_CELL) / 2);
  const h = rows * cell;

  let topY = L.top;
  let boosterY = BOOSTER.y + L.bottom;
  const short = h - (boosterY - BOOSTER.above - under - (topY + HUD_END + frame));
  if (short > 0) {
    const up = Math.max(0, topY - minTop);
    const down = Math.max(0, maxBooster - boosterY);
    const share = Math.min(1, short / Math.max(1, up + down));
    topY = Math.round(topY - up * share);
    boosterY = Math.round(boosterY + down * share);
  }
  const highest = topY + HUD_END + frame;
  const lowest = boosterY - BOOSTER.above - under - h;
  const y = Math.round(Math.max(highest, Math.min(lowest, BOARD_MID + L.mid - h / 2)));
  return { cell, x: (GAME_W - cols * cell) / 2, y, topY, boosterY };
}

/**
 * Call first thing in each full-screen scene's create(). It picks up a new screen shape (a resized
 * window, a rotated tablet) and resizes the game to match before anything is drawn.
 */
export function syncLayout(scene: Phaser.Scene): typeof layout {
  measureLayout();
  if (scene.scale.width !== layout.W || scene.scale.height !== layout.H) scene.scale.setGameSize(layout.W, layout.H);
  return layout;
}

function readSafeArea(): { top: number; bottom: number } {
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
    'padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)';
  document.body.appendChild(probe);
  const style = getComputedStyle(probe);
  const insets = { top: parseFloat(style.paddingTop) || 0, bottom: parseFloat(style.paddingBottom) || 0 };
  probe.remove();
  return insets;
}
