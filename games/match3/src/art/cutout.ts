/**
 * Uploaded player pictures with a transparent background (cut-out PNGs or WebPs). Tiles show them on their
 * own colour, zoomed in on the head, so this finds what isn't transparent and where the head is in it.
 */
import { makeCanvas } from './canvas';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Cutout {
  /** The head: the whole player when the picture is only a head, or down to the neck when there are shoulders. */
  head: Box;
  /** Whether the picture also shows the shoulders (and maybe more). */
  bust: boolean;
}

/** Pixels at least this opaque are part of the player. */
const OPAQUE = 60;
/** A picture with less than this share of see-through pixels is an ordinary photo. */
const MIN_CLEAR = 0.04;

/**
 * Finds the head in a picture's alpha values (one byte a pixel, row by row). Going down a head, each row is
 * about as wide as the last until the neck; then the shoulders are much wider. Null for an ordinary photo.
 */
export function findCutout(alpha: ArrayLike<number>, w: number, h: number): Cutout | null {
  const width = new Array<number>(h).fill(0);
  const sumX = new Array<number>(h).fill(0);
  let clear = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const a = alpha[y * w + x];
      if (a < 128) clear++;
      if (a < OPAQUE) continue;
      width[y]++;
      sumX[y] += x + 0.5;
    }
  if (clear < w * h * MIN_CLEAR) return null;

  // Rows with only a speck or two are noise round the player, not part of them.
  const least = Math.max(1, w * 0.02);
  const top = width.findIndex((n) => n >= least);
  if (top < 0) return null;
  let bottom = h - 1;
  while (bottom > top && width[bottom] < least) bottom--;

  const below = new Array<number>(h + 1).fill(0);
  for (let y = bottom; y >= top; y--) below[y] = Math.max(below[y + 1], width[y]);

  let end = bottom;
  let bust = false;
  // The neck: a narrow stretch below the head with something wider than the head under it.
  let widest = 0;
  for (let y = top; y <= bottom; y++) {
    widest = Math.max(widest, width[y]);
    if (y - top < widest * 0.5 || width[y] > widest * 0.74 || below[y] < widest * 1.1) continue;
    // It starts at the jaw, so the chin is a little way down it.
    let base = y;
    while (base < bottom && width[base + 1] <= widest * 0.78) base++;
    end = Math.round(y + (base - y) * 0.55);
    bust = true;
    break;
  }
  if (!bust) {
    // Long hair hides the neck: look for shoulders, a row much wider than everything above it.
    widest = 0;
    let seen = top;
    for (let y = top; y <= bottom; y++) {
      const lag = Math.max(1, Math.round(widest * 0.12));
      for (; seen <= y - lag; seen++) widest = Math.max(widest, width[seen]);
      if (widest === 0 || y - top < widest * 0.75 || width[y] < widest * 1.3) continue;
      end = Math.round(top + (y - top) * 0.88);
      bust = true;
      break;
    }
  }

  // The head's middle and width, from its own rows.
  let mass = 0;
  let x = 0;
  let hw = 0;
  for (let y = top; y <= end; y++) {
    mass += width[y];
    x += sumX[y];
    hw = Math.max(hw, width[y]);
  }
  if (mass === 0) return null;
  return { head: { x: x / mass - hw / 2, y: top, w: hw, h: end - top + 1 }, bust };
}

const found = new WeakMap<object, Cutout | null>();

/** The picture's size in pixels. */
export function imageSize(img: CanvasImageSource): { w: number; h: number } {
  const i = img as HTMLImageElement;
  return { w: i.naturalWidth || i.width || 0, h: i.naturalHeight || i.height || 0 };
}

/** Where the head is in an uploaded picture, in its own pixels. Null when it has no transparent background. */
export function cutoutOf(img: CanvasImageSource): Cutout | null {
  const known = found.get(img);
  if (known !== undefined) return known;
  let cut: Cutout | null = null;
  const { w, h } = imageSize(img);
  if (w && h) {
    // A small copy is enough to find the head, and quick to read.
    const k = Math.min(1, 200 / Math.max(w, h));
    const sw = Math.max(1, Math.round(w * k));
    const sh = Math.max(1, Math.round(h * k));
    try {
      const { ctx } = makeCanvas(sw, sh);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, sw, sh);
      const px = ctx.getImageData(0, 0, sw, sh).data;
      const alpha = new Uint8Array(sw * sh);
      for (let i = 0; i < alpha.length; i++) alpha[i] = px[i * 4 + 3];
      const c = findCutout(alpha, sw, sh);
      const fx = w / sw;
      const fy = h / sh;
      if (c) cut = { bust: c.bust, head: { x: c.head.x * fx, y: c.head.y * fy, w: c.head.w * fx, h: c.head.h * fy } };
    } catch {
      // Pixels of a picture from another site can't be read: treat it as an ordinary photo.
    }
  }
  found.set(img, cut);
  return cut;
}
