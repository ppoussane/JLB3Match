import { describe, expect, it } from 'vitest';
import { findCutout } from './cutout';

const W = 100;
const H = 120;

/** Alpha values of a picture whose opaque part is wherever one of the shapes is. */
function alpha(...inside: ((x: number, y: number) => boolean)[]): Uint8Array {
  const a = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inside.some((f) => f(x + 0.5, y + 0.5))) a[y * W + x] = 255;
  return a;
}
const ellipse =
  (cx: number, cy: number, rx: number, ry: number) =>
  (x: number, y: number): boolean =>
    ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const rect =
  (x0: number, y0: number, x1: number, y1: number) =>
  (x: number, y: number): boolean =>
    x >= x0 && x <= x1 && y >= y0 && y <= y1;

describe('finding the head in an uploaded picture', () => {
  it('treats a picture without a transparent background as an ordinary photo', () => {
    expect(findCutout(alpha(() => true), W, H)).toBeNull();
    // Anti-aliased or slightly rounded corners don't make it a cut-out.
    expect(findCutout(alpha((x, y) => !(x < 8 && y < 8)), W, H)).toBeNull();
  });

  it('uses the whole player when the picture is only a head', () => {
    const cut = findCutout(alpha(ellipse(30, 60, 18, 25)), W, H)!;
    expect(cut.bust).toBe(false);
    expect(cut.head.x).toBeCloseTo(12, 0);
    expect(cut.head.y).toBeCloseTo(35, 0);
    expect(cut.head.w).toBeCloseTo(36, 0);
    expect(cut.head.h).toBeCloseTo(50, 0);
  });

  it('stops at the neck when there are shoulders', () => {
    const cut = findCutout(alpha(ellipse(50, 35, 16, 22), rect(42, 50, 58, 75), ellipse(50, 110, 45, 38)), W, H)!;
    expect(cut.bust).toBe(true);
    expect(cut.head.y).toBeCloseTo(13, 0);
    expect(cut.head.y + cut.head.h).toBeGreaterThan(52);
    expect(cut.head.y + cut.head.h).toBeLessThan(70);
    expect(cut.head.x + cut.head.w / 2).toBeCloseTo(50, 0);
    expect(cut.head.w).toBeCloseTo(32, 0);
  });

  it('finds the head above the shoulders when long hair hides the neck', () => {
    const cut = findCutout(alpha(ellipse(50, 30, 18, 20), rect(32, 30, 68, 78), rect(6, 78, 94, 120)), W, H)!;
    expect(cut.bust).toBe(true);
    expect(cut.head.y + cut.head.h).toBeGreaterThan(55);
    expect(cut.head.y + cut.head.h).toBeLessThan(80);
    expect(cut.head.w).toBeCloseTo(36, 0);
  });

  it('copes with an empty picture', () => {
    expect(findCutout(alpha(() => false), W, H)).toBeNull();
  });
});
