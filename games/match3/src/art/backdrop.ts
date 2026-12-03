/**
 * Uploaded player pictures with a plain background instead of a transparent one, such as a screen snip of a
 * picture on a website, or one with the grey and white squares that stand for "transparent" painted into it:
 * takes the background out, so the tile's colour shows behind the player. It spreads in from the picture's
 * edges, so white eyes, teeth and shirts inside the player stay.
 */
import { type Box, findCutout } from './head';

type Rgb = [number, number, number];

interface Backdrop {
  color: Rgb;
  /** How far from `color` a pixel may be and still count as background. */
  reach: number;
}

/** How alike edge pixels must be to count as one colour, and how much of the edge such colours must make up. */
const ALIKE = 22;
const PLAIN = 0.65;
/** A colour along less of the edge than this isn't background. */
const MIN_SHARE = 0.1;
/** A background whose pixels differ less than this is flat. How much any other may bend along the edge (see isSmooth). */
const FLAT = 2;
const BEND = 5;
/** Loose bits smaller than this share of the player (lines and specks round it) go too. */
const SPECK = 0.05;
/** Background trapped between curls: patches up to this share of the picture, this close to the outside. */
const POCKET = 0.0025;
const POCKET_NEAR = 0.05;
/** Straight lines up to this many pixels thick, along at least this share of the picture. */
const LINE = 3;
const LINE_SHARE = 0.35;
/**
 * How far from the background's colour a pixel may be: at least NEAR, up to FAR when the background is uneven.
 * Faint speckles right next to the background (from JPEG) may be FAR off as well, this many pixels deep.
 */
const NEAR = 9;
const FAR = 23;
const SPECKLE_DEPTH = 5;
/** How many pixels deep the player's edge may have some of the background mixed in. */
const RINGS = 3;
/** The player's colour must be at least this far from the background's to work out a mix of the two. */
const TELL = 30;

/** What each pixel is. 0 = none of these, which in the end means the player. */
const LIKE = 1; // in the background's colour, but not (yet) known to be background
const NEARLY = 2; // close to the background's colour
const OUTSIDE = 3; // background
const PLAYER = 4;

const far2 = (px: ArrayLike<number>, i: number, c: Rgb): number => (px[i] - c[0]) ** 2 + (px[i + 1] - c[1]) ** 2 + (px[i + 2] - c[2]) ** 2;

const dist2 = (a: Rgb, b: Rgb): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** The colours most of the top edge and the upper sides are made of. Null when there's no plain background. */
function backdropColors(px: ArrayLike<number>, w: number, h: number): Backdrop[] | null {
  // Along the very edge, and a little way in: a snip often has a line of something else round it.
  const lines: number[][] = [];
  for (const d of [0, Math.max(3, Math.round(Math.min(w, h) * 0.025))]) {
    const [top, left, right]: number[][] = [[], [], []];
    for (let x = d; x < w - d; x++) top.push((d * w + x) * 4);
    for (let y = d + 1; y < h / 2; y++) {
      left.push((y * w + d) * 4);
      right.push((y * w + w - 1 - d) * 4);
    }
    lines.push(top, left, right);
  }
  const all = lines.flat();
  const groups: { color: Rgb; pixels: number[] }[] = [];
  let clear = 0;
  for (const i of all) {
    if (px[i + 3] < 128) {
      clear++;
      continue;
    }
    const g = groups.find((q) => far2(px, i, q.color) < ALIKE * ALIKE);
    if (g) {
      g.pixels.push(i);
      for (let k = 0; k < 3; k++) g.color[k] += (px[i + k] - g.color[k]) / g.pixels.length;
    } else if (groups.length < 24) groups.push({ color: [px[i], px[i + 1], px[i + 2]], pixels: [i] });
  }
  const main = groups.filter((g) => g.pixels.length >= all.length * MIN_SHARE);
  if (main.length === 0 || main.length > 4 || main.reduce((n, g) => n + g.pixels.length, clear) < all.length * PLAIN) return null;

  const backdrops: Backdrop[] = [];
  let flat = true;
  for (const { pixels } of main) {
    // The middle value and the nearest three quarters, so the blurred edges of squares don't count.
    const color = [0, 1, 2].map((k) => pixels.map((i) => px[i + k]).sort((a, b) => a - b)[pixels.length >> 1]) as Rgb;
    const off = pixels.map((i) => far2(px, i, color)).sort((a, b) => a - b).slice(0, Math.ceil(pixels.length * 0.75));
    const uneven = Math.sqrt(off.reduce((s, d) => s + d, 0) / off.length);
    if (uneven > FLAT && couldBePlayer(color)) return null;
    flat &&= uneven <= FLAT;
    backdrops.push({ color, reach: Math.min(FAR, NEAR + 4 * uneven) });
  }
  return flat || isSmooth(px, lines, new Set(main.flatMap((g) => g.pixels))) ? backdrops : null;
}

