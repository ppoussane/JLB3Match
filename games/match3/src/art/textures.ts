import Phaser from 'phaser';
import { ART_CELL, BOARD_PAD, NET_H, TILE_TEX } from '../config';
import type { LevelDef } from '../core/types';
import type { PlayerDef, StadiumDef, TeamDef } from '../content/types';
import { BUS_WIDTH } from '../core/match3';
import { PIECES, type PieceStyle } from '../data/pieces';
import { drawBoardOverlay, drawPitch } from './board';
import {
  GOLD_BALL,
  TAU,
  WHITE_BALL,
  darken,
  drawFootball,
  lighten,
  makeCanvas,
  roundRectPath,
  roundedPoly,
  starPath,
} from './canvas';
import { digits } from '../i18n';
import { FONT_DISPLAY } from './fonts';
import { drawBus, drawDefenderHead, drawFrozen, drawIce, drawObstacleIcon, drawStone, stoneLook } from './obstacles';
import { type BoardPlace, layout } from '../ui/layout';
import { drawBadge, drawTile } from './portrait';
import { drawCrest, drawStadium } from './scenery';

function put(scene: Phaser.Scene, key: string, canvas: HTMLCanvasElement): void {
  if (scene.textures.exists(key)) scene.textures.remove(key);
  scene.textures.addCanvas(key, canvas);
}

/** The players on the tiles for one level: players[i] is on tile type i. */
export interface Lineup {
  team: TeamDef;
  players: PlayerDef[];
}

export const tileKey = (lineup: Lineup, color: number): string => `tile-${lineup.team.id}-${color}-${lineup.players[color]?.id ?? 0}`;
export const bgKey = (stadium: StadiumDef, team: TeamDef): string => `bg-${stadium.id}-${team.id}`;
export const crestKey = (team: TeamDef): string => `crest-${team.id}`;
export const faceKey = (team: TeamDef): string => `face-${team.id}`;
export const photoKey = (url: string): string => `img:${url}`;
/** The copy of a tile-sized texture drawn for boards with this cell size (see ensureBoardArt). */
export const boardKey = (key: string, cell: number): string => `${key}@${cell}`;

/** Uploaded images (player photos, crests, stadium photos) already loaded by loadImages(). */
function image(scene: Phaser.Scene, url: string | null | undefined): CanvasImageSource | null {
  if (!url || !scene.textures.exists(photoKey(url))) return null;
  return scene.textures.get(photoKey(url)).getSourceImage() as CanvasImageSource;
}

/** Loads uploaded images that aren't loaded yet. Images that fail to load are skipped (the drawn art is used). */
export function loadImages(scene: Phaser.Scene, urls: (string | null | undefined)[]): Promise<void> {
  const todo = [...new Set(urls.filter((u): u is string => !!u && !scene.textures.exists(photoKey(u))))];
  if (todo.length === 0) return Promise.resolve();
  return new Promise((resolve) => {
    for (const url of todo) scene.load.image(photoKey(url), url);
    scene.load.once('complete', () => resolve());
    scene.load.start();
  });
}

/** The size in pixels of tile art for a cell size. Even, so it sits on whole pixels when centred. */
const artSize = (cell: number): number => 2 * Math.ceil((TILE_TEX * cell) / ART_CELL / 2);

/** A canvas for tile art at a cell size, drawn on as if it were TILE_TEX wide (or `units`, for bigger art). */
function artCanvas(cell: number, units = TILE_TEX): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const k = cell / ART_CELL;
  const size = 2 * Math.ceil((units * k) / 2);
  const { canvas, ctx } = makeCanvas(size, size);
  ctx.translate(size / 2, size / 2);
  ctx.scale(k, k);
  ctx.translate(-units / 2, -units / 2);
  return { canvas, ctx };
}

function tileTexture(scene: Phaser.Scene, lineup: Lineup, i: number, cell: number): HTMLCanvasElement {
  const { canvas, ctx } = artCanvas(cell);
  const player = lineup.players[i];
  drawTile(ctx, TILE_TEX / 2, TILE_TEX / 2 - 2, 50, PIECES[i], player.face, lineup.team, image(scene, player.photo));
  return canvas;
}

/** Tiles for a line-up: each tile type's colour and shape with its player's head or picture. */
export function ensureLineupTextures(scene: Phaser.Scene, lineup: Lineup): void {
  lineup.players.forEach((_, i) => {
    const key = tileKey(lineup, i);
    if (!scene.textures.exists(key) && PIECES[i]) put(scene, key, tileTexture(scene, lineup, i, ART_CELL));
  });
}

