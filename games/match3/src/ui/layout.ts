import type Phaser from 'phaser';
import { GAME_W } from '../config';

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