/**
 * Whether an uneven background only changes slowly, like light on a wall, and isn't blotchy like a blurred
 * stand or pitch: along each line, the colour must bend little from one eighth to the next.
 */
function isSmooth(px: ArrayLike<number>, lines: number[][], background: Set<number>): boolean {
  let bend = 0;
  let count = 0;
  for (const line of lines) {
    const size = Math.max(4, Math.floor(line.length / 8));
    const means: (Rgb | null)[] = [];
    for (let from = 0; from + size <= line.length; from += size) {
      const part = line.slice(from, from + size).filter((i) => background.has(i));
      // Mostly hair or a shoulder: says nothing about the background.
      means.push(part.length < size * 0.8 ? null : ([0, 1, 2].map((k) => part.reduce((s, i) => s + px[i + k], 0) / part.length) as Rgb));
    }
    for (let m = 1; m < means.length - 1; m++) {
      const [a, b, c] = [means[m - 1], means[m], means[m + 1]];
      if (!a || !b || !c) continue;
      bend += (a[0] - 2 * b[0] + c[0]) ** 2 + (a[1] - 2 * b[1] + c[1]) ** 2 + (a[2] - 2 * b[2] + c[2]) ** 2;
      count++;
    }
  }
  return count > 0 && Math.sqrt(bend / count) < BEND;
}

/** Dark hair and skin would go along with an uneven background in much the same colour. */
function couldBePlayer([r, g, b]: Rgb): boolean {
  return Math.max(r, g, b) < 80 || (r > g && g > b && r - b > 25 && r - g < 90);
}

/**
 * The picture (RGBA, row by row) with its plain background made transparent: soft at the edge, and with the
 * background's colour taken out of the edge pixels so no rim of it is left. Null when the background isn't
 * plain, or when taking it out doesn't leave one solid player.
 */
