import Phaser from 'phaser';
import { mulberry32 } from '../world/rng';
import { pixelTexture } from './textures';
import type { BackdropLayer, Theme } from './theme';

// The sky, sun or moon, clouds and far scenery. Drawn by a separate, unzoomed
// camera in screen pixels, scrolled with parallax as the world camera moves.

const TAU = Math.PI * 2;
const hex = (c: string) => parseInt(c.slice(1), 16);

interface LiveLayer {
  spec: BackdropLayer;
  tile: Phaser.GameObjects.TileSprite;
  fill: Phaser.GameObjects.Rectangle | null;
  baseY: number;
}

interface Cloud {
  img: Phaser.GameObjects.Image;
  x: number;
  y: number;
  speed: number;
  par: number;
}

/** A tileable ridge line: heights 0..1 for every pixel column. */
function ridge(spec: BackdropLayer, tw: number): Float32Array {
  const rand = mulberry32(spec.seed);
  const out = new Float32Array(tw);
  const sharp = spec.kind === 'mountains';
  const ks = sharp ? [2, 3, 5, 7, 11, 17] : [1, 2, 3, 5, 8];
  const amps = sharp ? [0.34, 0.24, 0.16, 0.1, 0.06, 0.03] : [0.3, 0.22, 0.12, 0.06, 0.03];
  const phases = ks.map(() => rand() * TAU);
  let min = Infinity;
  let max = -Infinity;
  for (let x = 0; x < tw; x++) {
    let v = 0;
    for (let i = 0; i < ks.length; i++) {
      const t = (Math.PI * ks[i] * x) / tw + phases[i];
      v += sharp ? amps[i] * (1 - Math.abs(Math.sin(t))) : amps[i] * Math.sin(t * 2);
    }
    out[x] = v;
    min = Math.min(min, v);
    max = Math.max(max, v);
  }
  const lo = sharp ? 0.12 : spec.kind === 'hills' ? 0.32 : 0.45;
  const hi = sharp ? 0.97 : spec.kind === 'hills' ? 0.9 : 0.8;
  for (let x = 0; x < tw; x++) out[x] = lo + ((out[x] - min) / (max - min)) * (hi - lo);
  return out;
}

function gradient(ctx: CanvasRenderingContext2D, h: number, top: string, bottom: string): CanvasGradient {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  return g;
}

/** Repeats a drawing at x, x - tw and x + tw so the texture tiles seamlessly. */
function wrapped(tw: number, x: number, size: number, draw: (x: number) => void): void {
  for (const dx of [0, -tw, tw]) {
    const cx = x + dx;
    if (cx > -size && cx < tw + size) draw(cx);
  }
}

function fillRidge(ctx: CanvasRenderingContext2D, hs: Float32Array, tw: number, h: number, fill: string | CanvasGradient): void {
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= tw; x += 2) ctx.lineTo(x, h - hs[x % tw] * h);
  ctx.lineTo(tw, h);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function drawRidgeLayer(ctx: CanvasRenderingContext2D, spec: BackdropLayer, tw: number, h: number): void {
  const hs = ridge(spec, tw);
  const yAt = (x: number) => h - hs[((Math.round(x) % tw) + tw) % tw] * h;
  fillRidge(ctx, hs, tw, h, gradient(ctx, h, spec.top, spec.bottom));

  if (spec.snow) {
    const line = 0.7;
    ctx.fillStyle = 'rgba(250, 253, 255, 0.95)';
    let x = 0;
    while (x < tw) {
      if (hs[x] <= line) {
        x++;
        continue;
      }
      const start = x;
      while (x < tw && hs[x] > line) x++;
      ctx.beginPath();
      ctx.moveTo(start, yAt(start));
      for (let i = start; i < x; i++) ctx.lineTo(i, yAt(i));
      for (let i = x - 1; i >= start; i--) ctx.lineTo(i, yAt(i) + (hs[i] - line) * h * 0.6 * (0.75 + 0.25 * Math.sin(i * 0.09)));
      ctx.closePath();
      ctx.fill();
    }
  }

  if (spec.trees || spec.palms) {
    const rand = mulberry32(spec.seed * 7 + 3);
    ctx.fillStyle = spec.trees ?? spec.palms ?? '#000';
    ctx.strokeStyle = spec.palms ?? '#000';
    for (let x = 0; x < tw; x += 10 + rand() * 22) {
      if (rand() < (spec.palms ? 0.6 : 0.35)) continue;
      const r = h * (spec.palms ? 0.05 : 0.025 + rand() * 0.03);
      wrapped(tw, x, r * 3, (cx) => {
        const cy = yAt(x) + r * 0.6;
        if (spec.palms) {
          ctx.lineWidth = Math.max(1, r * 0.12);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.quadraticCurveTo(cx + r * 0.1, cy - r * 0.8, cx + r * 0.25, cy - r * 1.6);
          ctx.stroke();
          for (const a of [-2.7, -2.2, -1.6, -1.0, -0.4]) {
            ctx.beginPath();
            ctx.moveTo(cx + r * 0.25, cy - r * 1.6);
            ctx.quadraticCurveTo(
              cx + r * 0.25 + Math.cos(a) * r * 0.6,
              cy - r * 1.6 + Math.sin(a) * r * 0.6,
              cx + r * 0.25 + Math.cos(a) * r,
              cy - r * 1.6 + Math.sin(a) * r * 0.4 + r * 0.3,
            );
            ctx.stroke();
          }
        } else {
          ctx.beginPath();
          ctx.arc(cx, cy - r * 0.8, r, 0, TAU);
          ctx.fill();
          ctx.fillRect(cx - r * 0.15, cy - r * 0.2, r * 0.3, r * 1.2);
        }
      });
    }
  }
}

