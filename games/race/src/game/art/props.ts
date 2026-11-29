import Phaser from 'phaser';
import { mulberry32 } from '../world/rng';
import { meterTexture } from './textures';

// Scenery for the themes: city, seaside, desert, jungle and sky props.
// Drawn in meters with (0, 0) at the point that stands on the ground.

const TAU = Math.PI * 2;

/** How each prop sits in the world. */
export const PROP_INFO: Record<string, { sink: number; float?: [number, number]; steep?: boolean; scale?: [number, number] }> = {
  tree: { sink: 0.22 },
  tree2: { sink: 0.22 },
  pine: { sink: 0.22 },
  bush: { sink: 0.18, steep: true },
  rock: { sink: 0.1, steep: true },
  lamp: { sink: 0.15, scale: [0.95, 1.05] },
  building: { sink: 0.3, scale: [0.9, 1.15] },
  building2: { sink: 0.3, scale: [0.9, 1.15] },
  cone: { sink: 0.05, steep: true, scale: [0.9, 1.1] },
  hydrant: { sink: 0.05, scale: [0.9, 1.1] },
  palm: { sink: 0.2 },
  umbrella: { sink: 0.25 },
  lifeguard: { sink: 0.2, scale: [0.95, 1.05] },
  surfboard: { sink: 0.35, steep: true, scale: [0.9, 1.1] },
  datepalm: { sink: 0.2 },
  sandhouse: { sink: 0.3, scale: [0.9, 1.1] },
  jtree: { sink: 0.25 },
  fern: { sink: 0.15, steep: true },
  mossrock: { sink: 0.12, steep: true },
  puff: { sink: 0.25, steep: true },
  island: { sink: 0, float: [2.6, 4.4] },
  balloon: { sink: 0, float: [5.5, 8] },
  crystal: { sink: 0.12, steep: true },
};

function disc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
}

/** A leaf from (bx, by) pointing at `angle`, drooping under its own weight. */
function leaf(ctx: CanvasRenderingContext2D, bx: number, by: number, angle: number, len: number, width: number, fill: string, rib: string): void {
  const tx = bx + Math.cos(angle) * len;
  const ty = by + Math.sin(angle) * len + Math.abs(Math.cos(angle)) * len * 0.35;
  const mx = (bx + tx) / 2;
  const my = (by + ty) / 2 - len * 0.12;
  const nx = -(ty - by) / len;
  const ny = (tx - bx) / len;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.quadraticCurveTo(mx + nx * width, my + ny * width, tx, ty);
  ctx.quadraticCurveTo(mx - nx * width, my - ny * width, bx, by);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.quadraticCurveTo(mx, my, tx, ty);
  ctx.strokeStyle = rib;
  ctx.lineWidth = 0.03;
  ctx.stroke();
}

// ------------------------------------------------------------------ city

function drawLamp(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#2b2f3a';
  ctx.beginPath();
  ctx.roundRect(-0.14, -0.38, 0.28, 0.43, 0.04);
  ctx.fill();
  ctx.fillStyle = '#3a3f4c';
  ctx.fillRect(-0.05, -4.1, 0.1, 3.8);
  ctx.strokeStyle = '#3a3f4c';
  ctx.lineWidth = 0.08;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -4.05);
  ctx.quadraticCurveTo(0.05, -4.36, 0.5, -4.31);
  ctx.lineTo(0.75, -4.29);
  ctx.stroke();
  const g = ctx.createRadialGradient(0.77, -4.18, 0, 0.77, -4.18, 0.5);
  g.addColorStop(0, 'rgba(255, 236, 170, 0.8)');
  g.addColorStop(1, 'rgba(255, 236, 170, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0.27, -4.68, 1.0, 1.0);
  ctx.fillStyle = '#2b2f3a';
  ctx.beginPath();
  ctx.roundRect(0.55, -4.35, 0.44, 0.11, 0.04);
  ctx.fill();
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath();
  ctx.roundRect(0.6, -4.26, 0.34, 0.06, 0.03);
  ctx.fill();
}

