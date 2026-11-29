import Phaser from 'phaser';
import { Chain, Vec2, type Body, type World } from 'planck';
import { CHUNK_M, PPM } from '../../config';
import { PROP_INFO } from '../art/props';
import { ORIGINS } from '../art/textures';
import type { Theme } from '../art/theme';
import { hashSeed, mulberry32 } from './rng';
import type { CoinSpot, PickupSpot, Track } from './track';

// Streams the track in 16 m chunks: each chunk owns its physics ground, its
// drawn hill, and the props and pickups standing on it. Chunks are built just
// before they scroll into view and thrown away once they are far behind.

const PHYS_STEP = 0.5;
const VIS_STEP = 0.25;

export interface WorldLayers {
  props: Phaser.GameObjects.Layer;
  ground: Phaser.GameObjects.Layer;
  items: Phaser.GameObjects.Layer;
}

export interface LiveCoin {
  spot: CoinSpot;
  img: Phaser.GameObjects.Image;
  base: number;
}

/** A fuel can or a repair toolbox. */
export interface LivePickup {
  spot: PickupSpot;
  img: Phaser.GameObjects.Image;
  halo: Phaser.GameObjects.Image;
}

interface Chunk {
  body: Body;
  objects: Phaser.GameObjects.GameObject[];
  coins: LiveCoin[];
  pickups: LivePickup[];
}

const PICKUP_ART = {
  fuel: { texture: 'fuel', glow: 'glow' },
  repair: { texture: 'repair', glow: 'glow-blue' },
} as const;

