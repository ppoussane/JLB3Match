import type { PieceStyle, Shape } from '../data/pieces';
import type { Kit, PlayerFace } from '../content/types';
import { TAU, darken, lighten, makeCanvas, regularPoints, roundRectPath, roundedPoly, starPoints } from './canvas';
import { type PlayerPicture, imageSize, playerIn } from './cutout';

/** Adds the frame shape for a tile type to a new path. R is roughly the frame radius. */
export function shapePath(ctx: CanvasRenderingContext2D, shape: Shape, cx: number, cy: number, R: number): void {
  ctx.beginPath();
  switch (shape) {
    case 'circle':
      ctx.arc(cx, cy, R, 0, TAU);
      break;
    case 'square':
      roundRectPath(ctx, cx - R * 0.9, cy - R * 0.9, R * 1.8, R * 1.8, R * 0.36);
      break;
    case 'diamond':
      roundedPoly(ctx, regularPoints(cx, cy, R * 1.12, 4, -Math.PI / 2), R * 0.26);
      break;
    case 'hexagon':
      roundedPoly(ctx, regularPoints(cx, cy, R * 1.02, 6, 0), R * 0.2);
      break;
    case 'shield': {
      const top = cy - R * 0.92;
      ctx.moveTo(cx, top);
      ctx.lineTo(cx + R * 0.72, top);
      ctx.quadraticCurveTo(cx + R * 0.95, top, cx + R * 0.95, top + R * 0.24);
      ctx.lineTo(cx + R * 0.95, cy + R * 0.05);
      ctx.quadraticCurveTo(cx + R * 0.9, cy + R * 0.72, cx, cy + R * 1.06);
      ctx.quadraticCurveTo(cx - R * 0.9, cy + R * 0.72, cx - R * 0.95, cy + R * 0.05);
      ctx.lineTo(cx - R * 0.95, top + R * 0.24);
      ctx.quadraticCurveTo(cx - R * 0.95, top, cx - R * 0.72, top);
      ctx.closePath();
      break;
    }
    case 'star':
      roundedPoly(ctx, starPoints(cx, cy + R * 0.06, R * 1.14, R * 0.74, 5), R * 0.16);
      break;
  }
}

/**
 * A frame in a tile type's shape: drop shadow, coloured rim, `background` clipped to the inside, a gloss, then
 * `player` clipped to the inside (so the gloss never washes out the face) and the outlines. Both are passed
 * the inside's radius. Drawn around (cx, cy) with frame radius R.
 */
function drawFrame(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  R: number,
  piece: PieceStyle,
  rim: [number, number],
  gloss: number,
  background: (inner: number) => void,
  player: (inner: number) => void,
): void {
  // drop shadow
  ctx.save();
  shapePath(ctx, piece.shape, cx, cy + R * 0.08, R);
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = R * 0.16;
  ctx.shadowOffsetY = R * 0.06;
  ctx.fillStyle = piece.dark;
  ctx.fill();
  ctx.restore();

  // coloured rim: lighter at the top, darker at the bottom
  shapePath(ctx, piece.shape, cx, cy, R);
  const frame = ctx.createLinearGradient(0, cy - R, 0, cy + R);
  frame.addColorStop(0, lighten(piece.color, rim[0]));
  frame.addColorStop(0.5, piece.color);
  frame.addColorStop(1, darken(piece.color, rim[1]));
  ctx.fillStyle = frame;
  ctx.fill();

  const inner = R * 0.84;
  const inside = (draw: (inner: number) => void): void => {
    ctx.save();
    shapePath(ctx, piece.shape, cx, cy, inner);
    ctx.clip();
    draw(inner);
    ctx.restore();
  };
  inside(background);

  // gloss
  ctx.save();
  shapePath(ctx, piece.shape, cx, cy, R);
  ctx.clip();
  const shine = ctx.createLinearGradient(0, cy - R, 0, cy - R * 0.25);
  shine.addColorStop(0, `rgba(255,255,255,${gloss})`);
  shine.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.beginPath();
  ctx.ellipse(cx, cy - R * 0.66, R * 0.74, R * 0.36, 0, 0, TAU);
  ctx.fillStyle = shine;
  ctx.fill();
  ctx.restore();

  inside(player);

  // outlines
  shapePath(ctx, piece.shape, cx, cy, R);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = piece.dark;
  ctx.lineWidth = R * 0.1;
  ctx.stroke();
  shapePath(ctx, piece.shape, cx, cy, inner);
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = R * 0.035;
  ctx.stroke();
}