function drawBuilding(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  body: string,
  lit: string[],
  seed: number,
  roof: 'antenna' | 'tank',
  sign?: string,
): void {
  const rand = mulberry32(seed);
  const x0 = -w / 2;
  const g = ctx.createLinearGradient(0, -h, 0, 0);
  g.addColorStop(0, body);
  g.addColorStop(1, '#14172c');
  ctx.fillStyle = g;
  ctx.fillRect(x0, -h, w, h + 0.05);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
  ctx.fillRect(w / 2 - 0.28, -h, 0.28, h);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.fillRect(x0, -h, w, 0.12);

  const cols = Math.max(2, Math.floor((w - 0.5) / 0.62));
  const rows = Math.max(2, Math.floor((h - 1.5) / 0.78));
  const cw = (w - 0.5) / cols;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = x0 + 0.25 + c * cw + (cw - 0.34) / 2;
      const y = -h + 0.45 + r * 0.78;
      const on = rand() < 0.45;
      ctx.fillStyle = on ? lit[Math.floor(rand() * lit.length)] : 'rgba(8, 10, 28, 0.7)';
      ctx.fillRect(x, y, 0.34, 0.44);
    }
  }

  ctx.fillStyle = '#0b0e1f';
  ctx.fillRect(-0.36, -1.05, 0.72, 1.05);
  ctx.fillStyle = 'rgba(255, 220, 140, 0.65)';
  ctx.fillRect(-0.3, -1.0, 0.6, 0.12);

  if (roof === 'antenna') {
    ctx.strokeStyle = '#3d4266';
    ctx.lineWidth = 0.06;
    ctx.beginPath();
    ctx.moveTo(w * 0.2, -h);
    ctx.lineTo(w * 0.2, -h - 1.1);
    ctx.stroke();
    disc(ctx, w * 0.2, -h - 1.12, 0.07, '#ff5a5a');
  } else {
    ctx.fillStyle = '#3d4266';
    ctx.fillRect(-w * 0.3 - 0.04, -h - 0.35, 0.06, 0.35);
    ctx.fillRect(-w * 0.3 + 0.62, -h - 0.35, 0.06, 0.35);
    ctx.beginPath();
    ctx.roundRect(-w * 0.3 - 0.1, -h - 1.05, 0.88, 0.75, 0.12);
    ctx.fill();
  }

  if (sign) {
    const sx = x0 + 0.08;
    ctx.save();
    ctx.shadowColor = sign;
    ctx.shadowBlur = 0.3 * ctx.getTransform().a; // shadow blur ignores the canvas scale
    ctx.fillStyle = sign;
    ctx.beginPath();
    ctx.roundRect(sx, -h + 1.0, 0.32, 2.2, 0.08);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    for (let i = 0; i < 4; i++) ctx.fillRect(sx + 0.1, -h + 1.25 + i * 0.5, 0.12, 0.28);
  }
}

function drawCone(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#22252b';
  ctx.beginPath();
  ctx.roundRect(-0.28, -0.07, 0.56, 0.08, 0.02);
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-0.2, -0.06);
  ctx.lineTo(-0.05, -0.7);
  ctx.lineTo(0.05, -0.7);
  ctx.lineTo(0.2, -0.06);
  ctx.closePath();
  ctx.fillStyle = '#ff7a1a';
  ctx.fill();
  ctx.clip();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-0.3, -0.32, 0.6, 0.08);
  ctx.fillRect(-0.3, -0.52, 0.6, 0.06);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
  ctx.fillRect(0.02, -0.75, 0.3, 0.75);
  ctx.restore();
}

function drawHydrant(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#9b2a1f';
  ctx.fillRect(-0.18, -0.08, 0.36, 0.09);
  ctx.beginPath();
  ctx.roundRect(-0.13, -0.55, 0.26, 0.5, 0.05);
  ctx.fillStyle = '#e2402e';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, -0.55, 0.13, Math.PI, 0);
  ctx.fill();
  ctx.fillRect(-0.21, -0.4, 0.42, 0.1);
  disc(ctx, 0, -0.7, 0.04, '#c4352a');
  ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
  ctx.fillRect(-0.09, -0.5, 0.04, 0.38);
}

