import { describe, expect, it } from 'vitest';
import { clearBackdrop } from './backdrop';

const W = 120;
const H = 160;

type Rgb = [number, number, number];
type Paint = (x: number, y: number) => Rgb;

const HAIR: Rgb = [60, 40, 30];
const PAGE: Rgb = [247, 247, 247];

const inEllipse = (x: number, y: number, cx: number, cy: number, rx: number, ry: number): boolean => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;

/** A player on a background: head, neck and shoulders. The edges are anti-aliased, as in a real picture. */
function picture(background: Paint, player: Paint = () => HAIR): Uint8ClampedArray {
  const px = new Uint8ClampedArray(W * H * 4);
  const S = 4;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const sum = [0, 0, 0];
      for (let sy = 0; sy < S; sy++)
        for (let sx = 0; sx < S; sx++) {
          const fx = x + (sx + 0.5) / S;
          const fy = y + (sy + 0.5) / S;
          const isPlayer = inEllipse(fx, fy, 60, 48, 26, 34) || (fx > 48 && fx < 72 && fy > 60 && fy < 110) || inEllipse(fx, fy, 60, 160, 52, 58);
          const c = isPlayer ? player(x, y) : background(x, y);
          for (let k = 0; k < 3; k++) sum[k] += c[k];
        }
      for (let k = 0; k < 3; k++) px[(y * W + x) * 4 + k] = sum[k] / (S * S);
      px[(y * W + x) * 4 + 3] = 255;
    }
  return px;
}

const alphaAt = (px: Uint8ClampedArray, x: number, y: number): number => px[(y * W + x) * 4 + 3];

/** Everything outside the player is see-through, and its middle is solid. */
function expectCutOut(out: Uint8ClampedArray | null): Uint8ClampedArray {
  expect(out).not.toBeNull();
  for (const [x, y] of [[1, 1], [118, 1], [60, 2], [20, 40], [100, 60], [2, 90], [30, 95], [92, 92]]) expect(alphaAt(out!, x, y), `outside (${x}, ${y})`).toBe(0);
  for (const [x, y] of [[60, 20], [60, 48], [40, 48], [80, 48], [60, 90], [60, 150], [20, 150]]) expect(alphaAt(out!, x, y), `player (${x}, ${y})`).toBe(255);
  return out!;
}

describe('taking out a plain background', () => {
  it('leaves the player whole, with white eyes and teeth', () => {
    const face: Paint = (x, y) => (inEllipse(x, y, 50, 46, 6, 5) || inEllipse(x, y, 70, 46, 6, 5) || inEllipse(x, y, 60, 64, 9, 4) ? PAGE : HAIR);
    const out = expectCutOut(clearBackdrop(picture(() => PAGE, face), W, H));
    for (const [x, y] of [[50, 46], [70, 46], [60, 64]]) expect(alphaAt(out, x, y)).toBe(255);
  });

  it('is soft at the edge and leaves no pale rim', () => {
    const out = expectCutOut(clearBackdrop(picture(() => PAGE), W, H));
    let soft = 0;
    for (let i = 0; i < out.length; i += 4) {
      if (out[i + 3] === 0) continue;
      if (out[i + 3] < 255) soft++;
      expect((out[i] + out[i + 1] + out[i + 2]) / 3).toBeLessThan(75);
    }
    expect(soft).toBeGreaterThan(50);
  });

  it('copes with an uneven wall, a line round the picture, and squares that stand for "transparent"', () => {
    let seed = 5;
    const noise = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 12;
    expectCutOut(clearBackdrop(picture(() => [200 + noise(), 204 + noise(), 208 + noise()]), W, H));
    expectCutOut(clearBackdrop(picture((x, y) => (x < 2 || y < 1 ? [120, 120, 120] : PAGE)), W, H));
    // The squares' edges are blurred, as in a scaled picture.
    const tone = (v: number): number => (v % 24 < 1 || v % 24 === 12 ? 0.5 : v % 24 < 12 ? 0 : 1);
    expectCutOut(
      clearBackdrop(
        picture((x, y) => {
          const t = Math.abs(tone(x) - tone(y));
          const g = 255 - 51 * t;
          return [g, g, g];
        }),
        W,
        H,
      ),
    );
  });

  it('clears what is trapped between curls, but only near the edge', () => {
    const gap = (cx: number, cy: number, x: number, y: number): boolean => Math.abs(x - cx) <= 1 && Math.abs(y - cy) <= 1;
    const out = clearBackdrop(picture(() => PAGE, (x, y) => (gap(38, 40, x, y) || gap(60, 46, x, y) ? PAGE : HAIR)), W, H)!;
    expect(out).not.toBeNull();
    expect(alphaAt(out, 38, 40)).toBe(0);
    expect(alphaAt(out, 60, 46)).toBe(255);
  });

  it('keeps a shirt with stripes in the colour of the background', () => {
    const shirt: Paint = (x, y) => (y < 108 ? HAIR : x % 20 < 10 ? PAGE : [90, 170, 230]);
    const out = clearBackdrop(picture(() => PAGE, shirt), W, H)!;
    expect(out).not.toBeNull();
    for (let x = 40; x < 80; x++) expect(alphaAt(out, x, 130)).toBe(255);
    expect(alphaAt(out, 20, 40)).toBe(0);
  });

  it('takes a bun for hair, and does the same for soft light on a wall', () => {
    const px = picture((x, y) => {
      const light = 235 - 0.14 * x - 0.1 * y;
      return [light, light, light + 3];
    });
    for (let y = 2; y < 16; y++) for (let x = 53; x < 67; x++) if (inEllipse(x + 0.5, y + 0.5, 60, 9, 7, 7)) px.set(HAIR, (y * W + x) * 4);
    const out = clearBackdrop(px, W, H)!;
    expect(out).not.toBeNull();
    expect(alphaAt(out, 60, 9)).toBe(255);
    for (const [x, y] of [[40, 8], [80, 8], [2, 2], [117, 70]]) expect(alphaAt(out, x, y)).toBe(0);
  });

  it('leaves ordinary photos alone', () => {
    let seed = 9;
    const any = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 255;
    expect(clearBackdrop(picture(() => [any(), any(), any()]), W, H)).toBeNull();
    // A blurred stand or pitch: smooth blobs of slightly different colours.
    const blobs: Paint = (x, y) => {
      const k = 22 * Math.sin(x / 5) * Math.cos(y / 6);
      return [70 + k, 130 + k, 62 + k];
    };
    expect(clearBackdrop(picture(blobs), W, H)).toBeNull();
    // Skin would go with a wall in much the same colour.
    const wall: Paint = (x) => [196 + x / 10, 150 + x / 10, 120 + x / 10];
    expect(clearBackdrop(picture(wall, (_, y) => (y < 30 ? HAIR : [205, 158, 126])), W, H)).toBeNull();
    // Dark hair would go with a dark background that isn't quite one colour.
    expect(clearBackdrop(picture(() => [14 + any() / 16, 14 + any() / 16, 18 + any() / 16], () => [25, 20, 18]), W, H)).toBeNull();
    // One colour all over, and a picture too small to tell.
    expect(clearBackdrop(picture(() => PAGE, () => PAGE), W, H)).toBeNull();
    expect(clearBackdrop(new Uint8ClampedArray(8 * 8 * 4).fill(255), 8, 8)).toBeNull();
  });
});