/**
 * A player in a round badge: head and shoulders in the club's kit on a light background, or their uploaded
 * picture (on the same background when it is a cut-out). Used for squad cards and menus. Drawn around
 * (cx, cy) with frame radius R.
 */
export function drawBadge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  R: number,
  piece: PieceStyle,
  player: PlayerFace,
  team: Kit,
  photo?: CanvasImageSource | null,
): void {
  drawFrame(
    ctx,
    cx,
    cy,
    R,
    piece,
    [0.35, 0.2],
    0.55,
    (inner) => {
      const bg = ctx.createRadialGradient(cx, cy - inner * 0.2, inner * 0.1, cx, cy, inner * 1.2);
      bg.addColorStop(0, lighten(piece.color, 0.62));
      bg.addColorStop(1, lighten(piece.color, 0.18));
      ctx.fillStyle = bg;
      ctx.fillRect(cx - R * 1.3, cy - R * 1.3, R * 2.6, R * 2.6);
    },
    (inner) => {
      const pic = photo ? playerIn(photo) : null;
      if (pic) {
        // With shoulders the head sits higher and smaller, so the shirt fills the bottom of the badge.
        const at = pic.bust ? { h: 1.08, dy: -0.12 } : { h: 1.4, dy: 0.02 };
        drawOutlined(ctx, cx, cy, R, piece, (c, x, y, r) => placePicture(c, pic, x, y + r * at.dy, r * at.h, r * 1.46));
      } else if (photo) drawPhoto(ctx, photo, cx, cy, inner, false);
      else drawPortrait(ctx, cx, cy + R * 0.04, R / 50, player, team);
    },
  );
}

/** How big the head is in each frame shape, and how far it sits below the centre (both relative to R). */
const HEAD_FIT: Record<Shape, { scale: number; dy: number }> = {
  circle: { scale: 1, dy: 0.05 },
  square: { scale: 1.02, dy: 0.04 },
  diamond: { scale: 0.9, dy: 0.06 },
  hexagon: { scale: 0.98, dy: 0.05 },
  shield: { scale: 0.92, dy: 0 },
  star: { scale: 0.84, dy: 0.1 },
};

/**
 * One board tile: the tile type's frame shape filled with its own strong colour, and only the player's head
 * on it. An uploaded cut-out (a PNG with a transparent background) goes on the same colour, zoomed in on the
 * head; an ordinary photo is zoomed onto the face and covers the colour. No shirt, so the tile's colour is
 * what the eye picks up. Drawn around (cx, cy) with frame radius R.
 */
export function drawTile(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  R: number,
  piece: PieceStyle,
  player: PlayerFace,
  team: Kit,
  photo?: CanvasImageSource | null,
): void {
  drawFrame(
    ctx,
    cx,
    cy,
    R,
    piece,
    [0.3, 0.32],
    0.4,
    (inner) => {
      const bg = ctx.createRadialGradient(cx, cy - inner * 0.35, inner * 0.08, cx, cy, inner * 1.1);
      bg.addColorStop(0, lighten(piece.color, 0.3));
      bg.addColorStop(0.55, piece.color);
      bg.addColorStop(1, darken(piece.color, 0.12));
      ctx.fillStyle = bg;
      ctx.fillRect(cx - R * 1.3, cy - R * 1.3, R * 2.6, R * 2.6);
    },
    () => {
      const fit = HEAD_FIT[piece.shape];
      const pic = photo ? playerIn(photo) : null;
      if (pic) drawOutlined(ctx, cx, cy, R, piece, (c, x, y, r) => placePicture(c, pic, x, y + r * (fit.dy - 0.02), r * 1.42 * fit.scale, r * 1.46 * fit.scale));
      else if (photo) drawPhotoInset(ctx, photo, cx, cy, R, piece);
      else drawOutlined(ctx, cx, cy, R, piece, (c, x, y, r) => drawHead(c, x, y + r * fit.dy, (r / 36) * fit.scale, player, team));
    },
  );
}

/** The canvas pixels per drawing unit (above 1 on a high-density screen's scaled canvas). */
function pixelScale(ctx: CanvasRenderingContext2D): number {
  const t = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
  return t ? Math.max(1, Math.hypot(t.a, t.b)) : 1;
}

/**
 * A head (or cut-out picture) with a dark outline in the tile's colour and a soft shadow, so it stands out from
 * the colour. `paint` draws it round (x, y) for a frame of radius r, on a canvas of its own.
 */