// --------------------------------------------------------------- seaside

function drawPalm(ctx: CanvasRenderingContext2D, lean: number, height: number, leafColor: string, dates: boolean): void {
  ctx.lineCap = 'round';
  const p = (t: number) => ({
    x: 2 * (1 - t) * t * 0.1 + t * t * lean,
    y: 2 * (1 - t) * t * (-height * 0.6) + t * t * -height,
  });
  // Trunk
  ctx.strokeStyle = dates ? '#9a7348' : '#a87b4a';
  ctx.lineWidth = dates ? 0.3 : 0.24;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(0.1, -height * 0.6, lean, -height);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(80, 52, 28, 0.6)';
  ctx.lineWidth = 0.035;
  for (let t = 0.06; t < 0.97; t += dates ? 0.05 : 0.07) {
    const a = p(t);
    ctx.beginPath();
    ctx.moveTo(a.x - 0.13, a.y + (dates ? 0.05 : 0));
    ctx.lineTo(a.x + 0.13, a.y - (dates ? 0.05 : 0));
    ctx.stroke();
  }
  // Crown
  const top = p(1);
  if (dates) {
    for (const [x, y] of [
      [-0.12, 0.2],
      [0.14, 0.22],
      [0.0, 0.3],
    ]) {
      disc(ctx, top.x + x, top.y + y, 0.13, '#d9822b');
      disc(ctx, top.x + x - 0.04, top.y + y - 0.04, 0.05, '#f2a64a');
    }
  }
  const angles = dates
    ? [-2.9, -2.5, -2.1, -1.75, -1.4, -1.05, -0.7, -0.3, 0.1]
    : [-2.75, -2.25, -1.8, -1.35, -0.9, -0.45, 0.05];
  const dark = dates ? '#4d7a32' : '#2f7d3a';
  for (const a of angles) leaf(ctx, top.x, top.y, a + Math.PI * 0.05, dates ? 1.35 : 1.6, 0.26, dark, 'rgba(0,0,0,0.25)');
  for (const a of angles.filter((_, i) => i % 2 === 1)) leaf(ctx, top.x, top.y - 0.05, a, dates ? 1.2 : 1.4, 0.22, leafColor, 'rgba(0,0,0,0.2)');
  if (!dates) {
    disc(ctx, top.x - 0.1, top.y + 0.12, 0.11, '#6b4a22');
    disc(ctx, top.x + 0.1, top.y + 0.14, 0.11, '#5c3f1c');
    disc(ctx, top.x, top.y + 0.22, 0.11, '#6b4a22');
  }
}