export function clearBackdrop(px: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray<ArrayBuffer> | null {
  if (w < 16 || h < 16) return null;
  const backdrops = backdropColors(px, w, h);
  if (!backdrops) return null;

  const n = w * h;
  const mark = new Uint8Array(n);
  for (const b of backdrops) markLike(px, mark, b);
  for (let p = 0; p < n; p++) if (px[p * 4 + 3] < 128) mark[p] = LIKE;
  markLines(mark, w, h);

  // Spread from the top and both sides.
  const list = new Int32Array(n);
  for (let x = 0; x < w; x++) fill(mark, w, x, LIKE, OUTSIDE, list);
  for (let y = 0; y < h; y++) {
    fill(mark, w, y * w, LIKE, OUTSIDE, list);
    fill(mark, w, y * w + w - 1, LIKE, OUTSIDE, list);
  }

  // A first go at a copy shows where the chin is. Below it a white shirt may look just like the background, so
  // the second time less is taken out there.
  const draft = mark.slice();
  clearSpeckles(draft, w, h);
  clearPockets(draft, w, h, list);
  if (!dropSpecks(draft, w, list)) return null;
  const player = findCutout(draft.map((m) => (m === OUTSIDE ? 0 : 255)), w, h);
  if (!player) return null;
  const { head, bust } = player;
  const chin = bust ? Math.round(head.y + head.h) : h;
  clearSpeckles(mark, w, chin);
  clearPockets(mark, w, chin, list);
  if (!dropSpecks(mark, w, list) || !isWhole(mark, w, head)) return null;
  keepShirt(mark, w, chin, Math.min(h, chin + Math.round(head.h)));
  return softEdges(px, mark, w, chin, backdrops);
}

/** Marks the pixels in, or close to, one of the background's colours. */
function markLike(px: ArrayLike<number>, mark: Uint8Array, { color: [r, g, b], reach }: Backdrop): void {
  const like = reach * reach;
  const nearly = FAR * FAR;
  for (let p = 0, i = 0; p < mark.length; p++, i += 4) {
    if (mark[p] === LIKE) continue;
    const off = (px[i] - r) ** 2 + (px[i + 1] - g) ** 2 + (px[i + 2] - b) ** 2;
    if (off <= like) mark[p] = LIKE;
    else if (off <= nearly) mark[p] = NEARLY;
  }
}

/**
 * Thin straight lines with background on both sides are background too: a frame, a line on the page, the edge
 * where two colours meet, and the blurred edges of the squares that stand for "transparent".
 */
function markLines(mark: Uint8Array, w: number, h: number): void {
  const found: number[] = [];
  /** Looks along `count` lines of `size` pixels, where `along` is the step along a line and `across` between lines. */
  const look = (count: number, size: number, along: number, across: number): void => {
    for (let l = 0; l < count; l++) {
      const line: number[] = [];
      for (let k = 0, p = l * across; k < size; k++, p += along) {
        if (mark[p] === LIKE) continue;
        let before = l < LINE;
        let after = l + LINE >= count;
        for (let d = 1; d <= LINE; d++) {
          before ||= mark[p - d * across] === LIKE;
          after ||= mark[p + d * across] === LIKE;
        }
        if (before && after) line.push(p);
      }
      if (line.length >= size * LINE_SHARE) for (const p of line) found.push(p);
    }
  };
  look(h, w, 1, w);
  look(w, h, w, 1);
  for (const p of found) mark[p] = LIKE;
}

/** Turns the connected patch of `was` pixels round `from` into `now`. Its pixels are the first of `list`; returns how many. */
function fill(mark: Uint8Array, w: number, from: number, was: number, now: number, list: Int32Array): number {
  if (mark[from] !== was) return 0;
  const n = mark.length;
  let count = 1;
  mark[from] = now;
  list[0] = from;
  for (let k = 0; k < count; k++) {
    const p = list[k];
    const x = p % w;
    if (x > 0 && mark[p - 1] === was) {
      mark[p - 1] = now;
      list[count++] = p - 1;
    }
    if (x < w - 1 && mark[p + 1] === was) {
      mark[p + 1] = now;
      list[count++] = p + 1;
    }
    if (p >= w && mark[p - w] === was) {
      mark[p - w] = now;
      list[count++] = p - w;
    }
    if (p + w < n && mark[p + w] === was) {
      mark[p + w] = now;
      list[count++] = p + w;
    }
  }
  return count;
}

/** Takes out the faint speckles next to the background, a few pixels deep, above the chin. */
function clearSpeckles(mark: Uint8Array, w: number, chin: number): void {
  const n = chin * w;
  const touches = (p: number): boolean =>
    p < n && mark[p] === NEARLY && ((p % w > 0 && mark[p - 1] === OUTSIDE) || (p % w < w - 1 && mark[p + 1] === OUTSIDE) || mark[p - w] === OUTSIDE || mark[p + w] === OUTSIDE);
  let edge: number[] = [];
  for (let p = 0; p < n; p++) if (touches(p)) edge.push(p);
  for (let d = 0; d < SPECKLE_DEPTH && edge.length; d++) {
    for (const p of edge) mark[p] = OUTSIDE;
    edge = [...new Set(edge.flatMap((p) => [p - 1, p + 1, p - w, p + w]))].filter(touches);
  }
  for (let p = 0; p < mark.length; p++) if (mark[p] === NEARLY) mark[p] = 0;
}

/** Above the chin, small patches of the background's colour just inside the player's edge (between curls) are background too. */
function clearPockets(mark: Uint8Array, w: number, chin: number, list: Int32Array): void {
  const near = Math.max(2, Math.round(Math.min(w, mark.length / w) * POCKET_NEAR));
  /** Whether there's background within `near` pixels straight up, down, left or right. */
  const nearOutside = (p: number): boolean => {
    const x = p % w;
    for (let d = 1; d <= near; d++)
      if ((x >= d && mark[p - d] === OUTSIDE) || (x + d < w && mark[p + d] === OUTSIDE) || mark[p - d * w] === OUTSIDE || mark[p + d * w] === OUTSIDE) return true;
    return false;
  };
  for (let p = 0; p < mark.length; p++) {
    if (mark[p] !== LIKE) continue;
    const count = fill(mark, w, p, LIKE, PLAYER, list);
    const pocket = p < chin * w && count <= mark.length * POCKET && list.subarray(0, count).some(nearOutside);
    for (let k = 0; k < count; k++) mark[list[k]] = pocket ? OUTSIDE : 0;
  }
}

/**
 * A shirt partly in the background's colour (white stripes on white) loses bits to it. From the chin to the
 * chest, whatever is between the player's left and right edges is the player.
 */
function keepShirt(mark: Uint8Array, w: number, chin: number, chest: number): void {
  for (let y = chin; y < chest; y++) {
    let a = y * w;
    let b = a + w - 1;
    while (a < b && mark[a] === OUTSIDE) a++;
    while (b > a && mark[b] === OUTSIDE) b--;
    for (let p = a + 1; p < b; p++) mark[p] = PLAYER;
  }
}

/** Keeps the player and turns loose bits into background. False when what is left can't be a player. */
function dropSpecks(mark: Uint8Array, w: number, list: Int32Array): boolean {
  const parts: { from: number; size: number }[] = [];
  for (let p = 0; p < mark.length; p++) if (mark[p] === 0) parts.push({ from: p, size: fill(mark, w, p, 0, PLAYER, list) });
  const most = parts.reduce((m, q) => Math.max(m, q.size), 0);
  let left = 0;
  for (const q of parts) {
    if (q.size < most * SPECK) fill(mark, w, q.from, PLAYER, OUTSIDE, list);
    else left += q.size;
  }
  return left > mark.length * 0.08 && left < mark.length * 0.96;
}

/**
 * Whether what is left looks like a player, not hair whose face went with the background or a player with bits
 * of the background left round them: the face (the lower part of the head, below any bun) is filled, and little
 * else touches the picture's top half.
 */
function isWhole(mark: Uint8Array, w: number, head: Box): boolean {
  const h = mark.length / w;
  if (head.w > head.h * 1.4 || head.h > head.w * 2.2) return false;
  let inside = 0;
  let filled = 0;
  for (let y = Math.ceil(head.y); y < head.y + head.h; y++)
    for (let x = Math.ceil(head.x); x < head.x + head.w; x++) {
      const dx = ((x + 0.5 - head.x) / head.w - 0.5) / 0.36;
      const dy = ((y + 0.5 - head.y) / head.h - 0.6) / 0.34;
      if (dx * dx + dy * dy > 1) continue;
      inside++;
      if (mark[y * w + x] === PLAYER) filled++;
    }
  if (filled < inside * 0.9) return false;

  // A player doesn't fill a top corner.
  if (mark[0] === PLAYER || mark[w - 1] === PLAYER) return false;
  // Up the left side from the middle, along the top and down the right side: at most hair and two shoulders.
  const round: number[] = [];
  for (let y = h >> 1; y > 0; y--) round.push(y * w);
  for (let x = 0; x < w; x++) round.push(x);
  for (let y = 1; y <= h >> 1; y++) round.push(y * w + w - 1);
  let touching = 0;
  for (let k = 0; k < round.length; k++) if (mark[round[k]] === PLAYER && (k === 0 || mark[round[k - 1]] !== PLAYER)) touching++;
  return touching <= 3;
}

/** Makes the background transparent and works out how much of it is mixed into the pixels at the player's edge. */
function softEdges(px: Uint8ClampedArray, mark: Uint8Array, w: number, chin: number, backdrops: Backdrop[]): Uint8ClampedArray<ArrayBuffer> {
  const n = mark.length;
  const out = new Uint8ClampedArray(px);

  // Rings of pixels in from the edge: 1 touches the background, 2 touches ring 1, and so on. 9 = further in.
  const ring = new Uint8Array(n).fill(9);
  const rings: number[][] = [];
  for (let p = 0; p < n; p++) {
    if (mark[p] !== OUTSIDE) continue;
    ring[p] = 0;
    out[p * 4 + 3] = 0;
  }
  for (let r = 1; r <= RINGS; r++) {
    const found: number[] = [];
    const check = (p: number): void => {
      if (ring[p] !== 9) return;
      const x = p % w;
      if ((x > 0 && ring[p - 1] === r - 1) || (x < w - 1 && ring[p + 1] === r - 1) || (p >= w && ring[p - w] === r - 1) || (p < n - w && ring[p + w] === r - 1)) found.push(p);
    };
    if (r === 1) for (let p = 0; p < n; p++) check(p);
    else
      for (const q of rings[r - 2]) {
        for (const p of [q - 1, q + 1, q - w, q + w]) if (p >= 0 && p < n) check(p);
      }
    for (const p of found) ring[p] = r;
    rings.push([...new Set(found)]);
  }

  // The player's own colour near each edge pixel, taken from further in.
  const own = new Float32Array(n * 3);
  const known = new Uint8Array(n);
  for (let r = RINGS; r >= 1; r--) {
    for (const p of rings[r - 1]) {
      const x = p % w;
      let count = 0;
      for (let q = p - w; q <= p + w; q += w) {
        if (q < 0 || q >= n) continue;
        for (let dx = x > 0 ? -1 : 0; dx <= (x < w - 1 ? 1 : 0); dx++) {
          const s = q + dx;
          if (ring[s] <= r) continue;
          for (let k = 0; k < 3; k++) own[p * 3 + k] += known[s] ? own[s * 3 + k] : px[s * 4 + k];
          count++;
        }
      }
      if (!count) continue;
      known[p] = 1;
      for (let k = 0; k < 3; k++) own[p * 3 + k] /= count;
    }
  }

  for (const p of rings.flat()) {
    const i = p * 4;
    let b = backdrops[0].color;
    for (const x of backdrops) if (far2(px, i, x.color) < far2(px, i, b)) b = x.color;
    let f: Rgb = [own[p * 3], own[p * 3 + 1], own[p * 3 + 2]];
    // In a wisp of hair there's no colour further in, or only more of the same soft edge.
    if (p < chin * w && (!known[p] || dist2(f, b) < TELL * TELL)) f = strongest(px, mark, w, p, b);
    else if (!known[p]) continue;
    const d: Rgb = [f[0] - b[0], f[1] - b[1], f[2] - b[2]];
    const len2 = dist2(f, b);
    // Too close to the background's colour to tell them apart (a white shirt on white): leave it solid.
    if (len2 < TELL * TELL) continue;
    const a = ((px[i] - b[0]) * d[0] + (px[i + 1] - b[1]) * d[1] + (px[i + 2] - b[2]) * d[2]) / len2;
    if (a >= 0.96) continue;
    const alpha = Math.max(0, a);
    // Not a mix of the two (an ear next to dark hair): its own colour, so solid.
    if (far2(px, i, [b[0] + d[0] * alpha, b[1] + d[1] * alpha, b[2] + d[2] * alpha]) > 40 * 40) continue;
    for (let k = 0; k < 3; k++) out[i + k] = alpha < 0.2 ? f[k] : (px[i + k] - (1 - alpha) * b[k]) / alpha;
    out[i + 3] = Math.round(px[i + 3] * alpha);
  }
  return out;
}

/** The player pixel least like the background among those round `p`. */
function strongest(px: ArrayLike<number>, mark: Uint8Array, w: number, p: number, b: Rgb): Rgb {
  const h = mark.length / w;
  const x = p % w;
  const y = (p - x) / w;
  let best = p * 4;
  for (let yy = Math.max(0, y - 3); yy <= Math.min(h - 1, y + 3); yy++)
    for (let xx = Math.max(0, x - 3); xx <= Math.min(w - 1, x + 3); xx++) {
      const q = yy * w + xx;
      if (mark[q] === PLAYER && far2(px, q * 4, b) > far2(px, best, b)) best = q * 4;
    }
  return [px[best], px[best + 1], px[best + 2]];
}
