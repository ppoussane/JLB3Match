import type { CarBodyDef, Seg } from './carData';

// Pure Canvas 2D drawing for car bodies and wheels, in meters (no Phaser).
// Used both for the in-game textures and for the garage preview.

const TAU = Math.PI * 2;
type Pt = [number, number];

function trace(ctx: CanvasRenderingContext2D, segs: Seg[], close: boolean): void {
  ctx.beginPath();
  for (const s of segs) {
    if (s[0] === 'M') ctx.moveTo(s[1], s[2]);
    else if (s[0] === 'L') ctx.lineTo(s[1], s[2]);
    else ctx.quadraticCurveTo(s[1], s[2], s[3], s[4]);
  }
  if (close) ctx.closePath();
}

function poly(ctx: CanvasRenderingContext2D, pts: Pt[]): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
}

function box(pts: Pt[]) {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

function segPoints(segs: Seg[]): Pt[] {
  return segs.map((s) => (s[0] === 'Q' ? [s[3], s[4]] : [s[1], s[2]]));
}

function line(ctx: CanvasRenderingContext2D, [y, x0, x1]: [number, number, number], color: string, width: number): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x0, y);
  ctx.lineTo(x1, y);
  ctx.stroke();
}

function disc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
}

/** The painted body with its wheel arches cut out. Draw on its own canvas (arches use destination-out). */
export function drawBody(ctx: CanvasRenderingContext2D, def: CarBodyDef): void {
  const st = def.style;
  const { paint } = def;
  const outline = () => trace(ctx, st.outline, true);
  const ob = box(segPoints(st.outline));
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Paint
  outline();
  const g = ctx.createLinearGradient(0, ob.minY, 0, ob.maxY);
  g.addColorStop(0, paint.light);
  g.addColorStop(0.45, paint.base);
  g.addColorStop(1, paint.dark);
  ctx.fillStyle = g;
  ctx.fill();

  ctx.save();
  outline();
  ctx.clip();

  if (st.cladding !== undefined) {
    ctx.fillStyle = '#3a3f48';
    ctx.fillRect(ob.minX - 0.2, st.cladding, ob.maxX - ob.minX + 0.4, ob.maxY - st.cladding + 0.2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(ob.minX - 0.2, st.cladding, ob.maxX - ob.minX + 0.4, 0.02);
  }
  line(ctx, st.shoulder, 'rgba(255, 255, 255, 0.3)', 0.035);
  line(ctx, st.crease, 'rgba(255, 255, 255, 0.12)', 0.035);

  ctx.fillStyle = '#1a1d24';
  for (const [x, y, w, h] of st.pillars) ctx.fillRect(x, y, w, h);

  for (const w of st.windows) {
    const b = box(w);
    poly(ctx, w);
    const gg = ctx.createLinearGradient(0, b.minY, 0, b.maxY);
    gg.addColorStop(0, '#1c2838');
    gg.addColorStop(1, '#46627f');
    ctx.fillStyle = gg;
    ctx.fill();
    ctx.lineWidth = 0.03;
    ctx.strokeStyle = '#16181d';
    ctx.stroke();
    // A diagonal reflection streak.
    ctx.save();
    poly(ctx, w);
    ctx.clip();
    const ww = b.maxX - b.minX;
    ctx.beginPath();
    ctx.moveTo(b.minX + ww * 0.1, b.maxY + 0.02);
    ctx.lineTo(b.minX + ww * 0.3, b.maxY + 0.02);
    ctx.lineTo(b.minX + ww * 0.72, b.minY - 0.02);
    ctx.lineTo(b.minX + ww * 0.52, b.minY - 0.02);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fill();
    ctx.restore();
  }
  line(ctx, st.belt, 'rgba(230, 235, 242, 0.75)', 0.02);

  ctx.strokeStyle = 'rgba(40, 20, 18, 0.5)';
  ctx.lineWidth = 0.018;
  for (const s of st.seams) {
    trace(ctx, s, false);
    ctx.stroke();
  }

  for (const [hx, hy] of st.handles) {
    ctx.beginPath();
    ctx.roundRect(hx, hy, 0.2, 0.05, 0.025);
    ctx.fillStyle = '#2e2422';
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.fillRect(hx + 0.03, hy + 0.005, 0.14, 0.012);
  }

  ctx.beginPath();
  ctx.arc(st.fuelCap[0], st.fuelCap[1], 0.06, 0, TAU);
  ctx.strokeStyle = 'rgba(40, 20, 18, 0.45)';
  ctx.stroke();

  const [gx, gy, gw, gh] = st.grille;
  ctx.beginPath();
  ctx.roundRect(gx, gy, gw, gh, 0.03);
  ctx.fillStyle = '#1d2026';
  ctx.fill();
  if (gh > 0.15) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    for (let y = gy + 0.06; y < gy + gh - 0.03; y += 0.08) ctx.fillRect(gx + 0.03, y, gw - 0.06, 0.02);
  }
  disc(ctx, st.fogLight[0], st.fogLight[1], 0.035, '#fff2b8');
  ctx.restore();

  // Lights
  poly(ctx, st.headlight);
  const hb = box(st.headlight);
  const hl = ctx.createLinearGradient(hb.minX, hb.minY, hb.maxX, hb.maxY);
  hl.addColorStop(0, '#fffdf0');
  hl.addColorStop(1, '#ffd966');
  ctx.fillStyle = hl;
  ctx.fill();
  ctx.lineWidth = 0.015;
  ctx.strokeStyle = '#6e5a26';
  ctx.stroke();
  poly(ctx, st.taillight);
  ctx.fillStyle = '#ff3b30';
  ctx.fill();
  const tb = box(st.taillight);
  ctx.fillStyle = 'rgba(255, 190, 180, 0.8)';
  ctx.fillRect(tb.minX + 0.025, tb.minY + 0.025, 0.05, 0.05);

  if (st.spoiler) {
    poly(ctx, st.spoiler);
    ctx.fillStyle = paint.dark;
    ctx.fill();
    ctx.lineWidth = 0.025;
    ctx.strokeStyle = '#1f1414';
    ctx.stroke();
  }

  // Side mirror
  const [mx, my] = st.mirror;
  ctx.beginPath();
  ctx.moveTo(mx, my);
  ctx.quadraticCurveTo(mx + 0.1, my - 0.15, mx + 0.23, my - 0.05);
  ctx.lineTo(mx + 0.15, my + 0.04);
  ctx.closePath();
  ctx.fillStyle = paint.base;
  ctx.fill();
  ctx.lineWidth = 0.02;
  ctx.strokeStyle = '#1f1414';
  ctx.stroke();

  if (st.roofRails) {
    const [x0, x1, y] = st.roofRails;
    ctx.fillStyle = '#23262c';
    ctx.beginPath();
    ctx.roundRect(x0, y, x1 - x0, 0.05, 0.02);
    ctx.fill();
    ctx.fillRect(x0 + 0.04, y + 0.03, 0.07, 0.07);
    ctx.fillRect(x1 - 0.1, y + 0.02, 0.07, 0.07);
  }
  if (st.roofRack) {
    const [x0, x1, y] = st.roofRack;
    ctx.strokeStyle = '#23262c';
    ctx.lineWidth = 0.045;
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
    ctx.moveTo(x0 + 0.05, y - 0.14);
    ctx.lineTo(x1 - 0.05, y - 0.14);
    const step = (x1 - x0) / 6;
    for (let i = 0; i <= 6; i++) {
      const x = x0 + i * step;
      ctx.moveTo(x, y + 0.06);
      ctx.lineTo(x, i === 0 || i === 6 ? y : y - 0.14);
    }
    ctx.stroke();
  }

  // Outline
  outline();
  ctx.lineWidth = 0.045;
  ctx.strokeStyle = '#2a1614';
  ctx.stroke();

  // Cut the wheel arches out, then trim them.
  ctx.globalCompositeOperation = 'destination-out';
  for (const w of [def.wheelRear, def.wheelFront]) {
    ctx.beginPath();
    ctx.arc(w.x, w.y, def.archRadius, 0, TAU);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.save();
  outline();
  ctx.clip();
  for (const w of [def.wheelRear, def.wheelFront]) {
    ctx.beginPath();
    ctx.arc(w.x, w.y, def.archRadius + 0.035, 0, TAU);
    ctx.lineWidth = 0.075;
    ctx.strokeStyle = '#2b2f36';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(w.x, w.y, def.archRadius + 0.004, 0, TAU);
    ctx.lineWidth = 0.02;
    ctx.strokeStyle = '#121418';
    ctx.stroke();
  }
  ctx.restore();

  // Extras that sit outside the body outline.
  if (st.sideStep) {
    const [x0, x1, y] = st.sideStep;
    ctx.beginPath();
    ctx.roundRect(x0, y, x1 - x0, 0.07, 0.03);
    ctx.fillStyle = '#2b2f36';
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.fillRect(x0 + 0.04, y + 0.012, x1 - x0 - 0.08, 0.015);
  }
  if (st.bullBar) {
    const [bx, y0, y1] = st.bullBar;
    ctx.strokeStyle = '#2b2f36';
    ctx.lineWidth = 0.075;
    ctx.beginPath();
    ctx.moveTo(bx - 0.17, y0);
    ctx.lineTo(bx, y0 + 0.05);
    ctx.lineTo(bx, y1);
    ctx.lineTo(bx - 0.18, y1 + 0.02);
    ctx.moveTo(bx, (y0 + y1) / 2);
    ctx.lineTo(bx - 0.16, (y0 + y1) / 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 0.02;
    ctx.beginPath();
    ctx.moveTo(bx - 0.015, y0 + 0.08);
    ctx.lineTo(bx - 0.015, y1 - 0.03);
    ctx.stroke();
  }
  if (st.spare) {
    const [sx, sy, sr] = st.spare;
    disc(ctx, sx, sy, sr, '#25272d');
    ctx.lineWidth = 0.02;
    ctx.strokeStyle = '#111215';
    ctx.stroke();
    disc(ctx, sx, sy, sr * 0.74, paint.dark);
    disc(ctx, sx, sy, sr * 0.64, paint.base);
    ctx.beginPath();
    ctx.arc(sx, sy, sr * 0.32, 0, TAU);
    ctx.lineWidth = 0.03;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.stroke();
  }
}

/**
 * Dark inner arches and underbody, drawn behind the wheels. Everything stays inside the body outline:
 * the arches are bigger than the tyres, so unclipped they showed as dark rings below the car.
 */
export function drawUnder(ctx: CanvasRenderingContext2D, def: CarBodyDef): void {
  ctx.save();
  trace(ctx, def.style.outline, true);
  ctx.fillStyle = '#17191e';
  ctx.fill();
  ctx.clip();
  for (const w of [def.wheelRear, def.wheelFront]) {
    const g = ctx.createRadialGradient(w.x, w.y, 0.05, w.x, w.y, def.archRadius);
    g.addColorStop(0, '#050506');
    g.addColorStop(1, '#2a2d33');
    ctx.beginPath();
    ctx.arc(w.x, w.y, def.archRadius, 0, TAU);
    ctx.fillStyle = g;
    ctx.fill();
  }
  ctx.restore();
}

/** A wheel centred on (0, 0). */
export function drawWheel(ctx: CanvasRenderingContext2D, r: number, accent: string): void {
  disc(ctx, 0, 0, r, '#25272d');

  // Tread blocks
  ctx.fillStyle = '#383b43';
  const blocks = Math.round(r * 41);
  for (let i = 0; i < blocks; i++) {
    ctx.save();
    ctx.rotate((i / blocks) * TAU);
    ctx.beginPath();
    ctx.roundRect(-0.035, -r + 0.012, 0.07, 0.05, 0.012);
    ctx.fill();
    ctx.restore();
  }

  // Sidewall
  disc(ctx, 0, 0, r * 0.8, '#2f3239');
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.74, Math.PI * 1.05, Math.PI * 1.65);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 0.03;
  ctx.stroke();

  // Rim
  const rim = r * 0.62;
  ctx.beginPath();
  ctx.arc(0, 0, rim, 0, TAU);
  const g = ctx.createLinearGradient(-rim, -rim, rim, rim);
  g.addColorStop(0, '#f4f6f9');
  g.addColorStop(1, '#8b939e');
  ctx.fillStyle = g;
  ctx.fill();

  // Spoke gaps (they show the wheel turning)
  ctx.fillStyle = '#2b2e35';
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * TAU + Math.PI / 5;
    ctx.beginPath();
    ctx.arc(0, 0, rim * 0.86, a - 0.36, a + 0.36);
    ctx.arc(0, 0, rim * 0.36, a + 0.3, a - 0.3, true);
    ctx.closePath();
    ctx.fill();
  }

  // Hub, nuts and a centre cap in the paint colour
  disc(ctx, 0, 0, rim * 0.3, '#d3d8de');
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * TAU;
    disc(ctx, Math.cos(a) * rim * 0.2, Math.sin(a) * rim * 0.2, rim * 0.05, '#7d8590');
  }
  disc(ctx, 0, 0, rim * 0.1, accent);

  ctx.beginPath();
  ctx.arc(0, 0, r - 0.008, 0, TAU);
  ctx.lineWidth = 0.02;
  ctx.strokeStyle = '#111215';
  ctx.stroke();
}

