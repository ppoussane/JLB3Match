/**
 * Stadiums and crests, drawn with the Canvas 2D API only (no Phaser), so the admin panel can preview
 * exactly what the game shows.
 */
import { Rng } from '../core/rng';
import type { Kit, StadiumDef } from '../content/types';
import { TAU, darken, lighten, luminance, makeCanvas, mix, rgba, roundRectPath, starPath } from './canvas';
import { FONT_DISPLAY } from './fonts';
import { shapePath } from './portrait';

function hashText(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The club whose fans fill the stands: its kit colours and crest letters. */
export interface Crowd extends Kit {
  short: string;
}

export interface StadiumDrawOpts {
  stadium: StadiumDef;
  crowd: Crowd;
  /** Canvas size in game units (1080 wide). */
  W: number;
  H: number;
  /** How far the roof and stands move down for the screen's top bar (layout.top). */
  top?: number;
  /** The stadium's uploaded photo, already loaded. */
  photo?: CanvasImageSource | null;
}

const SKY: Record<StadiumDef['sky'], [string, string]> = {
  night: ['#030814', '#0c2045'],
  dusk: ['#1b1440', '#d9735a'],
  day: ['#3d8fe0', '#bfe1ff'],
};

/** Fits text into a box by shrinking the font. */
function fitText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, size: number): void {
  let s = size;
  ctx.font = `${s}px ${FONT_DISPLAY}`;
  while (s > 14 && ctx.measureText(text).width > maxW) {
    s -= 2;
    ctx.font = `${s}px ${FONT_DISPLAY}`;
  }
  ctx.fillText(text, x, y);
}

/**
 * A stadium seen from the pitch: sky, roof, floodlights, stands full of fans (fewer in a small ground),
 * advertising boards and the pitch, which fills the rest of the screen. With a photo, the photo is the
 * background instead of the drawn stands.
 */