function drawUmbrella(ctx: CanvasRenderingContext2D): void {
  ctx.strokeStyle = '#e8e2d4';
  ctx.lineWidth = 0.06;
  ctx.beginPath();
  ctx.moveTo(0, 0.1);
  ctx.lineTo(0.18, -2.1);
  ctx.stroke();
  const cx = 0.18;
  const cy = -2.05;
  const r = 1.15;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(0.08);
  const stripes = 6;
  for (let i = 0; i < stripes; i++) {
    const a0 = Math.PI + (i / stripes) * Math.PI;
    const a1 = Math.PI + ((i + 1) / stripes) * Math.PI;
    ctx.beginPath();
    ctx.moveTo(0, -0.35);
    ctx.lineTo(Math.cos(a0) * r, Math.sin(a0) * r * 0.45);
    ctx.quadraticCurveTo(Math.cos((a0 + a1) / 2) * r * 1.02, Math.sin((a0 + a1) / 2) * r * 0.45 + 0.12, Math.cos(a1) * r, Math.sin(a1) * r * 0.45);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? '#ff5a5a' : '#ffffff';
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(120, 30, 30, 0.5)';
  ctx.lineWidth = 0.025;
  ctx.beginPath();
  ctx.moveTo(-r, 0);
  ctx.lineTo(r, 0);
  ctx.stroke();
  disc(ctx, 0, -0.38, 0.06, '#e8e2d4');
  ctx.restore();
}

function drawLifeguard(ctx: CanvasRenderingContext2D): void {
  ctx.strokeStyle = '#c99a62';
  ctx.lineWidth = 0.1;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-0.75, 0.05);
  ctx.lineTo(-0.5, -1.8);
  ctx.moveTo(0.75, 0.05);
  ctx.lineTo(0.5, -1.8);
  ctx.moveTo(-0.62, -0.9);
  ctx.lineTo(0.62, -0.9);
  ctx.stroke();
  // ladder
  ctx.strokeStyle = '#b5864f';
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.moveTo(0.9, 0.05);
  ctx.lineTo(0.62, -1.8);
  ctx.moveTo(1.15, 0.05);
  ctx.lineTo(0.85, -1.8);
  for (let i = 1; i < 6; i++) {
    const t = i / 6;
    ctx.moveTo(0.9 - 0.28 * t, 0.05 - 1.85 * t);
    ctx.lineTo(1.15 - 0.3 * t, 0.05 - 1.85 * t);
  }
  ctx.stroke();
  // platform and hut
  ctx.fillStyle = '#a87b4a';
  ctx.fillRect(-0.85, -1.92, 1.7, 0.14);
  ctx.fillStyle = '#ffd23f';
  ctx.fillRect(-0.62, -2.85, 1.24, 0.95);
  ctx.fillStyle = '#4a9be0';
  ctx.fillRect(-0.42, -2.65, 0.84, 0.42);
  ctx.fillStyle = '#ff6b4a';
  ctx.beginPath();
  ctx.moveTo(-0.85, -2.82);
  ctx.lineTo(0, -3.25);
  ctx.lineTo(0.85, -2.82);
  ctx.closePath();
  ctx.fill();
  // flag
  ctx.strokeStyle = '#e8e2d4';
  ctx.lineWidth = 0.035;
  ctx.beginPath();
  ctx.moveTo(0, -3.25);
  ctx.lineTo(0, -3.85);
  ctx.stroke();
  ctx.fillStyle = '#ff9f1a';
  ctx.beginPath();
  ctx.moveTo(0.02, -3.84);
  ctx.lineTo(0.5, -3.7);
  ctx.lineTo(0.02, -3.56);
  ctx.closePath();
  ctx.fill();
}

function drawSurfboard(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.rotate(0.08);
  ctx.beginPath();
  ctx.ellipse(0, -1.0, 0.26, 1.05, 0, 0, TAU);
  ctx.fillStyle = '#4fc3f7';
  ctx.fill();
  ctx.lineWidth = 0.03;
  ctx.strokeStyle = '#1b6f99';
  ctx.stroke();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-0.04, -2.1, 0.08, 2.2);
  ctx.fillStyle = '#ff7a45';
  ctx.fillRect(-0.3, -1.45, 0.6, 0.1);
  ctx.restore();
  ctx.restore();
}

// ---------------------------------------------------------------- desert

