/** Small, fast seeded PRNG. Same seed => same sequence on every device. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mixes two integers into a new seed (for per-chunk random streams). */
export function hashSeed(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
  h ^= h >>> 13;
  h = Math.imul(h, 0x27d4eb2f);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Seeded 1D gradient noise. Output is roughly in [-1, 1]. */
export class Noise1D {
  private readonly grads = new Float32Array(256);
  private readonly perm = new Uint8Array(512);

  constructor(seed: number) {
    const rand = mulberry32(seed);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      this.grads[i] = rand() * 2 - 1;
      p[i] = i;
    }
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const t = p[i];
      p[i] = p[j];
      p[j] = t;
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
  }

  get(x: number): number {
    const xi = Math.floor(x);
    const xf = x - xi;
    const g0 = this.grads[this.perm[xi & 255]];
    const g1 = this.grads[this.perm[(xi + 1) & 255]];
    const d0 = g0 * xf;
    const d1 = g1 * (xf - 1);
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
    return (d0 + (d1 - d0) * u) * 2;
  }
}