/** Everything that sits on the board, drawn at exactly the size it is shown, so it is sharp at any cell size. */
function ensureBoardArt(scene: Phaser.Scene, lineup: Lineup, cell: number): void {
  const make = (key: string, draw: () => HTMLCanvasElement): void => {
    const k = boardKey(key, cell);
    if (!scene.textures.exists(k)) put(scene, k, draw());
  };
  lineup.players.forEach((_, i) => PIECES[i] && make(tileKey(lineup, i), () => tileTexture(scene, lineup, i, cell)));
  make('ball', () => drawBallTexture(WHITE_BALL, false, cell));
  make('golden', () => drawBallTexture(GOLD_BALL, true, cell));
  make('ov-line', () => drawLineOverlay(cell));
  make('ov-bomb', () => drawBombOverlay(cell));
  make('sel', () => drawSelection(cell));
  for (const hp of [1, 2]) {
    make(`ice-${hp}`, () => drawIce(cell, hp));
    make(`frozen-${hp}`, () => drawFrozen(artSize(cell), hp));
  }
}

/** A team's crest (its uploaded badge when it has one) and its captain's face, for menus. */
export function ensureTeamTextures(scene: Phaser.Scene, team: TeamDef): void {
  const badge = image(scene, team.badge);
  if (!scene.textures.exists(crestKey(team)) || badge) {
    if (badge) {
      const size = 180;
      const { canvas, ctx } = makeCanvas(size, size * 1.15);
      const img = badge as HTMLImageElement;
      const iw = img.naturalWidth || size;
      const ih = img.naturalHeight || size;
      const k = Math.min(size / iw, (size * 1.15) / ih) * 0.94;
      ctx.drawImage(badge, (size - iw * k) / 2, (size * 1.15 - ih * k) / 2, iw * k, ih * k);
      put(scene, crestKey(team), canvas);
    } else put(scene, crestKey(team), drawCrest(team, 180));
  }
  if (!scene.textures.exists(faceKey(team)) && team.players[0]) {
    const size = 150;
    const { canvas, ctx } = makeCanvas(size, size);
    const style: PieceStyle = { name: team.name, color: lighten(team.primary, 0.1), dark: darken(team.primary, 0.45), shape: 'circle' };
    drawBadge(ctx, size / 2, size / 2 - 2, size * 0.42, style, team.players[0].face, team, image(scene, team.players[0].photo));
    put(scene, faceKey(team), canvas);
  }
}

export const cardKey = (team: TeamDef, player: PlayerDef): string => `card-${team.id}-${player.id}-${player.photo ?? ''}`;

/** A squad member's face in a plain round frame in the club colour, for the squad screen. */
export function ensurePlayerCard(scene: Phaser.Scene, team: TeamDef, player: PlayerDef): string {
  const key = cardKey(team, player);
  if (scene.textures.exists(key)) return key;
  const size = 150;
  const { canvas, ctx } = makeCanvas(size, size);
  const style: PieceStyle = { name: team.name, color: lighten(team.primary, 0.1), dark: darken(team.primary, 0.45), shape: 'circle' };
  drawBadge(ctx, size / 2, size / 2 - 2, size * 0.42, style, player.face, team, image(scene, player.photo));
  put(scene, key, canvas);
  return key;
}

/** Screen shape each stadium background was last drawn for. */
const stadiumShape = new Map<string, string>();

/**
 * The stadium background for a team's fans, redrawn when the screen shape changes. Call from a scene's
 * create(), after syncLayout() (and after loadImages() for a stadium with a photo).
 */
export function ensureStadiumTexture(scene: Phaser.Scene, stadium: StadiumDef, team: TeamDef): string {
  const key = bgKey(stadium, team);
  const shape = `${layout.H}:${layout.top}:${stadium.image ?? ''}:${image(scene, stadium.image) ? 1 : 0}`;
  if (stadiumShape.get(key) !== shape || !scene.textures.exists(key)) {
    put(scene, key, drawStadium({ stadium, crowd: team, W: layout.W, H: layout.H, top: layout.top, photo: image(scene, stadium.image) }));
    stadiumShape.set(key, shape);
  }
  return key;
}

/**
 * Textures for a level's board: its two layers (see art/board.ts), 'board-base' (grass in the season's pitch
 * colour, under the pieces) and 'board-over' (the background with a hole per cell and the frame, over them),
 * the goal net, and the pieces and obstacles at the level's cell size.
 */
export function buildBoardTextures(scene: Phaser.Scene, level: LevelDef, lineup: Lineup, at: BoardPlace, background: string, grass: string): void {
  const { x, y, cell } = at;
  const shape = level.board?.shape ?? Array.from({ length: level.rows }, () => '#'.repeat(level.cols));
  put(scene, 'board-base', drawPitch(level.rows, level.cols, cell, grass));
  const bg = scene.textures.get(background).getSourceImage() as CanvasImageSource;
  const height = Math.min(layout.H, Math.ceil(y + level.rows * cell + BOARD_PAD + 34));
  put(scene, 'board-over', drawBoardOverlay({ shape, cell, x, y, width: layout.W, height, background: bg, pad: BOARD_PAD, grass }));
  put(scene, 'goalnet', drawGoalNet(level.cols * cell + 40, NET_H));
  ensureBoardArt(scene, lineup, cell);
}