function drawSandHouse(ctx: CanvasRenderingContext2D): void {
  const w = 4.2;
  const h = 3.6;
  const g = ctx.createLinearGradient(0, -h, 0, 0);
  g.addColorStop(0, '#f2dcb0');
  g.addColorStop(1, '#ddbf8a');
  ctx.fillStyle = g;
  ctx.fillRect(-w / 2, -h, w, h + 0.05);
  ctx.fillStyle = 'rgba(120, 80, 40, 0.15)';
  ctx.fillRect(w / 2 - 0.3, -h, 0.3, h);
  // parapet
  ctx.fillStyle = '#e8cf9f';
  for (let x = -w / 2; x < w / 2 - 0.1; x += 0.5) ctx.fillRect(x, -h - 0.25, 0.3, 0.27);
  // wind tower
  ctx.fillStyle = '#e4c896';
  ctx.fillRect(w / 2 - 1.2, -h - 1.6, 0.8, 1.6);
  ctx.fillStyle = '#6b4a2c';
  for (let i = 0; i < 3; i++) ctx.fillRect(w / 2 - 1.12 + i * 0.25, -h - 1.45, 0.12, 0.6);
  // dome
  ctx.beginPath();
  ctx.arc(-0.9, -h, 0.75, Math.PI, 0);
  ctx.fillStyle = '#f7ead0';
  ctx.fill();
  ctx.strokeStyle = 'rgba(120, 80, 40, 0.3)';
  ctx.lineWidth = 0.03;
  ctx.stroke();
  // arched windows and door
  ctx.fillStyle = '#5b3d24';
  for (const x of [-1.5, -0.4, 0.7]) {
    ctx.beginPath();
    ctx.moveTo(x, -1.6);
    ctx.lineTo(x, -2.5);
    ctx.arc(x + 0.25, -2.5, 0.25, Math.PI, 0);
    ctx.lineTo(x + 0.5, -1.6);
    ctx.closePath();
    ctx.fill();
  }
  ctx.beginPath();
  ctx.moveTo(1.3, 0.05);
  ctx.lineTo(1.3, -1.1);
  ctx.arc(1.65, -1.1, 0.35, Math.PI, 0);
  ctx.lineTo(2.0, 0.05);
  ctx.closePath();
  ctx.fillStyle = '#8a5a32';
  ctx.fill();
}

// ---------------------------------------------------------------- jungle

function drawJungleTree(ctx: CanvasRenderingContext2D): void {
  // Trunk with buttress roots
  ctx.fillStyle = '#6b4a30';
  ctx.beginPath();
  ctx.moveTo(-0.7, 0.05);
  ctx.quadraticCurveTo(-0.2, -0.3, -0.16, -1.2);
  ctx.lineTo(-0.12, -4.4);
  ctx.lineTo(0.12, -4.4);
  ctx.lineTo(0.16, -1.2);
  ctx.quadraticCurveTo(0.2, -0.3, 0.75, 0.05);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
  ctx.fillRect(0.02, -4.4, 0.1, 4.3);
  // Canopy
  const blobs: [number, number, number][] = [
    [-1.5, -4.5, 0.9],
    [-0.5, -5.1, 1.1],
    [0.7, -5.0, 1.05],
    [1.6, -4.5, 0.85],
    [0.1, -4.4, 0.9],
  ];
  for (const [x, y, r] of blobs) disc(ctx, x, y, r, '#1f5a2c');
  for (const [x, y, r] of blobs) disc(ctx, x - r * 0.1, y - r * 0.15, r * 0.82, '#2f7a3a');
  for (const [x, y, r] of blobs) disc(ctx, x - r * 0.3, y - r * 0.38, r * 0.35, '#4fa04a');
  // Vines
  ctx.strokeStyle = '#2f6b2a';
  ctx.lineWidth = 0.04;
  for (const [x, len] of [
    [-1.4, 1.6],
    [-0.6, 2.2],
    [0.9, 1.9],
    [1.5, 1.3],
  ]) {
    ctx.beginPath();
    ctx.moveTo(x, -4.0);
    ctx.quadraticCurveTo(x + 0.15, -4.0 + len / 2, x - 0.05, -4.0 + len);
    ctx.stroke();
    for (let t = 0.2; t < 1; t += 0.25) disc(ctx, x + 0.05, -4.0 + len * t, 0.06, '#4fa04a');
  }
}

function drawFern(ctx: CanvasRenderingContext2D): void {
  const fronds = [-2.6, -2.2, -1.85, -1.55, -1.25, -0.9, -0.55];
  for (const a of fronds) {
    const len = 1.0 + Math.sin(a * 3) * 0.15;
    const tx = Math.cos(a) * len;
    const ty = Math.sin(a) * len * 0.8 + Math.abs(Math.cos(a)) * 0.3;
    ctx.strokeStyle = '#2f7d34';
    ctx.lineWidth = 0.04;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(tx * 0.5, ty * 0.5 - 0.25, tx, ty);
    ctx.stroke();
    for (let t = 0.2; t < 1; t += 0.12) {
      const x = tx * t;
      const y = ty * t - 0.25 * 4 * t * (1 - t);
      const size = 0.16 * (1 - t * 0.7);
      leaf(ctx, x, y, a - 0.9, size, 0.05, '#3f9a45', 'rgba(0,0,0,0)');
      leaf(ctx, x, y, a + 0.9, size, 0.05, '#4fae4f', 'rgba(0,0,0,0)');
    }
  }
}