function drawOutlined(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  R: number,
  piece: PieceStyle,
  paint: (ctx: CanvasRenderingContext2D, x: number, y: number, r: number) => void,
): void {
  const k = pixelScale(ctx);
  const size = Math.ceil(R * 2.4 * k);
  const head = makeCanvas(size, size);
  paint(head.ctx, size / 2, size / 2, R * k);
  const outline = makeCanvas(size, size);
  outline.ctx.drawImage(head.canvas, 0, 0);
  outline.ctx.globalCompositeOperation = 'source-in';
  outline.ctx.fillStyle = darken(piece.dark, 0.25);
  outline.ctx.fillRect(0, 0, size, size);

  const x = cx - size / k / 2;
  const y = cy - size / k / 2;
  const s = size / k;
  ctx.save();
  ctx.globalAlpha = 0.3;
  ctx.drawImage(outline.canvas, x, y + R * 0.07, s, s);
  ctx.globalAlpha = 1;
  const w = R * 0.045;
  for (let i = 0; i < 8; i++) ctx.drawImage(outline.canvas, x + Math.cos((i * TAU) / 8) * w, y + Math.sin((i * TAU) / 8) * w, s, s);
  ctx.drawImage(head.canvas, x, y, s, s);
  ctx.restore();
}

/** Draws a player's picture so the head is `tall` high (or `wide` wide, whichever is smaller), centred on (x, y). */
function placePicture(ctx: CanvasRenderingContext2D, pic: PlayerPicture, x: number, y: number, tall: number, wide: number): void {
  const { image, w, h, head } = pic;
  const k = Math.min(tall / head.h, wide / head.w);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, x - (head.x + head.w / 2) * k, y - (head.y + head.h / 2) * k, w * k, h * k);
}

/**
 * An ordinary photo on a tile: in a smaller copy of the tile's shape, so a wide band of the tile's colour
 * stays round it whatever is in the photo.
 */
function drawPhotoInset(ctx: CanvasRenderingContext2D, photo: CanvasImageSource, cx: number, cy: number, R: number, piece: PieceStyle): void {
  const r = R * 0.68;
  ctx.save();
  shapePath(ctx, piece.shape, cx, cy, r);
  ctx.clip();
  drawPhoto(ctx, photo, cx, cy, r, true);
  ctx.restore();
  shapePath(ctx, piece.shape, cx, cy, r);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = piece.dark;
  ctx.lineWidth = R * 0.06;
  ctx.stroke();
}

/**
 * A photo cover-fitted into a square around (cx, cy). Portrait photos keep their top (the head); landscape
 * ones are centred. `face` zooms in further and towards the top, for tiles that show only the head.
 */
function drawPhoto(ctx: CanvasRenderingContext2D, photo: CanvasImageSource, cx: number, cy: number, r: number, face: boolean): void {
  const { w: iw, h: ih } = imageSize(photo);
  if (!iw || !ih) return;
  ctx.imageSmoothingQuality = 'high';
  const box = r * (face ? 2.7 : 2.15);
  const k = Math.max(box / iw, box / ih);
  const w = iw * k;
  const h = ih * k;
  const y = face ? cy - r * 1.12 : ih > iw ? cy - box / 2 : cy - h / 2;
  ctx.drawImage(photo, cx - w / 2, y, w, h);
}