/** Stone and bus pictures for the hits they have left at a cell size, drawn on first use. */
export function ensureBlockTexture(scene: Phaser.Scene, type: 'stone' | 'bus', hp: number, maxHp: number, cell: number): string {
  const key = boardKey(type === 'stone' ? `stone-${stoneLook(hp, maxHp)}` : `bus-${maxHp}-${hp}`, cell);
  if (!scene.textures.exists(key)) put(scene, key, type === 'stone' ? drawStone(artSize(cell), stoneLook(hp, maxHp)) : drawBus(cell, BUS_WIDTH, maxHp, hp));
  return key;
}

/** Everything that does not depend on the chosen team. */
export function buildCommonTextures(scene: Phaser.Scene): void {
  put(scene, 'ball', drawBallTexture(WHITE_BALL, false));
  put(scene, 'golden', drawBallTexture(GOLD_BALL, true));
  put(scene, 'sel', drawSelection());
  for (const type of ['ice', 'frozen', 'stone', 'bus'] as const) put(scene, `ic-${type}`, drawObstacleIcon(type, 96));
  put(scene, 'p-head', drawDefenderHead(56));
  drawParticles(scene);
  drawIcons(scene);
  drawButtons(scene);
}

// ------------------------------------------------------------------ pieces

function drawBallTexture(style: typeof WHITE_BALL, golden: boolean, cell = ART_CELL): HTMLCanvasElement {
  const { canvas, ctx } = artCanvas(cell);
  const c = TILE_TEX / 2;
  if (golden) {
    const glow = ctx.createRadialGradient(c, c, 20, c, c, 64);
    glow.addColorStop(0, 'rgba(255,220,90,0.9)');
    glow.addColorStop(1, 'rgba(255,200,40,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, TILE_TEX, TILE_TEX);
  } else {
    ctx.beginPath();
    ctx.ellipse(c, c + 42, 34, 9, 0, 0, TAU);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fill();
  }
  drawFootball(ctx, c, c - 2, golden ? 44 : 43, style);
  if (golden) {
    ctx.fillStyle = '#fffbe0';
    for (const [x, y, s] of [
      [32, 30, 9],
      [96, 40, 6],
      [90, 96, 7],
    ]) {
      starPath(ctx, x, y, s, s * 0.35);
      ctx.fill();
    }
  }
  return canvas;
}

function drawLineOverlay(cell: number): HTMLCanvasElement {
  const { canvas, ctx } = artCanvas(cell);
  const c = TILE_TEX / 2;
  // translucent band across the middle
  const band = ctx.createLinearGradient(0, c - 12, 0, c + 12);
  band.addColorStop(0, 'rgba(255,255,255,0)');
  band.addColorStop(0.5, 'rgba(255,255,255,0.55)');
  band.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = band;
  ctx.fillRect(8, c - 12, TILE_TEX - 16, 24);
  // arrows
  ctx.shadowColor = 'rgba(255,255,255,0.95)';
  ctx.shadowBlur = 8;
  for (const dir of [-1, 1]) {
    for (const off of [0, 14]) {
      const tip = c + dir * (60 - off);
      ctx.beginPath();
      ctx.moveTo(tip, c);
      ctx.lineTo(tip - dir * 16, c - 15);
      ctx.lineTo(tip - dir * 16, c + 15);
      ctx.closePath();
      ctx.fillStyle = off === 0 ? '#ffffff' : 'rgba(255,255,255,0.75)';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(10,20,50,0.6)';
      ctx.stroke();
    }
  }
  return canvas;
}

function drawBombOverlay(cell: number): HTMLCanvasElement {
  const { canvas, ctx } = artCanvas(cell);
  const c = TILE_TEX / 2;
  ctx.shadowColor = 'rgba(255,255,255,1)';
  ctx.shadowBlur = 10;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  // dashed ring (rotated by the view for life)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    ctx.beginPath();
    ctx.arc(c, c, 57, a + 0.12, a + TAU / 8 - 0.12);
    ctx.stroke();
  }
  ctx.fillStyle = '#fff6c2';
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    starPath(ctx, c + Math.cos(a) * 57, c + Math.sin(a) * 57, 10, 4);
    ctx.fill();
  }
  ctx.shadowBlur = 0;
  drawFootball(ctx, c + 36, c + 36, 15, WHITE_BALL);
  return canvas;
}

function drawSelection(cell = ART_CELL): HTMLCanvasElement {
  const size = 150;
  const { canvas, ctx } = artCanvas(cell, size);
  ctx.shadowColor = 'rgba(255,255,255,1)';
  ctx.shadowBlur = 16;
  roundRectPath(ctx, 14, 14, size - 28, size - 28, 30);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 7;
  ctx.stroke();
  return canvas;
}

