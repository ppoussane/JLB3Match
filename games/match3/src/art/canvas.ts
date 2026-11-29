/** Canvas 2D helpers used to draw all placeholder art at startup. */

export const TAU = Math.PI * 2;

export interface Pt {
  x: number;
  y: number;
}

export function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w);
  canvas.height = Math.ceil(h);
  const ctx = canvas.getContext('2d')!;
  return { canvas, ctx };
}

export function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.replace(/./g, (x) => x + x);
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
}

export function mix(a: string, b: string, t: number): string {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return rgbToHex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t);
}

export const lighten = (hex: string, t: number): string => mix(hex, '#ffffff', t);
export const darken = (hex: string, t: number): string => mix(hex, '#000000', t);
export const hexNum = (hex: string): number => parseInt(hex.replace('#', ''), 16);

export function rgba(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

/** Perceived brightness 0..1, used to pick readable text colours. */
export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

export function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Polygon with rounded corners (adds to the current path). */
export function roundedPoly(ctx: CanvasRenderingContext2D, pts: Pt[], r: number): void {
  const n = pts.length;
  const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const start = mid(pts[n - 1], pts[0]);
  ctx.moveTo(start.x, start.y);
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const q = mid(p, pts[(i + 1) % n]);
    ctx.arcTo(p.x, p.y, q.x, q.y, r);
  }
  ctx.closePath();
}

export function regularPoints(cx: number, cy: number, r: number, n: number, rot: number): Pt[] {
  return Array.from({ length: n }, (_, k) => {
    const a = rot + (k * TAU) / n;
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
  });
}

export function starPoints(cx: number, cy: number, outer: number, inner: number, n: number, rot = -Math.PI / 2): Pt[] {
  const pts: Pt[] = [];
  for (let k = 0; k < n * 2; k++) {
    const r = k % 2 === 0 ? outer : inner;
    const a = rot + (k * Math.PI) / n;
    pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return pts;
}

export function starPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, outer: number, inner: number, round = 0): void {
  ctx.beginPath();
  roundedPoly(ctx, starPoints(cx, cy, outer, inner, 5), round);
}

export interface BallStyle {
  base: string;
  shade: string;
  patch: string;
  seam: string;
  outline: string;
}

export const WHITE_BALL: BallStyle = { base: '#ffffff', shade: '#b9c2cf', patch: '#1d2330', seam: '#5b6577', outline: '#1d2330' };
export const GOLD_BALL: BallStyle = { base: '#ffe27a', shade: '#c17d00', patch: '#9a5a00', seam: '#b77600', outline: '#6b3d00' };

/** A classic black-and-white football seen from one pentagon. */
export function drawFootball(ctx: CanvasRenderingContext2D, cx: number, cy: number, R: number, s: BallStyle): void {
  ctx.save();
  const body = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R * 1.05);
  body.addColorStop(0, lighten(s.base, 0.5));
  body.addColorStop(0.55, s.base);
  body.addColorStop(1, s.shade);
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, TAU);
  ctx.fillStyle = body;
  ctx.fill();
  ctx.clip();

  const pent = (px: number, py: number, r: number, rot: number): Pt[] => regularPoints(px, py, r, 5, rot);
  const center = pent(cx, cy, R * 0.33, -Math.PI / 2);
  const outers: Pt[][] = [];
  for (let k = 0; k < 5; k++) {
    const a = -Math.PI / 2 + (k * TAU) / 5;
    outers.push(pent(cx + Math.cos(a) * R * 0.98, cy + Math.sin(a) * R * 0.98, R * 0.3, a + Math.PI));
  }
  ctx.strokeStyle = s.seam;
  ctx.lineWidth = Math.max(1.2, R * 0.045);
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let k = 0; k < 5; k++) {
    ctx.moveTo(center[k].x, center[k].y);
    ctx.lineTo(outers[k][0].x, outers[k][0].y);
    const a = outers[k][4];
    const b = outers[(k + 1) % 5][1];
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  }
  ctx.stroke();

  ctx.fillStyle = s.patch;
  for (const poly of [center, ...outers]) {
    ctx.beginPath();
    roundedPoly(ctx, poly, R * 0.05);
    ctx.fill();
  }

  // shading and highlight over the patches
  const shade = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.35, R * 0.2, cx, cy, R * 1.05);
  shade.addColorStop(0, 'rgba(255,255,255,0)');
  shade.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = shade;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
  ctx.beginPath();
  ctx.ellipse(cx - R * 0.3, cy - R * 0.45, R * 0.42, R * 0.22, -0.5, 0, TAU);
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, TAU);
  ctx.strokeStyle = s.outline;
  ctx.lineWidth = Math.max(2, R * 0.07);
  ctx.stroke();
}