function drawCityLayer(ctx: CanvasRenderingContext2D, spec: BackdropLayer, tw: number, h: number): void {
  const rand = mulberry32(spec.seed);
  const roofs = spec.roofs ?? ['flat'];
  const windows = spec.windows ?? [];
  const chance = spec.windowChance ?? 0.2;
  const fill = gradient(ctx, h, spec.top, spec.bottom);
  const buildings: { x: number; w: number; top: number; roof: string; neon: boolean; seed: number }[] = [];
  for (let x = -20; x < tw; ) {
    const w = h * (0.1 + rand() * 0.16);
    const tall = rand() < 0.12;
    const top = h * (tall ? 0.02 + rand() * 0.12 : 0.18 + rand() * 0.55);
    buildings.push({ x, w, top, roof: roofs[Math.floor(rand() * roofs.length)], neon: rand() < 0.3, seed: Math.floor(rand() * 1e9) });
    x += w + h * (rand() < 0.3 ? 0.02 : 0);
  }
  for (const b of buildings) {
    wrapped(tw, b.x, b.w + 40, (bx) => {
      const wr = mulberry32(b.seed); // same windows on both sides of the seam
      const unit = b.w / 6;
      ctx.fillStyle = fill;
      if (b.roof === 'stepped') {
        ctx.fillRect(bx, b.top + unit * 2, b.w, h);
        ctx.fillRect(bx + unit, b.top + unit, b.w - unit * 2, h);
        ctx.fillRect(bx + unit * 2, b.top, b.w - unit * 4, h);
      } else {
        ctx.fillRect(bx, b.top, b.w, h);
      }
      if (b.roof === 'antenna') ctx.fillRect(bx + b.w * 0.45, b.top - unit * 2.5, Math.max(1, unit * 0.25), unit * 2.5);
      if (b.roof === 'spire') {
        ctx.beginPath();
        ctx.moveTo(bx + b.w * 0.3, b.top);
        ctx.lineTo(bx + b.w * 0.5, b.top - unit * 5);
        ctx.lineTo(bx + b.w * 0.7, b.top);
        ctx.closePath();
        ctx.fill();
      }
      if (b.roof === 'dome') {
        ctx.beginPath();
        ctx.arc(bx + b.w / 2, b.top, b.w * 0.3, Math.PI, 0);
        ctx.fill();
      }
      // Windows
      if (windows.length > 0) {
        const ww = Math.max(1, unit * 0.45);
        const wh = Math.max(1, unit * 0.6);
        for (let y = b.top + unit * (b.roof === 'stepped' ? 2.6 : 0.8); y < h - wh; y += unit * 1.1) {
          for (let x = bx + unit * 0.5; x < bx + b.w - unit * 0.5; x += unit) {
            if (wr() > chance) continue;
            ctx.fillStyle = windows[Math.floor(wr() * windows.length)];
            ctx.fillRect(x, y, ww, wh);
          }
        }
      }
      if (spec.accent && b.neon) {
        ctx.fillStyle = spec.accent;
        ctx.fillRect(bx + b.w * 0.1, b.top + unit * 1.5, Math.max(2, unit * 0.5), unit * 4);
      }
    });
  }
}

