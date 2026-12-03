/**
 * Uploaded player pictures. Tiles show the player on their own colour, zoomed in on the head, so this finds
 * the player (what isn't transparent, or what isn't the plain background) and where the head is.
 */
import { clearBackdrop } from './backdrop';
import { makeCanvas } from './canvas';
import { type Cutout, findCutout } from './head';

/** A player to put on a tile. */
export interface PlayerPicture extends Cutout {
  /** The uploaded picture, or a copy of it without its plain background. */
  image: CanvasImageSource;
  /** The image's size. The head is in these pixels. */
  w: number;
  h: number;
}

/** The picture's size in pixels. */
export function imageSize(img: CanvasImageSource): { w: number; h: number } {
  const i = img as HTMLImageElement;
  return { w: i.naturalWidth || i.width || 0, h: i.naturalHeight || i.height || 0 };
}

/** The picture's pixels, scaled down to at most `most` on its longer side. */
function pixelsOf(img: CanvasImageSource, most: number): ImageData {
  const { w, h } = imageSize(img);
  const k = Math.min(1, most / Math.max(w, h));
  const sw = Math.max(1, Math.round(w * k));
  const sh = Math.max(1, Math.round(h * k));
  // A canvas kept in memory, not on the graphics chip, is much quicker to read back.
  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, sw, sh);
  return ctx.getImageData(0, 0, sw, sh);
}

function cutoutIn(px: ArrayLike<number>, w: number, h: number): Cutout | null {
  const alpha = new Uint8Array(w * h);
  for (let i = 0; i < alpha.length; i++) alpha[i] = px[i * 4 + 3];
  return findCutout(alpha, w, h);
}

/** Longest side, in pixels, of the copy a plain background is taken out of. */
const CLEARED_SIZE = 512;

function readPicture(img: CanvasImageSource): PlayerPicture | null {
  const { w, h } = imageSize(img);
  if (!w || !h) return null;
  // A small copy is enough to find the head, and quick to read.
  const small = pixelsOf(img, 200);
  const cut = cutoutIn(small.data, small.width, small.height);
  if (cut) {
    const fx = w / small.width;
    const fy = h / small.height;
    return { image: img, w, h, bust: cut.bust, head: { x: cut.head.x * fx, y: cut.head.y * fy, w: cut.head.w * fx, h: cut.head.h * fy } };
  }
  // Not transparent: take out a plain background, if it has one.
  const full = pixelsOf(img, CLEARED_SIZE);
  const cleared = clearBackdrop(full.data, full.width, full.height);
  const player = cleared && cutoutIn(cleared, full.width, full.height);
  if (!cleared || !player) return null;
  const { canvas, ctx } = makeCanvas(full.width, full.height);
  ctx.putImageData(new ImageData(cleared, full.width, full.height), 0, 0);
  return { image: canvas, w: full.width, h: full.height, ...player };
}

const read = new WeakMap<object, PlayerPicture | null>();

/**
 * The player in an uploaded picture, ready to go on any colour. Null when it's an ordinary photo, whose
 * background can't be told from the player.
 */
export function playerIn(img: CanvasImageSource): PlayerPicture | null {
  let pic = read.get(img);
  if (pic === undefined) {
    try {
      pic = readPicture(img);
    } catch {
      // Pixels of a picture from another site can't be read: treat it as an ordinary photo.
      pic = null;
    }
    read.set(img, pic);
  }
  return pic;
}