function drawMossRock(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(-0.7, 0.05);
  ctx.lineTo(-0.6, -0.36);
  ctx.lineTo(-0.25, -0.64);
  ctx.lineTo(0.2, -0.68);
  ctx.lineTo(0.58, -0.44);
  ctx.lineTo(0.72, 0.05);
  ctx.closePath();
  ctx.fillStyle = '#6f7a70';
  ctx.fill();
  ctx.save();
  ctx.clip();
  for (const [x, y, r] of [
    [-0.4, -0.55, 0.25],
    [0.0, -0.7, 0.3],
    [0.4, -0.55, 0.25],
  ]) {
    disc(ctx, x, y, r, '#4f9a45');
  }
  ctx.restore();
  ctx.lineWidth = 0.03;
  ctx.strokeStyle = '#3e4740';
  ctx.stroke();
}

// ------------------------------------------------------------------- sky

function drawPuff(ctx: CanvasRenderingContext2D, light: string, shade: string): void {
  const blobs: [number, number, number][] = [
    [-0.6, -0.35, 0.4],
    [-0.1, -0.6, 0.55],
    [0.5, -0.45, 0.45],
    [0.9, -0.25, 0.3],
  ];
  for (const [x, y, r] of blobs) disc(ctx, x, y + 0.06, r, shade);
  for (const [x, y, r] of blobs) disc(ctx, x, y, r, light);
}

function drawIsland(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(-1.2, -0.55);
  ctx.quadraticCurveTo(-0.6, 0.4, 0.05, 1.3);
  ctx.quadraticCurveTo(0.6, 0.35, 1.2, -0.55);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, -0.6, 0, 1.3);
  g.addColorStop(0, '#8b6aa8');
  g.addColorStop(1, '#5a4280');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, -0.58, 1.25, 0.24, 0, 0, TAU);
  ctx.fillStyle = '#9ccf6e';
  ctx.fill();
  // little tree and waterfall
  ctx.fillStyle = '#7a4f2e';
  ctx.fillRect(0.35, -1.3, 0.08, 0.7);
  disc(ctx, 0.39, -1.45, 0.32, '#5fae4f');
  disc(ctx, 0.3, -1.55, 0.18, '#86cf63');
  ctx.strokeStyle = 'rgba(190, 230, 255, 0.85)';
  ctx.lineWidth = 0.07;
  ctx.beginPath();
  ctx.moveTo(-0.5, -0.45);
  ctx.quadraticCurveTo(-0.62, 0.3, -0.55, 1.0);
  ctx.stroke();
}