function drawCanopyLayer(ctx: CanvasRenderingContext2D, spec: BackdropLayer, tw: number, h: number): void {
  const hs = ridge({ ...spec, kind: 'hills' }, tw);
  const fill = gradient(ctx, h, spec.top, spec.bottom);
  fillRidge(ctx, hs, tw, h, fill);
  const rand = mulberry32(spec.seed + 5);
  for (let x = 0; x < tw; x += h * 0.04 + rand() * h * 0.05) {
    const r = h * (0.07 + rand() * 0.07);
    wrapped(tw, x, r, (cx) => {
      const cy = h - hs[Math.round(x) % tw] * h + r * 0.4;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx - r * 0.3, cy - r * 0.35, r * 0.45, 0, TAU);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.fill();
    });
  }
}

function drawSeaLayer(ctx: CanvasRenderingContext2D, spec: BackdropLayer, tw: number, h: number): void {
  ctx.fillStyle = gradient(ctx, h, spec.top, spec.bottom);
  ctx.fillRect(0, 0, tw, h);
  const rand = mulberry32(spec.seed);
  ctx.fillStyle = spec.accent ?? '#ffffff';
  for (let i = 0; i < 160; i++) {
    const y = rand() * h;
    const x = rand() * tw;
    const w = 6 + rand() * 30 * (0.4 + y / h);
    ctx.globalAlpha = 0.25 + rand() * 0.4;
    wrapped(tw, x, w, (cx) => ctx.fillRect(cx, y, w, Math.max(1, h * 0.012)));
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.fillRect(0, 0, tw, Math.max(1, h * 0.02));
}

function drawIslandsLayer(ctx: CanvasRenderingContext2D, spec: BackdropLayer, tw: number, h: number): void {
  const rand = mulberry32(spec.seed);
  for (let x = 40; x < tw; x += h * (0.5 + rand() * 0.8)) {
    const w = h * (0.12 + rand() * 0.22);
    const y = h * (0.15 + rand() * 0.55);
    wrapped(tw, x, w, (cx) => {
      ctx.beginPath();
      ctx.moveTo(cx - w / 2, y);
      ctx.quadraticCurveTo(cx - w * 0.2, y + w * 0.5, cx, y + w * 0.9);
      ctx.quadraticCurveTo(cx + w * 0.25, y + w * 0.5, cx + w / 2, y);
      ctx.closePath();
      ctx.fillStyle = gradient(ctx, h, spec.top, spec.bottom);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx, y, w / 2, w * 0.09, 0, 0, TAU);
      ctx.fillStyle = spec.accent ?? '#9ccf6e';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx + w * 0.15, y - w * 0.16, w * 0.12, 0, TAU);
      ctx.fill();
    });
  }
}

function drawCloudSeaLayer(ctx: CanvasRenderingContext2D, spec: BackdropLayer, tw: number, h: number): void {
  const hs = ridge({ ...spec, kind: 'hills' }, tw);
  fillRidge(ctx, hs, tw, h, gradient(ctx, h, spec.top, spec.bottom));
  const rand = mulberry32(spec.seed + 9);
  for (let x = 0; x < tw; x += h * 0.06 + rand() * h * 0.06) {
    const r = h * (0.1 + rand() * 0.1);
    wrapped(tw, x, r, (cx) => {
      const cy = h - hs[Math.round(x) % tw] * h + r * 0.5;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.fillStyle = spec.top;
      ctx.fill();
    });
  }
}

function drawStarsLayer(ctx: CanvasRenderingContext2D, spec: BackdropLayer, tw: number, h: number): void {
  const rand = mulberry32(spec.seed);
  for (let i = 0; i < 260; i++) {
    const x = rand() * tw;
    const y = rand() * h * (0.3 + 0.7 * rand());
    const r = rand() < 0.08 ? 1.6 : 0.6 + rand() * 0.7;
    ctx.globalAlpha = 0.35 + rand() * 0.65 * (1 - y / h);
    ctx.fillStyle = spec.top;
    wrapped(tw, x, 4, (cx) => {
      ctx.beginPath();
      ctx.arc(cx, y, r, 0, TAU);
      ctx.fill();
    });
  }
  ctx.globalAlpha = 1;
}