// ------------------------------------------------------------------ goal net

function drawGoalNet(w: number, h: number): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(w, h);
  const inset = 70;
  // net (perspective trapezoid)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(10, 6);
  ctx.lineTo(w - 10, 6);
  ctx.lineTo(w - inset, h - 8);
  ctx.lineTo(inset, h - 8);
  ctx.closePath();
  ctx.fillStyle = 'rgba(10,25,20,0.55)';
  ctx.fill();
  ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,0.32)';
  ctx.lineWidth = 2;
  for (let x = -h; x < w + h; x += 26) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + h, h);
    ctx.moveTo(x + h, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  ctx.restore();
  // posts and crossbar
  ctx.strokeStyle = '#f4f7ff';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(10, 8);
  ctx.lineTo(inset, h - 10);
  ctx.lineTo(w - inset, h - 10);
  ctx.lineTo(w - 10, 8);
  ctx.stroke();
  return canvas;
}

// ------------------------------------------------------------------ particles

function drawParticles(scene: Phaser.Scene): void {
  {
    const { canvas, ctx } = makeCanvas(48, 48);
    const g = ctx.createRadialGradient(24, 24, 0, 24, 24, 24);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.8)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 48, 48);
    put(scene, 'p-spark', canvas);
  }
  {
    const { canvas, ctx } = makeCanvas(48, 48);
    ctx.shadowColor = 'rgba(255,255,255,0.9)';
    ctx.shadowBlur = 6;
    ctx.fillStyle = '#ffffff';
    starPath(ctx, 24, 25, 19, 8, 2);
    ctx.fill();
    put(scene, 'p-star', canvas);
  }
  {
    const { canvas, ctx } = makeCanvas(22, 12);
    roundRectPath(ctx, 1, 1, 20, 10, 3);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    put(scene, 'p-confetti', canvas);
  }
  {
    const { canvas, ctx } = makeCanvas(200, 200);
    ctx.shadowColor = 'rgba(255,255,255,1)';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(100, 100, 84, 0, TAU);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 10;
    ctx.stroke();
    put(scene, 'p-ring', canvas);
  }
  {
    const { canvas, ctx } = makeCanvas(256, 96);
    const g = ctx.createLinearGradient(0, 0, 0, 96);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.38, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.5, 'rgba(255,255,255,1)');
    g.addColorStop(0.62, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 96);
    put(scene, 'p-beam', canvas);
  }
  {
    const { canvas, ctx } = makeCanvas(256, 256);
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    put(scene, 'p-glow', canvas);
  }
  {
    // A splinter: light on one side, so it glints as it turns.
    const { canvas, ctx } = makeCanvas(26, 26);
    ctx.beginPath();
    ctx.moveTo(4, 15);
    ctx.lineTo(12, 2);
    ctx.lineTo(23, 10);
    ctx.lineTo(17, 24);
    ctx.closePath();
    ctx.fillStyle = '#dfe3ea';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(12, 2);
    ctx.lineTo(23, 10);
    ctx.lineTo(13, 14);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    put(scene, 'p-shard', canvas);
  }
  {
    // A puff of smoke or dust.
    const { canvas, ctx } = makeCanvas(96, 96);
    const g = ctx.createRadialGradient(44, 40, 4, 48, 48, 47);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.6)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 96, 96);
    put(scene, 'p-puff', canvas);
  }
  {
    // The tail of a shot: bright at the right end, where the ball is.
    const { canvas, ctx } = makeCanvas(256, 64);
    const g = ctx.createLinearGradient(0, 0, 256, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.7, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,1)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 32);
    ctx.quadraticCurveTo(150, 8, 228, 4);
    ctx.arc(226, 32, 28, -Math.PI / 2, Math.PI / 2);
    ctx.quadraticCurveTo(150, 56, 0, 32);
    ctx.fill();
    put(scene, 'p-comet', canvas);
  }
  {
    // Light rays from the middle.
    const { canvas, ctx } = makeCanvas(384, 384);
    const g = ctx.createRadialGradient(192, 192, 10, 192, 192, 190);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.4)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      const w = i % 2 ? 0.07 : 0.14;
      ctx.beginPath();
      ctx.moveTo(192, 192);
      ctx.arc(192, 192, 190, a - w, a + w);
      ctx.closePath();
      ctx.fill();
    }
    put(scene, 'p-rays', canvas);
  }
}

// ------------------------------------------------------------------ icons

function icon(scene: Phaser.Scene, key: string, size: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void): void {
  const { canvas, ctx } = makeCanvas(size, size);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  draw(ctx, size);
  put(scene, key, canvas);
}