function drawBalloon(ctx: CanvasRenderingContext2D): void {
  // Envelope
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, -0.6);
  ctx.bezierCurveTo(-1.2, -1.4, -0.95, -2.9, 0, -2.95);
  ctx.bezierCurveTo(0.95, -2.9, 1.2, -1.4, 0, -0.6);
  ctx.closePath();
  ctx.fillStyle = '#ff6b6b';
  ctx.fill();
  ctx.clip();
  const colors = ['#ffd166', '#4fc3f7', '#ffffff'];
  for (let i = -3; i <= 3; i++) {
    ctx.fillStyle = colors[(i + 3) % colors.length];
    ctx.beginPath();
    ctx.ellipse(i * 0.32, -1.8, 0.1, 1.4, 0, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  // Ropes and basket
  ctx.strokeStyle = '#6b4a2c';
  ctx.lineWidth = 0.025;
  ctx.beginPath();
  ctx.moveTo(-0.2, -0.7);
  ctx.lineTo(-0.18, -0.25);
  ctx.moveTo(0.2, -0.7);
  ctx.lineTo(0.18, -0.25);
  ctx.stroke();
  ctx.fillStyle = '#a8733f';
  ctx.beginPath();
  ctx.roundRect(-0.22, -0.28, 0.44, 0.28, 0.05);
  ctx.fill();
}

function drawCrystal(ctx: CanvasRenderingContext2D): void {
  const crystal = (x: number, h: number, w: number, tilt: number, fill: string) => {
    ctx.save();
    ctx.translate(x, 0.05);
    ctx.rotate(tilt);
    ctx.beginPath();
    ctx.moveTo(-w / 2, 0);
    ctx.lineTo(-w / 2, -h * 0.75);
    ctx.lineTo(0, -h);
    ctx.lineTo(w / 2, -h * 0.75);
    ctx.lineTo(w / 2, 0);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.beginPath();
    ctx.moveTo(-w / 2, -h * 0.75);
    ctx.lineTo(0, -h);
    ctx.lineTo(0, 0);
    ctx.lineTo(-w / 2, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
  crystal(-0.28, 0.75, 0.3, -0.3, '#b18cff');
  crystal(0.25, 0.65, 0.28, 0.32, '#7fdcff');
  crystal(0, 1.05, 0.36, 0, '#d4a8ff');
}

/** All scenery textures used by the themes. */
export function makePropTextures(scene: Phaser.Scene, s: number): void {
  meterTexture(scene, 'lamp', 1.7, 4.75, 0.42, 4.7, s, drawLamp);
  meterTexture(scene, 'building', 4.4, 8.9, 2.2, 8.8, s, (c) =>
    drawBuilding(c, 4.2, 7.6, '#2d3463', ['#ffd88a', '#fff0c4'], 3, 'antenna', '#ff4fd8'),
  );
  meterTexture(scene, 'building2', 3.6, 10.4, 1.8, 10.3, s, (c) =>
    drawBuilding(c, 3.4, 9.2, '#3b2f58', ['#ffe08a', '#9ff0ff'], 7, 'tank'),
  );
  meterTexture(scene, 'cone', 0.7, 0.85, 0.35, 0.8, s, drawCone);
  meterTexture(scene, 'hydrant', 0.6, 0.85, 0.3, 0.8, s, drawHydrant);
  meterTexture(scene, 'palm', 3.5, 6.2, 0.75, 6.1, s, (c) => drawPalm(c, 0.9, 4.4, '#4fae4f', false));
  meterTexture(scene, 'datepalm', 3.2, 5.6, 1.3, 5.5, s, (c) => drawPalm(c, 0.25, 4.0, '#6f9a3f', true));
  meterTexture(scene, 'umbrella', 2.7, 2.7, 1.2, 2.6, s, drawUmbrella);
  meterTexture(scene, 'lifeguard', 2.6, 4.0, 1.2, 3.9, s, drawLifeguard);
  meterTexture(scene, 'surfboard', 0.8, 2.25, 0.4, 2.15, s, drawSurfboard);
  meterTexture(scene, 'sandhouse', 4.6, 5.5, 2.3, 5.4, s, drawSandHouse);
  meterTexture(scene, 'jtree', 5.0, 6.4, 2.5, 6.3, s, drawJungleTree);
  meterTexture(scene, 'fern', 2.4, 1.3, 1.2, 1.2, s, drawFern);
  meterTexture(scene, 'mossrock', 1.6, 1.15, 0.8, 1.05, s, drawMossRock);
  meterTexture(scene, 'puff', 2.3, 1.3, 1.05, 1.2, s, (c) => drawPuff(c, '#ffffff', '#ead9f2'));
  meterTexture(scene, 'island', 2.7, 3.2, 1.35, 1.82, s, drawIsland);
  meterTexture(scene, 'balloon', 2.2, 3.1, 1.1, 3.05, s, drawBalloon);
  meterTexture(scene, 'crystal', 1.1, 1.2, 0.55, 1.12, s, drawCrystal);
}