export function drawLayer(ctx: CanvasRenderingContext2D, spec: BackdropLayer, tw: number, h: number): void {
  switch (spec.kind) {
    case 'city':
      return drawCityLayer(ctx, spec, tw, h);
    case 'canopy':
      return drawCanopyLayer(ctx, spec, tw, h);
    case 'sea':
      return drawSeaLayer(ctx, spec, tw, h);
    case 'islands':
      return drawIslandsLayer(ctx, spec, tw, h);
    case 'cloudsea':
      return drawCloudSeaLayer(ctx, spec, tw, h);
    case 'stars':
      return drawStarsLayer(ctx, spec, tw, h);
    default:
      return drawRidgeLayer(ctx, spec, tw, h);
  }
}

function drawCloud(ctx: CanvasRenderingContext2D, seed: number, light: string, shade: string): void {
  const rand = mulberry32(seed);
  const blobs: [number, number, number][] = [];
  const n = 5 + Math.floor(rand() * 3);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const x = 70 + t * 370 + (rand() - 0.5) * 30;
    const r = 38 + Math.sin(t * Math.PI) * 52 + rand() * 18;
    blobs.push([x, 190 - r * 0.62, r]);
  }
  const shape = (dy: number, color: string) => {
    ctx.fillStyle = color;
    for (const [x, y, r] of blobs) {
      ctx.beginPath();
      ctx.arc(x, y + dy, r, 0, TAU);
      ctx.fill();
    }
    ctx.fillRect(70, 150 + dy, 370, 40);
  };
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, 512, 200);
  ctx.clip();
  shape(8, shade);
  shape(0, light);
  ctx.restore();
}

function drawSky(ctx: CanvasRenderingContext2D, theme: Theme, w: number, h: number): void {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  theme.sky.forEach((col, i) => g.addColorStop(i / (theme.sky.length - 1), col));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function drawSun(ctx: CanvasRenderingContext2D, theme: Theme, cx: number, cy: number, size: number): void {
  const r = size / 2;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  g.addColorStop(0, theme.sun.glow);
  g.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(cx - r, cy - r, size, size);
  const core = r * 0.18;
  ctx.beginPath();
  ctx.arc(cx, cy, core, 0, TAU);
  ctx.fillStyle = theme.sun.core;
  ctx.fill();
  if (theme.sun.moon) {
    ctx.fillStyle = 'rgba(150, 150, 190, 0.35)';
    for (const [dx, dy, rr] of [
      [-0.3, -0.2, 0.22],
      [0.25, 0.1, 0.16],
      [-0.05, 0.35, 0.12],
    ]) {
      ctx.beginPath();
      ctx.arc(cx + dx * core, cy + dy * core, rr * core, 0, TAU);
      ctx.fill();
    }
  }
}

export class Backdrop {
  private readonly objects: Phaser.GameObjects.GameObject[] = [];
  private layers: LiveLayer[] = [];
  private clouds: Cloud[] = [];
  private W = 0;
  private H = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly layer: Phaser.GameObjects.Layer,
    private readonly theme: Theme,
  ) {}

  /** (Re)builds everything for a canvas of W x H pixels. */
  build(W: number, H: number): void {
    this.clear();
    this.W = W;
    this.H = H;
    const { scene, theme } = this;

    pixelTexture(scene, 'bg-sky', 4, 512, (c) => drawSky(c, theme, 4, 512));
    this.add(scene.add.image(0, 0, 'bg-sky').setOrigin(0, 0).setDisplaySize(W, H));

    pixelTexture(scene, 'bg-sun', 512, 512, (c) => drawSun(c, theme, 256, 256, 512));
    const sunSize = H * 0.62 * (theme.sun.size ?? 1);
    this.add(scene.add.image(W * theme.sun.x, H * theme.sun.y, 'bg-sun').setDisplaySize(sunSize, sunSize));

    const [light, shade] = theme.cloudColors ?? ['#ffffff', '#c4dcf0'];
    for (let i = 0; i < 3; i++) pixelTexture(scene, `bg-cloud-${i}`, 512, 200, (c) => drawCloud(c, 101 + i * 17, light, shade));
    const rand = mulberry32(77);
    for (let i = 0; i < theme.cloudCount; i++) {
      const scale = (H / 1100) * (0.55 + rand() * 0.6);
      const img = scene.add.image(0, 0, `bg-cloud-${i % 3}`).setScale(scale).setAlpha(0.95);
      this.add(img);
      this.clouds.push({ img, x: rand() * (W + 600), y: H * (0.07 + rand() * 0.33), speed: 4 + rand() * 9, par: 0.015 + rand() * 0.03 });
    }

    theme.layers.forEach((spec, i) => {
      const h = Math.max(32, Math.round(H * spec.heightFrac));
      const tw = 2048;
      const key = `bg-layer-${i}`;
      pixelTexture(scene, key, tw, h, (c) => drawLayer(c, spec, tw, h));
      const baseY = H * spec.baseFrac;
      const tile = scene.add.tileSprite(0, baseY, W, h, key).setOrigin(0, 1);
      this.add(tile);
      // Solid layers get a filler below them, so vertical parallax never shows a gap.
      const solid = spec.kind !== 'stars' && spec.kind !== 'islands';
      const fill = solid ? scene.add.rectangle(0, baseY - 1, W, H, hex(spec.bottom)).setOrigin(0, 0) : null;
      if (fill) this.add(fill);
      this.layers.push({ spec, tile, fill, baseY });
    });
  }

  /**
   * @param worldX camera centre in world pixels
   * @param worldDy camera centre height relative to the start, in world pixels (negative = higher)
   * @param scale fixed world->screen scale (not the speed zoom, so zooming doesn't slide the scenery)
   */
  update(worldX: number, worldDy: number, scale: number, dt: number): void {
    const { W, H } = this;
    for (const l of this.layers) {
      l.tile.tilePositionX = worldX * scale * l.spec.px;
      const shift = Phaser.Math.Clamp(-worldDy * scale * l.spec.py, -H * 0.3, H * 0.3);
      l.tile.y = l.baseY + shift;
      if (l.fill) l.fill.y = l.baseY + shift - 1;
    }
    const span = W + 600;
    for (const c of this.clouds) {
      c.x -= c.speed * dt;
      const sx = c.x - worldX * scale * c.par;
      const wrappedX = (((sx % span) + span) % span) - 300;
      const shift = Phaser.Math.Clamp(-worldDy * scale * c.par, -H * 0.2, H * 0.2);
      c.img.setPosition(wrappedX, c.y + shift);
    }
  }

  private add(obj: Phaser.GameObjects.GameObject): void {
    this.layer.add(obj);
    this.objects.push(obj);
  }

  private clear(): void {
    for (const o of this.objects) o.destroy();
    this.objects.length = 0;
    this.layers = [];
    this.clouds = [];
  }

  destroy(): void {
    this.clear();
  }
}

