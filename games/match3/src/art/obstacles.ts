/**
 * Obstacle art, drawn with the Canvas 2D API only (no Phaser) so the admin panel's level editor can show
 * the same pictures: ice sheets, frozen players, stones and the team bus.
 */
import { TAU, darken, lighten, makeCanvas, roundRectPath } from './canvas';
import { num, t } from '../i18n';
import { FONT_DISPLAY } from './fonts';

function snowflake(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, width: number): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI) / 3;
    ctx.beginPath();
    ctx.moveTo(x - Math.cos(a) * r, y - Math.sin(a) * r);
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    ctx.stroke();
    for (const s of [-1, 1]) {
      const bx = x + Math.cos(a) * r * 0.6 * s;
      const by = y + Math.sin(a) * r * 0.6 * s;
      for (const t of [-1, 1]) {
        const b = a + (t * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + Math.cos(b) * r * 0.3 * s, by + Math.sin(b) * r * 0.3 * s);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

/** A sheet of ice filling a cell of `size`, under the piece. Two layers look thicker and whiter. */
export function drawIce(size: number, layers: number): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(size, size);
  const k = size / 108;
  const thick = layers >= 2;
  const p = 3 * k;
  roundRectPath(ctx, p, p, size - 2 * p, size - 2 * p, 16 * k);
  const g = ctx.createLinearGradient(0, 0, size, size);
  g.addColorStop(0, thick ? 'rgba(236,250,255,0.98)' : 'rgba(214,244,255,0.85)');
  g.addColorStop(0.5, thick ? 'rgba(160,220,250,0.95)' : 'rgba(150,215,245,0.75)');
  g.addColorStop(1, thick ? 'rgba(110,190,240,0.95)' : 'rgba(110,185,235,0.7)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = (thick ? 5 : 3.5) * k;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  if (thick) {
    roundRectPath(ctx, p + 8 * k, p + 8 * k, size - 2 * p - 16 * k, size - 2 * p - 16 * k, 10 * k);
    ctx.lineWidth = 2.5 * k;
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.stroke();
  }
  // frost streaks
  ctx.save();
  roundRectPath(ctx, p, p, size - 2 * p, size - 2 * p, 16 * k);
  ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 3 * k;
  for (const [x0, y0, len] of [
    [10, 30, 26],
    [70, 12, 20],
    [80, 76, 22],
    [16, 84, 16],
  ]) {
    ctx.beginPath();
    ctx.moveTo(x0 * k, y0 * k);
    ctx.lineTo((x0 + len) * k, (y0 - len) * k);
    ctx.stroke();
  }
  ctx.restore();
  // snowflakes in the corners, where the piece on top doesn't cover them
  snowflake(ctx, 15 * k, 15 * k, 7 * k, thick ? '#3f8fd6' : '#5aa6e0', 2.2 * k);
  snowflake(ctx, size - 15 * k, size - 15 * k, 7 * k, thick ? '#3f8fd6' : '#5aa6e0', 2.2 * k);
  return canvas;
}

/** A block of ice around a piece, drawn over the tile (size = the tile texture size). */
export function drawFrozen(size: number, layers: number): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(size, size);
  const k = size / 128;
  const thick = layers >= 2;
  const x = 8 * k;
  const w = size - 16 * k;
  roundRectPath(ctx, x, x, w, w, 24 * k);
  const g = ctx.createLinearGradient(0, x, 0, x + w);
  g.addColorStop(0, thick ? 'rgba(235,250,255,0.72)' : 'rgba(225,247,255,0.5)');
  g.addColorStop(1, thick ? 'rgba(120,200,250,0.62)' : 'rgba(130,205,250,0.42)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = (thick ? 7 : 5) * k;
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.stroke();
  // gloss
  ctx.save();
  roundRectPath(ctx, x, x, w, w, 24 * k);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.beginPath();
  ctx.moveTo(x, x + w * 0.42);
  ctx.lineTo(x + w * 0.42, x);
  ctx.lineTo(x + w * 0.6, x);
  ctx.lineTo(x, x + w * 0.6);
  ctx.closePath();
  ctx.fill();
  if (!thick) {
    // already cracked once
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 3 * k;
    ctx.beginPath();
    ctx.moveTo(x + w * 0.62, x + w * 0.05);
    ctx.lineTo(x + w * 0.5, x + w * 0.3);
    ctx.lineTo(x + w * 0.66, x + w * 0.42);
    ctx.lineTo(x + w * 0.55, x + w * 0.62);
    ctx.moveTo(x + w * 0.5, x + w * 0.3);
    ctx.lineTo(x + w * 0.32, x + w * 0.36);
    ctx.stroke();
  }
  ctx.restore();
  if (thick) {
    roundRectPath(ctx, x + 9 * k, x + 9 * k, w - 18 * k, w - 18 * k, 16 * k);
    ctx.lineWidth = 3 * k;
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(size - 24 * k, size - 24 * k, 15 * k, 0, TAU);
  ctx.fillStyle = '#e8f7ff';
  ctx.fill();
  ctx.lineWidth = 2.5 * k;
  ctx.strokeStyle = '#3f8fd6';
  ctx.stroke();
  snowflake(ctx, size - 24 * k, size - 24 * k, 9 * k, '#3f8fd6', 2.4 * k);
  return canvas;
}

export type StoneLook = 'stone' | 'hard' | 'cracked';

/** The stone's picture for its hits left: a hard stone (2 hits), cracked once, or a plain stone (1 hit). */
export const stoneLook = (hp: number, maxHp: number): StoneLook => (hp >= 2 ? 'hard' : maxHp >= 2 ? 'cracked' : 'stone');

/** A boulder filling a cell (size = the tile texture size). */
export function drawStone(size: number, look: StoneLook): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(size, size);
  const k = size / 128;
  const hard = look !== 'stone';
  const base = hard ? '#6f7b8f' : '#a39383';
  const pts = [
    [16, 62],
    [26, 28],
    [58, 12],
    [96, 20],
    [114, 50],
    [112, 90],
    [86, 114],
    [40, 116],
    [14, 94],
  ].map(([px, py]) => ({ x: px * k, y: py * k }));
  const path = (): void => {
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
  };
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 8 * k;
  ctx.shadowOffsetY = 5 * k;
  path();
  ctx.fillStyle = darken(base, 0.35);
  ctx.fill();
  ctx.restore();
  path();
  const g = ctx.createLinearGradient(0, 10 * k, 0, 118 * k);
  g.addColorStop(0, lighten(base, 0.35));
  g.addColorStop(0.55, base);
  g.addColorStop(1, darken(base, 0.3));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4 * k;
  ctx.strokeStyle = darken(base, 0.55);
  ctx.stroke();
  // facets and speckles
  ctx.save();
  path();
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.beginPath();
  ctx.moveTo(26 * k, 28 * k);
  ctx.lineTo(58 * k, 12 * k);
  ctx.lineTo(70 * k, 40 * k);
  ctx.lineTo(34 * k, 52 * k);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.beginPath();
  ctx.moveTo(112 * k, 90 * k);
  ctx.lineTo(86 * k, 114 * k);
  ctx.lineTo(70 * k, 84 * k);
  ctx.closePath();
  ctx.fill();
  for (const [sx, sy, sr] of [
    [44, 80, 4],
    [80, 58, 3],
    [92, 92, 5],
    [60, 98, 3],
    [30, 66, 3],
  ]) {
    ctx.beginPath();
    ctx.arc(sx * k, sy * k, sr * k, 0, TAU);
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fill();
  }
  if (hard) {
    // iron bands: this one takes two hits
    ctx.strokeStyle = 'rgba(30,38,52,0.55)';
    ctx.lineWidth = 7 * k;
    ctx.beginPath();
    ctx.moveTo(10 * k, 74 * k);
    ctx.quadraticCurveTo(64 * k, 60 * k, 118 * k, 70 * k);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(210,220,235,0.5)';
    ctx.lineWidth = 2 * k;
    ctx.stroke();
  }
  if (look === 'cracked') {
    ctx.strokeStyle = '#1f2633';
    ctx.lineWidth = 4 * k;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(60 * k, 14 * k);
    ctx.lineTo(52 * k, 44 * k);
    ctx.lineTo(70 * k, 60 * k);
    ctx.lineTo(58 * k, 88 * k);
    ctx.lineTo(66 * k, 114 * k);
    ctx.moveTo(52 * k, 44 * k);
    ctx.lineTo(30 * k, 54 * k);
    ctx.moveTo(70 * k, 60 * k);
    ctx.lineTo(98 * k, 70 * k);
    ctx.stroke();
  }
  ctx.restore();
  return canvas;
}

const DEFENDER_SKINS = ['#f2c9a5', '#d9a273', '#8d5634', '#eec09a', '#b97b4b', '#5e3721'];

/**
 * The team bus, parked across `cells` cells of a row (width = cells x cell, height = cell). Each defender
 * still on board looks out of a window; knocked-off ones leave an empty seat.
 */
export function drawBus(cell: number, cells: number, maxHp: number, hp: number): HTMLCanvasElement {
  const W = cell * cells;
  const H = cell;
  const { canvas, ctx } = makeCanvas(W, H);
  const k = cell / 108;
  const x0 = 4 * k;
  const x1 = W - 4 * k;
  const top = 6 * k;
  const bottom = H - 16 * k;
  // shadow
  ctx.beginPath();
  ctx.ellipse(W / 2, H - 6 * k, W * 0.46, 8 * k, 0, 0, TAU);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fill();
  // body
  roundRectPath(ctx, x0, top, x1 - x0, bottom - top, 20 * k);
  const body = ctx.createLinearGradient(0, top, 0, bottom);
  body.addColorStop(0, '#ffe066');
  body.addColorStop(0.6, '#ffc21a');
  body.addColorStop(1, '#e08e00');
  ctx.fillStyle = body;
  ctx.fill();
  ctx.lineWidth = 4 * k;
  ctx.strokeStyle = '#8a4b00';
  ctx.stroke();
  // windscreen at the front (right)
  roundRectPath(ctx, x1 - 44 * k, top + 9 * k, 34 * k, 48 * k, 9 * k);
  ctx.fillStyle = '#1e3a5f';
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(x1 - 37 * k, top + 13 * k, 7 * k, 38 * k);
  // windows with defenders
  const n = Math.max(3, maxHp);
  const wx0 = x0 + 12 * k;
  const wx1 = x1 - 52 * k;
  const gap = 5 * k;
  const ww = (wx1 - wx0 - gap * (n - 1)) / n;
  const wy = top + 9 * k;
  const wh = 44 * k;
  for (let i = 0; i < n; i++) {
    const wx = wx0 + i * (ww + gap);
    roundRectPath(ctx, wx, wy, ww, wh, 7 * k);
    ctx.fillStyle = '#2c4f7c';
    ctx.fill();
    // Defenders fill the seats from the front of the bus.
    const seat = n - 1 - i;
    if (seat < hp) {
      ctx.save();
      roundRectPath(ctx, wx, wy, ww, wh, 7 * k);
      ctx.clip();
      const cx = wx + ww / 2;
      const hr = Math.min(ww * 0.38, 13 * k);
      ctx.fillStyle = '#d7263d';
      ctx.beginPath();
      ctx.ellipse(cx, wy + wh, ww * 0.5, hr * 1.2, 0, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, wy + wh * 0.5, hr, 0, TAU);
      ctx.fillStyle = DEFENDER_SKINS[i % DEFENDER_SKINS.length];
      ctx.fill();
      ctx.fillStyle = '#2b1d14';
      ctx.beginPath();
      ctx.arc(cx, wy + wh * 0.5 - hr * 0.25, hr, Math.PI, TAU);
      ctx.fill();
      ctx.fillStyle = '#111111';
      ctx.fillRect(cx - hr * 0.5, wy + wh * 0.53, hr * 0.26, hr * 0.26);
      ctx.fillRect(cx + hr * 0.24, wy + wh * 0.53, hr * 0.26, hr * 0.26);
      ctx.restore();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fillRect(wx + 3 * k, wy + 3 * k, ww * 0.22, wh - 6 * k);
  }
  // stripe and lettering
  ctx.fillStyle = '#16264d';
  ctx.fillRect(x0 + 2 * k, top + 59 * k, x1 - x0 - 4 * k, 15 * k);
  ctx.fillStyle = '#ffffff';
  ctx.font = `${Math.round(13 * k)}px ${FONT_DISPLAY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(t('DEFENCE ONLY'), (x0 + x1 - 44 * k) / 2, top + 67 * k);
  // headlight and wheels
  ctx.fillStyle = '#fff6c2';
  ctx.beginPath();
  ctx.arc(x1 - 9 * k, bottom - 7 * k, 5 * k, 0, TAU);
  ctx.fill();
  for (const wxc of [x0 + 48 * k, x1 - 60 * k]) {
    ctx.beginPath();
    ctx.arc(wxc, bottom, 13 * k, 0, TAU);
    ctx.fillStyle = '#1b1b1b';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(wxc, bottom, 5.5 * k, 0, TAU);
    ctx.fillStyle = '#c9d3ea';
    ctx.fill();
  }
  // defenders left, on a badge
  const bx = x0 + 15 * k;
  const by = top + 6 * k;
  ctx.beginPath();
  ctx.arc(bx, by, 15 * k, 0, TAU);
  ctx.fillStyle = '#ff4d5a';
  ctx.fill();
  ctx.lineWidth = 3 * k;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = `${Math.round(19 * k)}px ${FONT_DISPLAY}`;
  ctx.fillText(num(hp), bx, by + 1 * k);
  return canvas;
}

/** Goal icons for the HUD, `size` square. */
export function drawObstacleIcon(type: 'ice' | 'frozen' | 'stone' | 'bus', size: number): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(size, size);
  if (type === 'ice') ctx.drawImage(drawIce(size * 0.86, 2), size * 0.07, size * 0.07);
  else if (type === 'stone') ctx.drawImage(drawStone(size, 'hard'), 0, 0);
  else if (type === 'frozen') {
    ctx.beginPath();
    ctx.arc(size / 2, size * 0.5, size * 0.3, 0, TAU);
    ctx.fillStyle = '#eec09a';
    ctx.fill();
    ctx.fillStyle = '#3b2416';
    ctx.beginPath();
    ctx.arc(size / 2, size * 0.45, size * 0.3, Math.PI, TAU);
    ctx.fill();
    ctx.drawImage(drawFrozen(size, 2), 0, 0);
  } else {
    const bus = drawBus(size * 0.5, 2, 3, 3);
    ctx.drawImage(bus, (size - bus.width) / 2, (size - bus.height) / 2);
  }
  return canvas;
}

/** A defender's head, for the ones knocked off the bus. */
export function drawDefenderHead(size: number): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(size, size);
  const c = size / 2;
  const r = size * 0.34;
  ctx.fillStyle = '#d7263d';
  ctx.beginPath();
  ctx.ellipse(c, size * 0.98, r * 1.3, r * 0.75, 0, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(c, c, r, 0, TAU);
  ctx.fillStyle = '#e8b48c';
  ctx.fill();
  ctx.lineWidth = size * 0.05;
  ctx.strokeStyle = '#7a4a2a';
  ctx.stroke();
  ctx.fillStyle = '#2b1d14';
  ctx.beginPath();
  ctx.arc(c, c - r * 0.2, r, Math.PI * 1.05, Math.PI * 1.95);
  ctx.fill();
  // dizzy eyes: they've just been knocked off
  ctx.strokeStyle = '#2b1d14';
  ctx.lineWidth = size * 0.04;
  for (const s of [-1, 1]) {
    const ex = c + s * r * 0.38;
    const ey = c + r * 0.05;
    ctx.beginPath();
    ctx.moveTo(ex - r * 0.14, ey - r * 0.14);
    ctx.lineTo(ex + r * 0.14, ey + r * 0.14);
    ctx.moveTo(ex + r * 0.14, ey - r * 0.14);
    ctx.lineTo(ex - r * 0.14, ey + r * 0.14);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(c, c + r * 0.5, r * 0.16, 0, TAU);
  ctx.stroke();
  return canvas;
}
