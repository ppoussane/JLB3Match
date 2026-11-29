import { Noise1D, mulberry32 } from './rng';

/**
 * A track is fully described by a seed plus a few numbers, so a level can be
 * saved as a tiny JSON object and every player gets exactly the same hills.
 */
export interface TrackSpec {
  seed: number;
  /** 1 = normal hill size. */
  hillHeight: number;
  /** 1 = normal small bumps. */
  bumpiness: number;
  /** Meters until hills reach full size. */
  rampLength: number;
  /** Meters of flat road at the start. */
  flatStart: number;
  /** Meters of track that get coins and fuel laid out. */
  length: number;
  /** Stretches the hills: above 1 = longer, gentler waves; below 1 = short, steep ones. */
  wavelength?: number;
}

export interface CoinSpot {
  id: number;
  x: number; // meters
  y: number; // meters, y-down (physics space)
  value: number;
}

export type PickupKind = 'fuel' | 'repair';

export interface PickupSpot {
  id: number;
  kind: PickupKind;
  x: number;
  y: number;
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export class Track {
  readonly coins: CoinSpot[] = [];
  /** Fuel cans and repair toolboxes, sorted by x. */
  readonly pickups: PickupSpot[] = [];

  private readonly big: Noise1D;
  private readonly mid: Noise1D;
  private readonly small: Noise1D;
  private readonly long: Noise1D;
  private readonly long0: number;

  constructor(readonly spec: TrackSpec) {
    const s = spec.seed;
    this.big = new Noise1D(s * 31 + 1);
    this.mid = new Noise1D(s * 31 + 2);
    this.small = new Noise1D(s * 31 + 3);
    this.long = new Noise1D(s * 31 + 4);
    this.long0 = this.long.get(spec.flatStart / 260);
    this.layout();
  }

  /** Ground height in meters at world x (positive = up). */
  height(x: number): number {
    const { flatStart, rampLength, hillHeight: H, bumpiness: B } = this.spec;
    if (x <= flatStart) return 0;
    const wl = this.spec.wavelength ?? 1;
    const fade = smooth((x - flatStart) / 45);
    const d = smooth((x - flatStart) / rampLength);
    const big = this.big.get(x / (34 * wl)) * lerp(3.4, 7.5, d) * H;
    const mid = this.mid.get(x / (12 * wl)) * lerp(0.9, 2.2, d) * H;
    const small = this.small.get(x / 4.1) * lerp(0.06, 0.3, d) * B;
    const long = (this.long.get(x / 260) - this.long0) * 22 * H;
    return fade * (big + mid + small + long);
  }

  /** Ground y in physics space (y-down meters). */
  groundY(x: number): number {
    return -this.height(x);
  }

  /** Slope dy/dx of the ground (positive = uphill). */
  slope(x: number): number {
    return (this.height(x + 0.25) - this.height(x - 0.25)) / 0.5;
  }

  private layout(): void {
    const { length, seed } = this.spec;
    const rand = mulberry32(seed ^ 0x5bd1e995);

    // Coins come in groups: straight lines that follow the ground, or arcs.
    let id = 0;
    let group = 0;
    let x = 36;
    while (x < length) {
      const n = 5 + Math.floor(rand() * 6);
      const gap = 1.15;
      const arc = rand() < 0.35;
      for (let i = 0; i < n; i++) {
        const cx = x + i * gap;
        const lift = 1.05 + (arc ? Math.sin((i / (n - 1)) * Math.PI) * 1.3 : 0);
        const big = group % 4 === 3 && i === Math.floor(n / 2);
        this.coins.push({ id: id++, x: cx, y: -(this.height(cx) + lift), value: big ? 25 : 5 });
      }
      group++;
      x += n * gap + 30 + rand() * 50;
    }

    // Fuel cans get further apart the further you drive.
    let pid = 0;
    const fuelXs: number[] = [];
    let fx = 165;
    for (let k = 0; fx < length; k++) {
      fuelXs.push(fx);
      this.pickups.push({ id: pid++, kind: 'fuel', x: fx, y: -(this.height(fx) + 0.62) });
      fx += Math.min(230 + 32 * k, 640);
    }

    // Repair toolboxes are rarer, and never right next to a fuel can.
    let rx = 320;
    for (let k = 0; rx < length; k++) {
      let x = rx;
      while (fuelXs.some((f) => Math.abs(f - x) < 45)) x += 50;
      this.pickups.push({ id: pid++, kind: 'repair', x, y: -(this.height(x) + 0.55) });
      rx += Math.min(430 + 55 * k, 950);
    }
    this.pickups.sort((a, b) => a.x - b.x);
  }
}