/** A small picture of a theme (level select thumbnails): sky, scenery and the ground. */
export function drawThemePreview(ctx: CanvasRenderingContext2D, theme: Theme, W: number, H: number): void {
  drawSky(ctx, theme, W, H);
  drawSun(ctx, theme, W * theme.sun.x, H * theme.sun.y, H * 0.75 * (theme.sun.size ?? 1));
  for (const spec of theme.layers) {
    const h = Math.max(8, Math.round(H * spec.heightFrac));
    const layer = document.createElement('canvas');
    layer.width = Math.round(W * 1.6);
    layer.height = h;
    const lctx = layer.getContext('2d');
    if (!lctx) continue;
    drawLayer(lctx, spec, layer.width, h);
    const baseY = H * spec.baseFrac;
    ctx.drawImage(layer, -W * 0.1, baseY - h, layer.width * 0.75, h);
    if (spec.kind !== 'stars' && spec.kind !== 'islands') {
      ctx.fillStyle = spec.bottom;
      ctx.fillRect(0, baseY - 0.5, W, H - baseY + 1);
    }
  }
  // Ground strip with a gentle hill
  const g = theme.ground;
  const toCss = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
  const ground = (offset: number, color: string) => {
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 4) ctx.lineTo(x, H * 0.8 + Math.sin(x / W * Math.PI * 1.4 + 0.6) * H * 0.05 + offset);
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  };
  ground(0, toCss(g.top));
  ground(H * 0.035, toCss(g.layers[0].color));
  if (g.surface === 'asphalt' && g.line !== undefined) {
    ctx.strokeStyle = toCss(g.line);
    ctx.lineWidth = Math.max(1, H * 0.008);
    ctx.setLineDash([H * 0.05, H * 0.05]);
    ctx.beginPath();
    for (let x = 0; x <= W; x += 4) ctx.lineTo(x, H * 0.8 + Math.sin(x / W * Math.PI * 1.4 + 0.6) * H * 0.05 + H * 0.015);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}