export function drawStadium(opts: StadiumDrawOpts): HTMLCanvasElement {
  const { stadium, crowd, W, H } = opts;
  const s = opts.top ?? 0;
  const { canvas, ctx } = makeCanvas(W, H);
  const rng = new Rng(hashText(`${stadium.id}:${stadium.name}:${crowd.short}`) ^ 0x5bd1e995);
  const night = stadium.sky === 'night';
  const day = stadium.sky === 'day';
  const top = 150 + s;
  const bottom = 640 + s;
  const adY = bottom;
  const py = adY + 64;

  if (opts.photo) {
    // Cover-fit the photo over the whole screen, darkened so the board and text stay readable.
    const img = opts.photo as HTMLImageElement;
    const iw = img.naturalWidth || (img as unknown as { width: number }).width || W;
    const ih = img.naturalHeight || (img as unknown as { height: number }).height || H;
    const k = Math.max(W / iw, H / ih);
    ctx.drawImage(opts.photo, (W - iw * k) / 2, (H - ih * k) / 2, iw * k, ih * k);
    const veil = ctx.createLinearGradient(0, 0, 0, H);
    veil.addColorStop(0, 'rgba(3,8,20,0.35)');
    veil.addColorStop(0.35, 'rgba(3,8,20,0.25)');
    veil.addColorStop(1, 'rgba(3,8,20,0.65)');
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, W, H);
    return canvas;
  }

  const [skyTop, skyBottom] = SKY[stadium.sky] ?? SKY.night;
  const sky = ctx.createLinearGradient(0, 0, 0, 700 + s);
  sky.addColorStop(0, skyTop);
  sky.addColorStop(1, skyBottom);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, 700 + s);

  // stands
  const standTop = day ? darken(stadium.seats, 0.55) : '#071026';
  const standBottom = day ? darken(stadium.seats, 0.3) : '#13234a';
  const stand = ctx.createLinearGradient(0, top, 0, bottom);
  stand.addColorStop(0, standTop);
  stand.addColorStop(1, standBottom);
  ctx.fillStyle = stand;
  ctx.fillRect(0, top, W, bottom - top);
  // Empty seats show through in smaller grounds.
  const fill = Math.max(0.5, Math.min(1, stadium.capacity / 45000));
  const palette = [crowd.primary, crowd.primary, crowd.secondary, crowd.trim, stadium.seats, stadium.accent, '#2a3a66', '#33447a'];
  const light = day ? 0.15 : 0;
  for (let y = top + 12; y < bottom - 8; y += 16) {
    const depth = (y - top) / (bottom - top);
    const r = 3.5 + depth * 4.5;
    const step = r * 2.25;
    for (let x = rng.next() * step; x < W + step; x += step) {
      const fan = rng.next() < fill;
      const col = fan ? rng.pick(palette) : mix(stadium.seats, stadium.accent, (Math.floor(x / 90) % 3) * 0.2);
      ctx.fillStyle = rgba(darken(col, Math.max(0, 0.55 - depth * 0.35 - light)), fan ? 0.95 : 0.55);
      ctx.beginPath();
      if (fan) ctx.arc(x + rng.next() * 2, y + rng.next() * 3, r * (0.85 + rng.next() * 0.3), 0, TAU);
      else ctx.rect(x - r * 0.8, y - r * 0.5, r * 1.6, r * 1.2);
      ctx.fill();
    }
    if (Math.round((y - top) / 16) % 9 === 8) {
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(0, y + 6, W, 7);
    }
  }
  // flags and scarves held up by the fans
  const flags = Math.round(26 * fill);
  for (let i = 0; i < flags; i++) {
    const x = rng.next() * W;
    const y = top + 60 + rng.next() * (bottom - top - 120);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((rng.next() - 0.5) * 0.5);
    ctx.fillStyle = rgba(crowd.primary, 0.85);
    ctx.fillRect(-22, -12, 44, 24);
    ctx.fillStyle = rgba(crowd.secondary, 0.85);
    ctx.fillRect(-22, -4, 44, 8);
    ctx.restore();
  }

  // roof, with its edge in the stadium's accent colour
  ctx.fillStyle = day ? '#25324d' : '#02060f';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(W, 0);
  ctx.lineTo(W, 150 + s);
  ctx.quadraticCurveTo(W / 2, 200 + s, 0, 150 + s);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = rgba(stadium.accent, 0.9);
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(0, 150 + s);
  ctx.quadraticCurveTo(W / 2, 200 + s, W, 150 + s);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (let x = 30; x < W; x += 60) {
    const y = 150 + s + Math.sin((x / W) * Math.PI) * 26 - 12;
    ctx.fillRect(x, y, 16, 4);
  }

  // floodlights: a big glow at night, a little at dusk, off in the day
  const lights = [250, W - 250];
  if (!day) {
    ctx.globalCompositeOperation = 'lighter';
    for (const fx of lights) {
      const g = ctx.createRadialGradient(fx, 60 + s, 10, fx, 60 + s, 520);
      const k = night ? 1 : 0.55;
      g.addColorStop(0, `rgba(200,225,255,${0.55 * k})`);
      g.addColorStop(0.25, `rgba(120,160,255,${0.16 * k})`);
      g.addColorStop(1, 'rgba(60,90,200,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, 800 + s);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  for (const fx of lights) {
    ctx.fillStyle = day ? '#c9d3ea' : '#dfe9ff';
    roundRectPath(ctx, fx - 70, 34 + s, 140, 52, 10);
    ctx.fill();
    ctx.fillStyle = day ? 'rgba(30,50,90,0.8)' : 'rgba(30,50,90,0.6)';
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) ctx.fillRect(fx - 60 + i * 32, 40 + s + j * 24, 24, 18);
  }

  // advertising boards: the club, the stadium and the game
  ctx.fillStyle = '#060b18';
  ctx.fillRect(0, adY, W, 64);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const boards = [`${crowd.short} FC`, 'MATCHDAY', stadium.name.toUpperCase(), 'MATCHDAY'];
  boards.forEach((text, i) => {
    const x = i * (W / 4);
    const bg = i % 2 === 0 ? (i === 2 ? stadium.accent : crowd.primary) : '#16264d';
    ctx.fillStyle = bg;
    ctx.fillRect(x + 6, adY + 8, W / 4 - 12, 48);
    ctx.fillStyle = i % 2 === 0 ? (luminance(bg) > 0.6 ? '#111111' : '#ffffff') : i === 1 ? crowd.primary : stadium.accent;
    fitText(ctx, text, x + W / 8, adY + 33, W / 4 - 28, 38);
  });

  // pitch
  const grass = stadium.grass || '#1f8a3e';
  for (let y = py, i = 0; y < H; y += 150, i++) {
    ctx.fillStyle = i % 2 === 0 ? darken(grass, 0.08) : lighten(grass, 0.04);
    ctx.fillRect(0, y, W, 150);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 6;
  ctx.strokeRect(30, py + 40, W - 60, H - py + 100);
  const shade = ctx.createLinearGradient(0, py, 0, H);
  shade.addColorStop(0, 'rgba(0,0,0,0.25)');
  shade.addColorStop(0.3, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, py, W, H - py);
  return canvas;
}

/** A club crest: a shield in the kit's colours and pattern with the club's initials. */
export function drawCrest(team: Crowd, size: number): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(size, size * 1.15);
  const cx = size / 2;
  const cy = size * 0.56;
  const R = size * 0.44;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 5;
  shapePath(ctx, 'shield', cx, cy, R);
  ctx.fillStyle = team.primary;
  ctx.fill();
  ctx.restore();
  ctx.save();
  shapePath(ctx, 'shield', cx, cy, R);
  ctx.clip();
  ctx.fillStyle = team.secondary;
  if (team.pattern === 'stripes') for (let x = -R; x < R; x += R * 0.5) ctx.fillRect(cx + x + R * 0.12, cy - R * 1.2, R * 0.25, R * 2.4);
  else if (team.pattern === 'hoops') for (let y = -R; y < R * 1.2; y += R * 0.5) ctx.fillRect(cx - R * 1.2, cy + y, R * 2.4, R * 0.22);
  else if (team.pattern === 'halves') ctx.fillRect(cx, cy - R * 1.2, R * 1.2, R * 2.4);
  else if (team.pattern === 'sash') {
    ctx.beginPath();
    ctx.moveTo(cx - R, cy - R * 0.9);
    ctx.lineTo(cx - R * 0.55, cy - R * 0.9);
    ctx.lineTo(cx + R, cy + R * 0.9);
    ctx.lineTo(cx + R * 0.55, cy + R * 0.9);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillRect(cx - R * 1.2, cy - R * 0.92, R * 2.4, R * 0.36);
  }
  const gloss = ctx.createLinearGradient(0, cy - R, 0, cy + R);
  gloss.addColorStop(0, 'rgba(255,255,255,0.35)');
  gloss.addColorStop(0.5, 'rgba(255,255,255,0)');
  gloss.addColorStop(1, 'rgba(0,0,0,0.25)');
  ctx.fillStyle = gloss;
  ctx.fillRect(cx - R * 1.2, cy - R * 1.2, R * 2.4, R * 2.4);
  ctx.restore();
  shapePath(ctx, 'shield', cx, cy, R);
  ctx.lineWidth = size * 0.045;
  ctx.strokeStyle = team.trim === team.primary ? darken(team.primary, 0.4) : team.trim;
  ctx.stroke();
  // initials on a disc so they read on any kit
  ctx.beginPath();
  ctx.arc(cx, cy + R * 0.02, R * 0.48, 0, TAU);
  ctx.fillStyle = darken(team.primary, 0.45);
  ctx.fill();
  ctx.lineWidth = size * 0.025;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  fitText(ctx, team.short, cx, cy + R * 0.05, R * 0.86, Math.round(size * 0.24));
  ctx.fillStyle = '#ffd54f';
  starPath(ctx, cx, cy - R * 1.08, size * 0.07, size * 0.03, 1);
  ctx.fill();
  return canvas;
}
