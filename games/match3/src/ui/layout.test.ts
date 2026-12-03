import { describe, expect, it } from 'vitest';
import { type layout, placeBoard } from './layout';

type Layout = typeof layout;
/** The layout measureLayout() works out for a screen `H` game units tall, with nothing cut off by a notch. */
const screen = (H: number): Layout => {
  const extra = H - 1920;
  return { W: 1080, H, safeTop: 0, safeBottom: 0, top: Math.round(extra * 0.25), mid: Math.round(extra * 0.7), bottom: extra };
};

const HUD_END = 402;
const FRAME = 22;

describe('placing the board', () => {
  it('keeps 9 x 9 boards where they have always been', () => {
    for (const H of [1920, 2228, 2400])
      for (const net of [false, true]) {
        const L = screen(H);
        expect(placeBoard(9, 9, net, L)).toEqual({ cell: 108, x: 54, y: 470 + L.mid, topY: L.top, boosterY: 1690 + L.bottom });
      }
  });

  it('makes the pieces of an 8 x 11 board bigger on every phone, and fits everything on the screen', () => {
    for (const H of [1920, 2040, 2228, 2340, 2400, 2560])
      for (const net of [false, true]) {
        const p = placeBoard(11, 8, net, screen(H));
        if (!net) expect(p.cell, `${H}`).toBeGreaterThan(108);
        expect(p.cell % 2).toBe(0);
        expect(p.x).toBeGreaterThan(FRAME);
        expect(p.y - FRAME).toBeGreaterThan(p.topY + HUD_END);
        expect(p.y + 11 * p.cell + (net ? 138 : FRAME)).toBeLessThan(p.boosterY - 86);
        expect(p.topY).toBeGreaterThanOrEqual(-12);
        expect(p.boosterY + 124).toBeLessThanOrEqual(H);
      }
    // Most phones are about this tall.
    expect(placeBoard(11, 8, false, screen(2340)).cell).toBe(126);
  });

  it('does not blow up small boards', () => {
    expect(placeBoard(5, 5, false, screen(2340)).cell).toBe(150);
  });
});