/** Cartoon head and shoulders, designed in a 100-unit space (u = 1/100 of the portrait size). */
export function drawPortrait(ctx: CanvasRenderingContext2D, cx: number, cy: number, u: number, p: PlayerFace, team: Kit): void {
  const hx = cx;
  const hy = cy - 5 * u;
  const skinDark = darken(p.skin, 0.2);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  drawHairBehind(ctx, hx, hy, u, p);
  // shirt
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy + 46 * u, 40 * u, 28 * u, 0, 0, TAU);
  ctx.fillStyle = team.primary;
  ctx.fill();
  ctx.clip();
  ctx.fillStyle = team.secondary;
  switch (team.pattern) {
    case 'stripes':
      for (let x = -36; x < 40; x += 18) ctx.fillRect(cx + x * u, cy + 14 * u, 9 * u, 64 * u);
      break;
    case 'hoops':
      for (let y = 24; y < 80; y += 14) ctx.fillRect(cx - 42 * u, cy + y * u, 84 * u, 6 * u);
      break;
    case 'sash':
      ctx.beginPath();
      ctx.moveTo(cx - 30 * u, cy + 16 * u);
      ctx.lineTo(cx - 16 * u, cy + 16 * u);
      ctx.lineTo(cx + 34 * u, cy + 76 * u);
      ctx.lineTo(cx + 20 * u, cy + 76 * u);
      ctx.closePath();
      ctx.fill();
      break;
    case 'halves':
      ctx.fillRect(cx, cy + 14 * u, 44 * u, 64 * u);
      break;
    case 'plain':
      break;
  }
  const shade = ctx.createLinearGradient(0, cy + 18 * u, 0, cy + 74 * u);
  shade.addColorStop(0, 'rgba(255,255,255,0.22)');
  shade.addColorStop(1, 'rgba(0,0,0,0.4)');
  ctx.fillStyle = shade;
  ctx.fillRect(cx - 42 * u, cy + 16 * u, 84 * u, 64 * u);
  ctx.restore();

  // neck showing through a V collar
  ctx.beginPath();
  ctx.moveTo(cx - 8 * u, cy + 8 * u);
  ctx.lineTo(cx + 8 * u, cy + 8 * u);
  ctx.lineTo(cx + 11 * u, cy + 20 * u);
  ctx.lineTo(cx, cy + 30 * u);
  ctx.lineTo(cx - 11 * u, cy + 20 * u);
  ctx.closePath();
  ctx.fillStyle = skinDark;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx - 12 * u, cy + 19 * u);
  ctx.lineTo(cx, cy + 31 * u);
  ctx.lineTo(cx + 12 * u, cy + 19 * u);
  ctx.strokeStyle = team.trim;
  ctx.lineWidth = 4 * u;
  ctx.stroke();

  drawHeadFeatures(ctx, hx, hy, u, p, team);
}

/** Just the head (hair, ears and face) centred on (hx, hy), in the same units as drawPortrait. */
export function drawHead(ctx: CanvasRenderingContext2D, hx: number, hy: number, u: number, p: PlayerFace, team: Kit): void {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  drawHairBehind(ctx, hx, hy, u, p);
  drawHeadFeatures(ctx, hx, hy, u, p, team);
}

/** Long hair and afros, which show behind the head. */
function drawHairBehind(ctx: CanvasRenderingContext2D, hx: number, hy: number, u: number, p: PlayerFace): void {
  ctx.fillStyle = p.hairColor;
  if (p.hair === 'afro') {
    ctx.beginPath();
    ctx.arc(hx, hy - 6 * u, 31 * u, 0, TAU);
    ctx.fill();
  } else if (p.hair === 'long') {
    roundRectPath(ctx, hx - 26 * u, hy - 20 * u, 52 * u, 50 * u, 18 * u);
    ctx.fill();
  }
}