/**
 * Draws a whole car standing on the ground into a W x H canvas (garage preview).
 * All cars use the same scale, so bigger cars really look bigger.
 */
export function drawCarPreview(ctx: CanvasRenderingContext2D, def: CarBodyDef, W: number, H: number): void {
  const s = Math.min(W / 6.4, H / 3.2);
  const groundY = H * 0.84;
  const { left, right } = def.art;
  const ox = W / 2 - ((left + right) / 2) * s;
  const oy = groundY - (def.wheelRear.y + def.wheelRadius) * s;

  ctx.save();
  ctx.fillStyle = 'rgba(20, 40, 70, 0.22)';
  ctx.beginPath();
  ctx.ellipse(W / 2, groundY, (right - left) * s * 0.47, s * 0.13, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(s, s);
  drawUnder(ctx, def);
  for (const w of [def.wheelRear, def.wheelFront]) {
    ctx.save();
    ctx.translate(w.x, w.y);
    drawWheel(ctx, def.wheelRadius, def.paint.base);
    ctx.restore();
  }
  ctx.restore();

  // The body cuts its arches with destination-out, so give it its own layer.
  const layer = document.createElement('canvas');
  layer.width = W;
  layer.height = H;
  const lctx = layer.getContext('2d');
  if (!lctx) return;
  lctx.translate(ox, oy);
  lctx.scale(s, s);
  drawBody(lctx, def);
  ctx.drawImage(layer, 0, 0);
}