function drawIcons(scene: Phaser.Scene): void {
  icon(scene, 'ic-star', 96, (ctx, s) => {
    ctx.shadowColor = 'rgba(0,0,0,0.4)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 3;
    starPath(ctx, s / 2, s / 2 + 3, s * 0.46, s * 0.22, 6);
    const g = ctx.createLinearGradient(0, 0, 0, s);
    g.addColorStop(0, '#fff3a6');
    g.addColorStop(0.5, '#ffcf3a');
    g.addColorStop(1, '#f39c12');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#8a4b00';
    ctx.stroke();
  });
  icon(scene, 'ic-star-off', 96, (ctx, s) => {
    starPath(ctx, s / 2, s / 2 + 3, s * 0.46, s * 0.22, 6);
    ctx.fillStyle = '#1a2a52';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#3a4f86';
    ctx.stroke();
  });
  icon(scene, 'ic-pause', 96, (ctx, s) => {
    ctx.fillStyle = '#ffffff';
    roundRectPath(ctx, s * 0.28, s * 0.24, s * 0.16, s * 0.52, 6);
    ctx.fill();
    roundRectPath(ctx, s * 0.56, s * 0.24, s * 0.16, s * 0.52, 6);
    ctx.fill();
  });
  const speaker = (ctx: CanvasRenderingContext2D, s: number): void => {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(s * 0.18, s * 0.4);
    ctx.lineTo(s * 0.32, s * 0.4);
    ctx.lineTo(s * 0.5, s * 0.24);
    ctx.lineTo(s * 0.5, s * 0.76);
    ctx.lineTo(s * 0.32, s * 0.6);
    ctx.lineTo(s * 0.18, s * 0.6);
    ctx.closePath();
    ctx.fill();
  };
  icon(scene, 'ic-sound', 96, (ctx, s) => {
    speaker(ctx, s);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(s * 0.5, s * 0.5, s * 0.16, -0.8, 0.8);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(s * 0.5, s * 0.5, s * 0.3, -0.8, 0.8);
    ctx.stroke();
  });
  icon(scene, 'ic-mute', 96, (ctx, s) => {
    speaker(ctx, s);
    ctx.strokeStyle = '#ff6b6b';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(s * 0.6, s * 0.36);
    ctx.lineTo(s * 0.84, s * 0.64);
    ctx.moveTo(s * 0.84, s * 0.36);
    ctx.lineTo(s * 0.6, s * 0.64);
    ctx.stroke();
  });
  icon(scene, 'ic-home', 96, (ctx, s) => {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    roundedPoly(
      ctx,
      [
        { x: s * 0.5, y: s * 0.18 },
        { x: s * 0.84, y: s * 0.48 },
        { x: s * 0.74, y: s * 0.48 },
        { x: s * 0.74, y: s * 0.8 },
        { x: s * 0.26, y: s * 0.8 },
        { x: s * 0.26, y: s * 0.48 },
        { x: s * 0.16, y: s * 0.48 },
      ],
      4,
    );
    ctx.fill();
    ctx.fillStyle = '#16264d';
    roundRectPath(ctx, s * 0.43, s * 0.58, s * 0.14, s * 0.22, 3);
    ctx.fill();
  });
  icon(scene, 'ic-lock', 96, (ctx, s) => {
    ctx.strokeStyle = '#c9d3ea';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(s * 0.5, s * 0.42, s * 0.17, Math.PI, 0);
    ctx.lineTo(s * 0.67, s * 0.5);
    ctx.moveTo(s * 0.33, s * 0.5);
    ctx.lineTo(s * 0.33, s * 0.42);
    ctx.stroke();
    roundRectPath(ctx, s * 0.24, s * 0.46, s * 0.52, s * 0.38, 9);
    ctx.fillStyle = '#c9d3ea';
    ctx.fill();
    ctx.fillStyle = '#4a5a80';
    ctx.beginPath();
    ctx.arc(s * 0.5, s * 0.62, s * 0.06, 0, TAU);
    ctx.fill();
  });
  icon(scene, 'ic-coin', 96, (ctx, s) => {
    const g = ctx.createLinearGradient(0, 0, 0, s);
    g.addColorStop(0, '#fff0a0');
    g.addColorStop(1, '#e39b0b');
    ctx.beginPath();
    ctx.arc(s / 2, s / 2, s * 0.42, 0, TAU);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#9a5b00';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(s / 2, s / 2, s * 0.31, 0, TAU);
    ctx.strokeStyle = 'rgba(154,91,0,0.6)';
    ctx.stroke();
    starPath(ctx, s / 2, s / 2 + 2, s * 0.2, s * 0.09, 2);
    ctx.fillStyle = '#c47a00';
    ctx.fill();
  });
  icon(scene, 'ic-clock', 120, (ctx, s) => drawStopwatch(ctx, s));
  icon(scene, 'ic-moves', 120, (ctx, s) => drawBoot(ctx, s, false));
  icon(scene, 'ic-moves-plus', 120, (ctx, s) => drawBoot(ctx, s, true));
  icon(scene, 'ic-card', 120, (ctx, s) => {
    ctx.save();
    ctx.translate(s / 2, s / 2);
    ctx.rotate(0.22);
    ctx.shadowColor = 'rgba(0,0,0,0.4)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 4;
    roundRectPath(ctx, -s * 0.24, -s * 0.34, s * 0.48, s * 0.68, 10);
    const g = ctx.createLinearGradient(0, -s * 0.34, 0, s * 0.34);
    g.addColorStop(0, '#ff5a5a');
    g.addColorStop(1, '#c4121f');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.restore();
  });
  icon(scene, 'ic-sub', 120, (ctx, s) => {
    roundRectPath(ctx, s * 0.14, s * 0.18, s * 0.72, s * 0.64, 14);
    ctx.fillStyle = '#10182e';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#c9d3ea';
    ctx.stroke();
    const arrow = (x: number, up: boolean, color: string): void => {
      ctx.fillStyle = color;
      ctx.beginPath();
      const y0 = up ? s * 0.3 : s * 0.7;
      const dir = up ? 1 : -1;
      ctx.moveTo(x, y0);
      ctx.lineTo(x + s * 0.12, y0 + dir * s * 0.16);
      ctx.lineTo(x + s * 0.05, y0 + dir * s * 0.16);
      ctx.lineTo(x + s * 0.05, y0 + dir * s * 0.4);
      ctx.lineTo(x - s * 0.05, y0 + dir * s * 0.4);
      ctx.lineTo(x - s * 0.05, y0 + dir * s * 0.16);
      ctx.lineTo(x - s * 0.12, y0 + dir * s * 0.16);
      ctx.closePath();
      ctx.fill();
    };
    arrow(s * 0.36, true, '#3ddc6a');
    arrow(s * 0.64, false, '#ff4d5a');
  });
  icon(scene, 'ic-kick', 120, (ctx, s) => {
    // A ball struck hard: speed lines behind it.
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 7;
    for (const [y, len] of [
      [0.36, 0.3],
      [0.52, 0.4],
      [0.68, 0.26],
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(s * 0.08, s * y);
      ctx.lineTo(s * (0.08 + len), s * y);
      ctx.stroke();
    }
    drawFootball(ctx, s * 0.64, s * 0.52, s * 0.3, WHITE_BALL);
  });
  icon(scene, 'ic-shop', 120, (ctx, s) => {
    // A kit bag with a coin on it.
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#ffe066';
    ctx.beginPath();
    ctx.arc(s / 2, s * 0.36, s * 0.16, Math.PI, 0);
    ctx.stroke();
    roundRectPath(ctx, s * 0.16, s * 0.34, s * 0.68, s * 0.52, 14);
    const g = ctx.createLinearGradient(0, s * 0.34, 0, s * 0.86);
    g.addColorStop(0, '#ff8a3a');
    g.addColorStop(1, '#d9480f');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#7a2500';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(s / 2, s * 0.6, s * 0.14, 0, TAU);
    ctx.fillStyle = '#ffe066';
    ctx.fill();
    ctx.strokeStyle = '#9a5b00';
    ctx.lineWidth = 3;
    ctx.stroke();
  });
  icon(scene, 'ic-seasons', 96, (ctx, s) => {
    // Four tiles.
    const g = s * 0.08;
    const w = (s - 3 * g) / 2;
    const colors = ['#ffcf3a', '#3ddc6a', '#4fb3ff', '#ff7a8a'];
    for (let i = 0; i < 4; i++) {
      roundRectPath(ctx, g + (i % 2) * (w + g), g + Math.floor(i / 2) * (w + g), w, w, 8);
      ctx.fillStyle = colors[i];
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.stroke();
    }
  });
  icon(scene, 'ic-flame', 96, (ctx, s) => {
    const flame = (scale: number, color: string): void => {
      ctx.save();
      ctx.translate(s / 2, s * 0.92);
      ctx.scale(scale, scale);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(-s * 0.36, -s * 0.02, -s * 0.38, -s * 0.42, -s * 0.06, -s * 0.84);
      ctx.bezierCurveTo(-s * 0.04, -s * 0.56, s * 0.16, -s * 0.58, s * 0.14, -s * 0.36);
      ctx.bezierCurveTo(s * 0.22, -s * 0.46, s * 0.3, -s * 0.5, s * 0.28, -s * 0.62);
      ctx.bezierCurveTo(s * 0.44, -s * 0.4, s * 0.38, -s * 0.04, 0, 0);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.restore();
    };
    flame(1, '#ff4d1a');
    flame(0.62, '#ffb02e');
    flame(0.32, '#fff2a8');
  });
  icon(scene, 'ic-check', 96, (ctx, s) => {
    ctx.beginPath();
    ctx.arc(s / 2, s / 2, s * 0.42, 0, TAU);
    ctx.fillStyle = '#2ecc71';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#0d6b35';
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(s * 0.3, s * 0.52);
    ctx.lineTo(s * 0.44, s * 0.66);
    ctx.lineTo(s * 0.7, s * 0.36);
    ctx.stroke();
  });
  icon(scene, 'ic-trophy', 160, (ctx, s) => {
    const g = ctx.createLinearGradient(0, 0, 0, s);
    g.addColorStop(0, '#fff3a6');
    g.addColorStop(0.5, '#ffc93a');
    g.addColorStop(1, '#d68400');
    ctx.fillStyle = g;
    ctx.strokeStyle = '#8a4b00';
    ctx.lineWidth = 5;
    // handles
    ctx.beginPath();
    ctx.arc(s * 0.26, s * 0.34, s * 0.12, Math.PI * 0.5, Math.PI * 1.5);
    ctx.moveTo(s * 0.74, s * 0.22);
    ctx.arc(s * 0.74, s * 0.34, s * 0.12, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.lineWidth = 9;
    ctx.strokeStyle = '#d68400';
    ctx.stroke();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#8a4b00';
    ctx.beginPath();
    ctx.moveTo(s * 0.26, s * 0.16);
    ctx.lineTo(s * 0.74, s * 0.16);
    ctx.quadraticCurveTo(s * 0.74, s * 0.6, s * 0.5, s * 0.62);
    ctx.quadraticCurveTo(s * 0.26, s * 0.6, s * 0.26, s * 0.16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(s * 0.44, s * 0.6, s * 0.12, s * 0.14);
    roundRectPath(ctx, s * 0.3, s * 0.72, s * 0.4, s * 0.12, 5);
    ctx.fill();
    ctx.stroke();
    starPath(ctx, s * 0.5, s * 0.36, s * 0.1, s * 0.045, 1);
    ctx.fillStyle = '#fffbe0';
    ctx.fill();
  });
  icon(scene, 'ic-gift', 160, (ctx, s) => {
    ctx.shadowColor = 'rgba(0,0,0,0.4)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 5;
    roundRectPath(ctx, s * 0.16, s * 0.42, s * 0.68, s * 0.46, 10);
    ctx.fillStyle = '#e8343f';
    ctx.fill();
    ctx.shadowColor = 'transparent';
    roundRectPath(ctx, s * 0.1, s * 0.3, s * 0.8, s * 0.16, 8);
    ctx.fillStyle = '#ff5964';
    ctx.fill();
    ctx.fillStyle = '#ffd54f';
    ctx.fillRect(s * 0.44, s * 0.3, s * 0.12, s * 0.58);
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#ffd54f';
    ctx.beginPath();
    ctx.ellipse(s * 0.38, s * 0.22, s * 0.1, s * 0.07, 0.5, 0, TAU);
    ctx.moveTo(s * 0.72, s * 0.22);
    ctx.ellipse(s * 0.62, s * 0.22, s * 0.1, s * 0.07, -0.5, 0, TAU);
    ctx.stroke();
  });
  icon(scene, 'ic-ball', 96, (ctx, s) => drawFootball(ctx, s / 2, s / 2, s * 0.42, WHITE_BALL));
}

function drawStopwatch(ctx: CanvasRenderingContext2D, s: number): void {
  const cx = s / 2;
  const cy = s * 0.56;
  const r = s * 0.33;
  ctx.fillStyle = '#c9d3ea';
  roundRectPath(ctx, cx - s * 0.08, cy - r - s * 0.16, s * 0.16, s * 0.1, 4);
  ctx.fill();
  ctx.fillRect(cx - s * 0.035, cy - r - s * 0.08, s * 0.07, s * 0.08);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  const g = ctx.createLinearGradient(0, cy - r, 0, cy + r);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(1, '#c9d3ea');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = s * 0.06;
  ctx.strokeStyle = '#ffcf3a';
  ctx.stroke();
  ctx.strokeStyle = '#16264d';
  ctx.lineWidth = s * 0.05;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx, cy - r * 0.62);
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + r * 0.45, cy + r * 0.2);
  ctx.stroke();
}

/** A football boot seen from the side: the symbol for moves. `plus` adds a green +5 badge (Extra Moves). */
function drawBoot(ctx: CanvasRenderingContext2D, s: number, plus: boolean): void {
  const ink = '#16264d';
  ctx.save();
  if (plus) ctx.translate(-s * 0.05, s * 0.07);
  ctx.fillStyle = ink;
  for (const x of [0.2, 0.34, 0.6, 0.78]) {
    roundRectPath(ctx, s * (x - 0.035), s * 0.67, s * 0.07, s * 0.09, s * 0.015);
    ctx.fill();
  }
  ctx.fillStyle = '#2a3a66';
  roundRectPath(ctx, s * 0.1, s * 0.62, s * 0.84, s * 0.08, s * 0.03);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(s * 0.12, s * 0.64);
  ctx.lineTo(s * 0.12, s * 0.36);
  ctx.quadraticCurveTo(s * 0.13, s * 0.26, s * 0.24, s * 0.26);
  ctx.lineTo(s * 0.36, s * 0.27);
  ctx.quadraticCurveTo(s * 0.42, s * 0.36, s * 0.5, s * 0.4);
  ctx.quadraticCurveTo(s * 0.66, s * 0.45, s * 0.8, s * 0.48);
  ctx.quadraticCurveTo(s * 0.95, s * 0.52, s * 0.93, s * 0.64);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, s * 0.26, 0, s * 0.64);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(1, '#c9d3ea');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = s * 0.045;
  ctx.strokeStyle = ink;
  ctx.stroke();
  ctx.strokeStyle = '#2ecc71';
  ctx.lineWidth = s * 0.065;
  ctx.beginPath();
  ctx.moveTo(s * 0.22, s * 0.55);
  ctx.quadraticCurveTo(s * 0.44, s * 0.48, s * 0.66, s * 0.55);
  ctx.stroke();
  ctx.strokeStyle = ink;
  ctx.lineWidth = s * 0.03;
  for (const [x, y] of [[0.4, 0.36], [0.47, 0.41], [0.54, 0.445]]) {
    ctx.beginPath();
    ctx.moveTo(s * (x - 0.03), s * (y + 0.03));
    ctx.lineTo(s * (x + 0.03), s * (y - 0.03));
    ctx.stroke();
  }
  ctx.restore();
  if (plus) {
    const bx = s * 0.76;
    const by = s * 0.24;
    ctx.beginPath();
    ctx.arc(bx, by, s * 0.2, 0, TAU);
    ctx.fillStyle = '#2ecc71';
    ctx.fill();
    ctx.lineWidth = s * 0.035;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = `${Math.round(s * 0.21)}px ${FONT_DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(digits('+5'), bx, by + s * 0.012);
  }
}

// ------------------------------------------------------------------ buttons

function drawButtons(scene: Phaser.Scene): void {
  const pill = (key: string, w: number, h: number, top: string, bottom: string): void => {
    const edge = 12;
    const { canvas, ctx } = makeCanvas(w, h + edge);
    const r = h / 2;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 6;
    roundRectPath(ctx, 4, edge, w - 8, h - 8, r - 4);
    ctx.fillStyle = darken(bottom, 0.35);
    ctx.fill();
    ctx.restore();
    roundRectPath(ctx, 4, 4, w - 8, h - 8, r - 4);
    const g = ctx.createLinearGradient(0, 4, 0, h - 4);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    ctx.fillStyle = g;
    ctx.fill();
    roundRectPath(ctx, 22, 12, w - 44, (h - 8) * 0.4, (h - 8) * 0.2);
    ctx.fillStyle = 'rgba(255,255,255,0.32)';
    ctx.fill();
    roundRectPath(ctx, 4, 4, w - 8, h - 8, r - 4);
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.stroke();
    put(scene, key, canvas);
  };
  pill('btn-green', 460, 132, '#7cf27c', '#1ea83c');
  pill('btn-gold', 460, 132, '#ffe58a', '#f0a500');
  pill('btn-blue', 460, 132, '#7cc4ff', '#1f6fe0');
  pill('btn-red', 460, 132, '#ff8a8a', '#d92a3a');
  pill('btn-navy', 460, 132, '#33497f', '#18264d');
  // Wide ones for the main button of a screen.
  pill('btnw-green', 760, 150, '#7cf27c', '#1ea83c');
  pill('btnw-gold', 760, 150, '#ffe58a', '#f0a500');
  pill('btnw-blue', 760, 150, '#7cc4ff', '#1f6fe0');

  const round = (key: string, size: number, top: string, bottom: string): void => {
    const edge = 10;
    const { canvas, ctx } = makeCanvas(size, size + edge);
    const c = size / 2;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 6;
    ctx.beginPath();
    ctx.arc(c, c + edge - 2, c - 6, 0, TAU);
    ctx.fillStyle = darken(bottom, 0.4);
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.arc(c, c, c - 6, 0, TAU);
    const g = ctx.createLinearGradient(0, 0, 0, size);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(c, c - size * 0.2, size * 0.28, size * 0.14, 0, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fill();
    put(scene, key, canvas);
  };
  round('rbtn', 128, '#33497f', '#16244a');
  round('rbtn-big', 170, '#3b5491', '#16244a');
  round('node-gold', 170, '#ffe58a', '#e89a00');
  round('node-green', 170, '#8af58a', '#1ea83c');
  round('node-gray', 170, '#7a86a8', '#39436a');
}