/** Ears, head, hair, headband and face. */
function drawHeadFeatures(ctx: CanvasRenderingContext2D, hx: number, hy: number, u: number, p: PlayerFace, team: Kit): void {
  const hr = 22 * u;
  const skinDark = darken(p.skin, 0.2);
  const line = darken(p.skin, 0.55);
  // ears
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(hx + side * (hr - 1 * u), hy + 2 * u, 5.5 * u, 0, TAU);
    ctx.fillStyle = p.skin;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(hx + side * (hr - 0.5 * u), hy + 2 * u, 2.6 * u, 0, TAU);
    ctx.fillStyle = skinDark;
    ctx.fill();
  }

  // head
  const head = ctx.createRadialGradient(hx - 7 * u, hy - 9 * u, 2 * u, hx, hy, hr * 1.15);
  head.addColorStop(0, lighten(p.skin, 0.28));
  head.addColorStop(0.7, p.skin);
  head.addColorStop(1, skinDark);
  ctx.beginPath();
  ctx.arc(hx, hy, hr, 0, TAU);
  ctx.fillStyle = head;
  ctx.fill();

  drawHairFront(ctx, hx, hy, hr, u, p);

  if (p.headband) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(hx, hy, hr + 0.5 * u, 0, TAU);
    ctx.clip();
    ctx.fillStyle = team.secondary === '#ffffff' ? team.primary : team.secondary;
    ctx.fillRect(hx - hr - u, hy - 17 * u, hr * 2 + 2 * u, 6 * u);
    ctx.restore();
  }

  // eyebrows
  const browColor = p.hairColor === '#e9e1d3' || p.hairColor === '#c99a45' ? darken(p.hairColor, 0.45) : p.hairColor;
  ctx.strokeStyle = browColor;
  ctx.lineWidth = 3.2 * u;
  const tilt = p.brow * 1.6 * u;
  ctx.beginPath();
  ctx.moveTo(hx - 13 * u, hy - 9 * u - tilt * 0.3);
  ctx.lineTo(hx - 4.5 * u, hy - 10 * u + tilt);
  ctx.moveTo(hx + 13 * u, hy - 9 * u - tilt * 0.3);
  ctx.lineTo(hx + 4.5 * u, hy - 10 * u + tilt);
  ctx.stroke();

  // eyes
  if (p.eyes === 'happy') {
    ctx.strokeStyle = '#2b1d14';
    ctx.lineWidth = 2.6 * u;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(hx + side * 8.5 * u, hy - 2 * u, 4 * u, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    }
  } else {
    for (const side of [-1, 1]) {
      const ex = hx + side * 8.5 * u;
      const ey = hy - 3 * u;
      ctx.beginPath();
      ctx.ellipse(ex, ey, 4.8 * u, 5.4 * u, 0, 0, TAU);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = line;
      ctx.lineWidth = 0.9 * u;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ex - side * 0.8 * u, ey + 0.6 * u, 2.8 * u, 0, TAU);
      ctx.fillStyle = '#24170f';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ex - side * 0.8 * u + 1.1 * u, ey - 0.6 * u, 1 * u, 0, TAU);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }
  }

  // nose
  ctx.beginPath();
  ctx.moveTo(hx - 2.4 * u, hy + 4 * u);
  ctx.quadraticCurveTo(hx, hy + 6.5 * u, hx + 2.4 * u, hy + 4 * u);
  ctx.strokeStyle = darken(p.skin, 0.32);
  ctx.lineWidth = 1.6 * u;
  ctx.stroke();

  drawBeard(ctx, hx, hy, hr, u, p);

  // mouth
  ctx.lineWidth = 2.2 * u;
  ctx.strokeStyle = '#5a2418';
  if (p.mouth === 'grin') {
    ctx.beginPath();
    ctx.moveTo(hx - 8 * u, hy + 9 * u);
    ctx.quadraticCurveTo(hx, hy + 19 * u, hx + 8 * u, hy + 9 * u);
    ctx.closePath();
    ctx.fillStyle = '#5a1a16';
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(hx - 9 * u, hy + 8.5 * u, 18 * u, 3.4 * u);
    ctx.restore();
  } else if (p.mouth === 'smile') {
    ctx.beginPath();
    ctx.moveTo(hx - 7 * u, hy + 10 * u);
    ctx.quadraticCurveTo(hx, hy + 16 * u, hx + 7 * u, hy + 10 * u);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(hx - 6 * u, hy + 12 * u);
    ctx.quadraticCurveTo(hx, hy + 13.5 * u, hx + 6 * u, hy + 11.5 * u);
    ctx.stroke();
  }

  // cheeks
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(hx + side * 13.5 * u, hy + 6 * u, 4.4 * u, 0, TAU);
    ctx.fillStyle = 'rgba(255,80,80,0.16)';
    ctx.fill();
  }
}