/** Index of the first element with x >= value (array sorted by x). */
function lowerBound<T extends { x: number }>(arr: T[], value: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].x < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export class ChunkManager {
  private readonly chunks = new Map<number, Chunk>();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly world: World,
    private readonly track: Track,
    private readonly theme: Theme,
    private readonly layers: WorldLayers,
    private readonly texScale: number,
    private readonly takenCoins: Set<number>,
    private readonly takenPickups: Set<number>,
    private readonly bestX: number,
  ) {}

  /** Makes sure chunks exist for the visible range [left, right] (meters). */
  update(left: number, right: number): void {
    const first = Math.floor((left - 6) / CHUNK_M);
    const last = Math.floor((right + 20) / CHUNK_M);
    for (let i = first; i <= last; i++) if (!this.chunks.has(i)) this.create(i);
    for (const i of [...this.chunks.keys()]) if (i < first - 1 || i > last + 1) this.destroyChunk(i);
  }

  /** Calls back for every live coin and fuel/repair pickup between x0 and x1 (meters). */
  forPickupsNear(x0: number, x1: number, onCoin: (c: LiveCoin) => void, onPickup: (p: LivePickup) => void): void {
    for (let i = Math.floor(x0 / CHUNK_M); i <= Math.floor(x1 / CHUNK_M); i++) {
      const chunk = this.chunks.get(i);
      if (!chunk) continue;
      for (const c of chunk.coins) onCoin(c);
      for (const p of chunk.pickups) onPickup(p);
    }
  }

  removeCoin(coin: LiveCoin): void {
    this.takenCoins.add(coin.spot.id);
    const chunk = this.chunks.get(Math.floor(coin.spot.x / CHUNK_M));
    if (chunk) chunk.coins = chunk.coins.filter((c) => c !== coin);
  }

  removePickup(pickup: LivePickup): void {
    this.takenPickups.add(pickup.spot.id);
    const chunk = this.chunks.get(Math.floor(pickup.spot.x / CHUNK_M));
    if (chunk) chunk.pickups = chunk.pickups.filter((p) => p !== pickup);
  }

  /** Idle animation for pickups: coins spin, fuel cans and toolboxes bob. */
  animate(time: number): void {
    const t = time / 1000;
    for (const chunk of this.chunks.values()) {
      for (const c of chunk.coins) c.img.scaleX = c.base * (0.2 + 0.8 * Math.abs(Math.cos(t * 2.6 + c.spot.x * 0.35)));
      for (const p of chunk.pickups) {
        const bob = Math.sin(t * 3 + p.spot.x) * 0.07 * PPM;
        p.img.y = p.spot.y * PPM + bob;
        p.halo.y = p.img.y;
        p.halo.setAlpha(0.45 + 0.25 * Math.sin(t * 4));
      }
    }
  }

  destroyAll(): void {
    for (const i of [...this.chunks.keys()]) this.destroyChunk(i);
  }

  private create(index: number): void {
    const x0 = index * CHUNK_M;
    const x1 = x0 + CHUNK_M;
    const objects: Phaser.GameObjects.GameObject[] = [];

    // Physics ground. Ghost vertices let wheels roll across chunk seams smoothly.
    const verts: Vec2[] = [];
    for (let x = x0; x <= x1 + 1e-6; x += PHYS_STEP) verts.push(new Vec2(x, this.track.groundY(x)));
    const shape = new Chain(verts, false);
    shape.setPrevVertex(new Vec2(x0 - PHYS_STEP, this.track.groundY(x0 - PHYS_STEP)));
    shape.setNextVertex(new Vec2(x1 + PHYS_STEP, this.track.groundY(x1 + PHYS_STEP)));
    const body = this.world.createBody({ type: 'static' });
    body.createFixture({ shape, friction: this.theme.friction, userData: 'ground' });

    const rand = mulberry32(hashSeed(this.track.spec.seed, index));
    this.drawGround(x0, x1, rand, objects);
    this.placeProps(x0, x1, rand, objects);

    const coins: LiveCoin[] = [];
    const allCoins = this.track.coins;
    for (let i = lowerBound(allCoins, x0); i < allCoins.length && allCoins[i].x < x1; i++) {
      const spot = allCoins[i];
      if (this.takenCoins.has(spot.id)) continue;
      const key = spot.value > 5 ? 'coin-big' : 'coin';
      const img = this.image(this.layers.items, key, spot.x, spot.y, objects);
      coins.push({ spot, img, base: img.scaleX });
    }

    const pickups: LivePickup[] = [];
    const all = this.track.pickups;
    for (let i = lowerBound(all, x0); i < all.length && all[i].x < x1; i++) {
      const spot = all[i];
      if (this.takenPickups.has(spot.id)) continue;
      const art = PICKUP_ART[spot.kind];
      const halo = this.scene.add.image(spot.x * PPM, spot.y * PPM, art.glow).setScale((1.8 * PPM) / 128);
      this.layers.items.add(halo);
      objects.push(halo);
      const img = this.image(this.layers.items, art.texture, spot.x, spot.y, objects);
      pickups.push({ spot, img, halo });
    }

    this.chunks.set(index, { body, objects, coins, pickups });
  }

  private destroyChunk(index: number): void {
    const chunk = this.chunks.get(index);
    if (!chunk) return;
    this.world.destroyBody(chunk.body);
    for (const o of chunk.objects) o.destroy();
    this.chunks.delete(index);
  }

  private image(
    layer: Phaser.GameObjects.Layer,
    key: string,
    x: number,
    y: number,
    objects: Phaser.GameObjects.GameObject[],
    scale = 1,
  ): Phaser.GameObjects.Image {
    const o = ORIGINS[key] ?? { x: 0.5, y: 0.5 };
    const img = this.scene.add.image(x * PPM, y * PPM, key).setOrigin(o.x, o.y).setScale(scale / this.texScale);
    layer.add(img);
    objects.push(img);
    return img;
  }

  private drawGround(x0: number, x1: number, rand: () => number, objects: Phaser.GameObjects.GameObject[]): void {
    const g = this.theme.ground;
    const track = this.track;
    const a = x0 - 0.12;
    const b = x1 + 0.12;
    const xs: number[] = [];
    for (let x = a; x < b; x += VIS_STEP) xs.push(x);
    xs.push(b);
    const surf = xs.map((x) => track.groundY(x));
    const deepest = Math.max(...surf) + 40;

    const add = (points: number[], color: number) => {
      const poly = this.scene.add.polygon(0, 0, points, color).setOrigin(0, 0);
      this.layers.ground.add(poly);
      objects.push(poly);
    };
    // A band that follows the surface between two depths (meters below ground).
    const band = (top: number, bottom: number | null, color: number) => {
      const p: number[] = [];
      for (let i = 0; i < xs.length; i++) p.push(xs[i] * PPM, (surf[i] + top) * PPM);
      if (bottom === null) {
        p.push(b * PPM, deepest * PPM, a * PPM, deepest * PPM);
      } else {
        for (let i = xs.length - 1; i >= 0; i--) p.push(xs[i] * PPM, (surf[i] + bottom) * PPM);
      }
      add(p, color);
    };

    for (const l of g.layers) band(l.from, l.to, l.color);

    // Pebbles (or shells) in the ground.
    for (let i = 0; i < 18; i++) {
      const x = x0 + rand() * CHUNK_M;
      const depth = 0.7 + rand() * rand() * 5;
      const w = (0.1 + rand() * 0.22) * PPM;
      const col = g.specks[Math.floor(rand() * g.specks.length)];
      const e = this.scene.add.ellipse(x * PPM, (track.groundY(x) + depth) * PPM, w, w * (0.55 + rand() * 0.25), col);
      e.setSmoothness(12);
      this.layers.ground.add(e);
      objects.push(e);
    }

    const fine: number[] = [];
    for (let x = a; x < b; x += 0.07) fine.push(x);
    fine.push(b);
    /** A band whose lower edge is wavy (period in meters). */
    const wavyBand = (top: number, depth: number, wave: number, period: number, color: number) => {
      const p: number[] = [];
      for (const x of fine) p.push(x * PPM, (track.groundY(x) + top) * PPM);
      for (let i = fine.length - 1; i >= 0; i--) {
        const x = fine[i];
        p.push(x * PPM, (track.groundY(x) + depth + wave * Math.abs(Math.sin((x * Math.PI) / period))) * PPM);
      }
      add(p, color);
    };

    switch (g.surface) {
      case 'grass': {
        wavyBand(0, 0.36, 0.07, 0.45, g.topDark);
        // Grass with little blades sticking up from the top edge.
        const grass: number[] = [];
        for (let x = a; x < b; ) {
          grass.push(x * PPM, (track.groundY(x) - 0.015) * PPM);
          if (rand() < 0.45 && x + 0.2 < b) {
            const w = 0.06 + rand() * 0.07;
            const h = 0.08 + rand() * 0.2;
            const lean = (rand() - 0.5) * 0.08;
            grass.push((x + w * 0.5 + lean) * PPM, (track.groundY(x + w * 0.5) - h) * PPM);
            x += w;
            grass.push(x * PPM, (track.groundY(x) - 0.015) * PPM);
          }
          x += 0.1 + rand() * 0.12;
        }
        grass.push(b * PPM, (track.groundY(b) - 0.015) * PPM);
        for (let i = xs.length - 1; i >= 0; i--) grass.push(xs[i] * PPM, (surf[i] + 0.3) * PPM);
        add(grass, g.top);
        band(0.0, 0.07, g.topLight);
        break;
      }
      case 'asphalt': {
        band(0.3, 0.42, g.topDark); // gravel bed
        band(-0.02, 0.32, g.top); // road
        band(-0.02, 0.05, g.topLight); // curb edge
        // Dashed lane line that follows the road.
        if (g.line !== undefined) {
          const start = Math.ceil(a / 2.4) * 2.4;
          for (let dx = start; dx < b; dx += 2.4) {
            const p: number[] = [];
            const end = Math.min(dx + 1.2, b);
            for (let x = dx; x <= end + 1e-6; x += 0.2) p.push(x * PPM, (track.groundY(x) + 0.13) * PPM);
            for (let x = end; x >= dx - 1e-6; x -= 0.2) p.push(x * PPM, (track.groundY(x) + 0.18) * PPM);
            add(p, g.line);
          }
        }
        break;
      }
      case 'sand': {
        wavyBand(0, 0.3, 0.05, 0.9, g.topDark);
        band(-0.02, 0.26, g.top);
        band(-0.02, 0.05, g.topLight);
        // Ripples in the sand.
        for (let i = 0; i < 10; i++) {
          const x = x0 + rand() * CHUNK_M;
          const e = this.scene.add.ellipse(x * PPM, (track.groundY(x) + 0.12) * PPM, 0.35 * PPM, 0.05 * PPM, g.topDark);
          e.setSmoothness(10);
          this.layers.ground.add(e);
          objects.push(e);
        }
        break;
      }
      case 'cloud': {
        wavyBand(0.2, 0.45, 0.12, 0.7, g.topDark);
        band(-0.02, 0.4, g.top);
        // Puffy bumps along the top.
        for (let x = a + rand() * 0.4; x < b; x += 0.5 + rand() * 0.5) {
          const r = (0.2 + rand() * 0.2) * PPM;
          const c = this.scene.add.circle(x * PPM, (track.groundY(x) + 0.16) * PPM, r, g.top);
          this.layers.ground.add(c);
          objects.push(c);
        }
        break;
      }
    }

    // A few flowers.
    if (g.flowers) {
      const flowers = Math.floor(rand() * 5);
      for (let i = 0; i < flowers; i++) {
        const x = x0 + rand() * CHUNK_M;
        const col = g.flowers[Math.floor(rand() * g.flowers.length)];
        const f = this.scene.add.circle(x * PPM, (track.groundY(x) - 0.12) * PPM, 0.055 * PPM, col);
        this.layers.ground.add(f);
        objects.push(f);
      }
    }
  }

  private placeProps(x0: number, x1: number, rand: () => number, objects: Phaser.GameObjects.GameObject[]): void {
    const track = this.track;
    const weights = this.theme.props;
    const kinds = Object.keys(weights);
    const total = kinds.reduce((s, k) => s + weights[k], 0);

    for (let x = x0 + rand() * 4; x < x1; x += 3 + rand() * 9) {
      let r = rand() * total;
      let kind = kinds[0];
      for (const k of kinds) {
        r -= weights[k];
        if (r <= 0) {
          kind = k;
          break;
        }
      }
      const info = PROP_INFO[kind] ?? { sink: 0.2 };
      const steep = Math.abs(track.slope(x)) > 0.5;
      if (steep && !info.steep && !info.float) continue;
      if (x > -2 && x < 9) continue; // keep the start gate clear
      const [lo, hi] = info.scale ?? [0.75, 1.3];
      const scale = lo + rand() * (hi - lo);
      const lift = info.float ? info.float[0] + rand() * (info.float[1] - info.float[0]) : 0;
      const img = this.image(this.layers.props, kind, x, track.groundY(x) + info.sink - lift, objects, scale);
      // Buildings and lamps keep their orientation; nature gets mirrored for variety.
      if (rand() < 0.5 && !['lamp', 'building', 'building2', 'sandhouse', 'lifeguard'].includes(kind)) img.setFlipX(true);
      const shade = 0.85 + rand() * 0.15;
      img.setTint(Phaser.Display.Color.GetColor(255 * shade, 255 * shade, 255 * shade));
    }

    // Distance signs every 100 m.
    for (let m = Math.ceil(x0 / 100) * 100; m < x1; m += 100) {
      if (m <= 0) continue;
      const gy = track.groundY(m) + 0.1;
      this.image(this.layers.props, 'sign', m, gy, objects);
      const label = this.scene.add
        .text(m * PPM, (gy - 1.56) * PPM, `${m} m`, {
          fontFamily: 'Fredoka, sans-serif',
          fontStyle: '700',
          fontSize: `${Math.round(0.36 * PPM)}px`,
          color: '#5a3612',
        })
        .setOrigin(0.5)
        .setResolution(Math.max(1, this.texScale));
      this.layers.props.add(label);
      objects.push(label);
    }

    if (this.bestX > 20 && this.bestX >= x0 && this.bestX < x1) {
      this.image(this.layers.props, 'flag-best', this.bestX, track.groundY(this.bestX) + 0.1, objects);
    }

    if (x0 <= 6 && 6 < x1) this.image(this.layers.props, 'gate', 6, 0.05, objects);
    if (x0 <= -12 && -12 < x1) this.image(this.layers.props, 'fence', -12.4, 0.1, objects);
  }
}