function drawHairFront(ctx: CanvasRenderingContext2D, hx: number, hy: number, hr: number, u: number, p: PlayerFace): void {
  ctx.fillStyle = p.hairColor;
  const cap = (fringeY: number, sweep: number): void => {
    ctx.beginPath();
    ctx.arc(hx, hy, hr + 1.6 * u, Math.PI * 1.03, Math.PI * 1.97);
    ctx.quadraticCurveTo(hx + 10 * u, hy - fringeY * u + sweep * u, hx - 3 * u, hy - (fringeY + 1) * u);
    ctx.quadraticCurveTo(hx - 15 * u, hy - (fringeY - 2) * u, hx - hr - 1.6 * u, hy - 1 * u);
    ctx.closePath();
    ctx.fill();
  };
  switch (p.hair) {
    case 'short':
    case 'long':
      cap(12, 4);
      break;
    case 'bun':
      cap(12, 3);
      ctx.beginPath();
      ctx.arc(hx, hy - hr - 4 * u, 7.5 * u, 0, TAU);
      ctx.fill();
      break;
    case 'buzz':
      ctx.save();
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      ctx.arc(hx, hy, hr + 0.6 * u, Math.PI * 1.05, Math.PI * 1.95);
      ctx.quadraticCurveTo(hx, hy - 17 * u, hx - hr - 0.6 * u, hy - 2 * u);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      break;
    case 'curly':
      cap(13, 0);
      for (let a = Math.PI * 1.02; a <= Math.PI * 1.98; a += Math.PI / 9) {
        ctx.beginPath();
        ctx.arc(hx + Math.cos(a) * hr, hy + Math.sin(a) * hr, 6 * u, 0, TAU);
        ctx.fill();
      }
      break;
    case 'afro':
      for (let a = Math.PI * 1.08; a <= Math.PI * 1.92; a += Math.PI / 7) {
        ctx.beginPath();
        ctx.arc(hx + Math.cos(a) * (hr - 3 * u), hy + Math.sin(a) * (hr - 3 * u), 6.5 * u, 0, TAU);
        ctx.fill();
      }
      break;
    case 'mohawk':
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.arc(hx, hy, hr + 0.4 * u, Math.PI * 1.05, Math.PI * 1.95);
      ctx.quadraticCurveTo(hx, hy - 16 * u, hx - hr, hy - 2 * u);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.beginPath();
      ctx.moveTo(hx - 6 * u, hy - 12 * u);
      for (let i = 0; i <= 4; i++) {
        const x = hx - 6 * u + i * 3 * u;
        ctx.lineTo(x + 1.5 * u, hy - hr - 9 * u + Math.abs(i - 2) * 2 * u);
        ctx.lineTo(x + 3 * u, hy - hr + 1 * u);
      }
      ctx.lineTo(hx + 6 * u, hy - 12 * u);
      ctx.closePath();
      ctx.fill();
      break;
    case 'spiky': {
      ctx.beginPath();
      const steps = 9;
      for (let i = 0; i <= steps; i++) {
        const a = Math.PI * 1.04 + (i / steps) * Math.PI * 0.92;
        const r = i % 2 === 0 ? hr + 1.5 * u : hr + 9 * u;
        const x = hx + Math.cos(a) * r;
        const y = hy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.quadraticCurveTo(hx, hy - 14 * u, hx - hr - 1 * u, hy - 1 * u);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'bald':
      ctx.beginPath();
      ctx.ellipse(hx - 7 * u, hy - 14 * u, 6 * u, 3.5 * u, -0.5, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      ctx.fill();
      break;
  }
}

function drawBeard(ctx: CanvasRenderingContext2D, hx: number, hy: number, hr: number, u: number, p: PlayerFace): void {
  if (p.beard === 'none') return;
  ctx.save();
  ctx.beginPath();
  ctx.arc(hx, hy, hr, 0, TAU);
  ctx.clip();
  ctx.fillStyle = p.hairColor;
  if (p.beard === 'stubble' || p.beard === 'full') {
    ctx.globalAlpha = p.beard === 'stubble' ? 0.28 : 0.95;
    ctx.beginPath();
    ctx.moveTo(hx - hr, hy + 1 * u);
    ctx.quadraticCurveTo(hx - hr * 0.6, hy + 7 * u, hx - 9 * u, hy + 7 * u);
    ctx.quadraticCurveTo(hx, hy + 4 * u, hx + 9 * u, hy + 7 * u);
    ctx.quadraticCurveTo(hx + hr * 0.6, hy + 7 * u, hx + hr, hy + 1 * u);
    ctx.lineTo(hx + hr, hy + hr);
    ctx.lineTo(hx - hr, hy + hr);
    ctx.closePath();
    ctx.fill();
  } else if (p.beard === 'goatee') {
    ctx.globalAlpha = 0.95;
    ctx.beginPath();
    ctx.ellipse(hx, hy + 17.5 * u, 5.5 * u, 4.5 * u, 0, 0, TAU);
    ctx.fill();
  }
  if (p.beard === 'mustache' || p.beard === 'goatee' || p.beard === 'full') {
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.moveTo(hx, hy + 7 * u);
    ctx.quadraticCurveTo(hx - 6 * u, hy + 5.5 * u, hx - 9 * u, hy + 10 * u);
    ctx.quadraticCurveTo(hx - 4 * u, hy + 8.5 * u, hx, hy + 9 * u);
    ctx.quadraticCurveTo(hx + 4 * u, hy + 8.5 * u, hx + 9 * u, hy + 10 * u);
    ctx.quadraticCurveTo(hx + 6 * u, hy + 5.5 * u, hx, hy + 7 * u);
    ctx.fill();
  }
  ctx.restore();
}
