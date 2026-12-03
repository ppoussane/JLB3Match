/** Live previews drawn with the game's own Canvas 2D art (no Phaser). */
import { type DependencyList, useEffect, useRef } from 'react';
import { drawTile, shapePath } from '@game/art/portrait';
import { drawPitch } from '@game/art/board';
import { drawCrest, drawStadium } from '@game/art/scenery';
import { BUS_WIDTH, boardOf } from '@game/content/board';
import type { Kit, PlayerFace, StadiumDef } from '@game/content/types';
import type { LevelDef } from '@game/core/types';
import { PIECES, type PieceStyle } from '@game/data/pieces';
import { useDebounced, useFontsReady, useImage } from '../lib/hooks';

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

/** A canvas of `width` x `height` CSS pixels, drawn sharp on high-density screens. */
export function CanvasView({ width, height, draw, deps, className, title }: { width: number; height: number; draw: Draw; deps: DependencyList; className?: string; title?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(width * dpr);
    c.height = Math.round(height * dpr);
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    draw(ctx, width, height);
  }, [width, height, ...deps]);
  return <canvas ref={ref} className={className} style={{ width, height }} title={title} role="img" aria-label={title} />;
}

export interface CrestTeam extends Kit {
  short: string;
  badge?: string | null;
}

/** The club crest: the uploaded one, or the one the game draws from the kit. */
export function Crest({ team, size = 48 }: { team: CrestTeam; size?: number }) {
  const fonts = useFontsReady();
  if (team.badge) return <img className="crest-img" src={team.badge} alt="" style={{ width: size, height: size * 1.15, objectFit: 'contain' }} />;
  return (
    <CanvasView
      width={size}
      height={size * 1.15}
      deps={[fonts, team.primary, team.secondary, team.trim, team.pattern, team.short]}
      draw={(ctx, w, h) => ctx.drawImage(drawCrest(team, size * 2), 0, 0, w, h)}
    />
  );
}

/** One board tile as the game draws it: the player's head on a tile type's colour and shape. */
export function Tile({ piece, face, kit, photo, size = 72 }: { piece: PieceStyle; face: PlayerFace; kit: Kit; photo?: string | null; size?: number }) {
  const img = useImage(photo);
  return (
    <CanvasView
      width={size}
      height={size}
      title={piece.name}
      deps={[piece, JSON.stringify(face), kit.primary, kit.secondary, kit.trim, kit.pattern, img]}
      draw={(ctx, w, h) => drawTile(ctx, w / 2, h / 2 - h * 0.02, w * 0.42, piece, face, kit, img)}
    />
  );
}

/** A corner of the game's pitch in a season's grass colour, with two tiles on it. */
export function MiniPitch({ grass, width = 150 }: { grass: string; width?: number }) {
  const ok = /^#[0-9a-f]{6}$/i.test(grass);
  const height = Math.round(width / 2);
  return (
    <CanvasView
      width={width}
      height={height}
      className="mini-pitch"
      title="The pitch in the game"
      deps={[ok ? grass : '']}
      draw={(ctx, w, h) => {
        if (!ok) return;
        const art = drawPitch(9, 9, 60, grass);
        ctx.drawImage(art, 0, 0, art.width, art.width / 2, 0, 0, w, h);
      }}
    />
  );
}

/** The frame shape and colour of a tile type, as a small icon. */
export function PieceIcon({ index, size = 22 }: { index: number; size?: number }) {
  const piece = PIECES[index];
  return (
    <CanvasView
      width={size}
      height={size}
      title={piece?.name}
      deps={[index]}
      draw={(ctx, w, h) => {
        if (!piece) return;
        shapePath(ctx, piece.shape, w / 2, h / 2, w * 0.4);
        ctx.fillStyle = piece.color;
        ctx.fill();
        ctx.lineWidth = Math.max(1.5, w * 0.08);
        ctx.strokeStyle = piece.dark;
        ctx.stroke();
      }}
    />
  );
}

/** The stadium as the game draws it, scaled down. Redraws shortly after the last change. */
export function StadiumView({ stadium, crowd, width = 216 }: { stadium: StadiumDef; crowd: CrestTeam; width?: number }) {
  const fonts = useFontsReady();
  const photo = useImage(stadium.image);
  const key = useDebounced(JSON.stringify([stadium, crowd.primary, crowd.secondary, crowd.trim, crowd.pattern, crowd.short]), 120);
  const W = 1080;
  const H = 1920;
  const height = Math.round((width * H) / W);
  return (
    <CanvasView
      width={width}
      height={height}
      className="stadium-canvas"
      deps={[key, fonts, photo]}
      draw={(ctx, w, h) => {
        const [s, primary, secondary, trim, pattern, short] = JSON.parse(key) as [StadiumDef, string, string, string, Kit['pattern'], string];
        const art = drawStadium({ stadium: s, crowd: { primary, secondary, trim, pattern, short }, W, H, photo });
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(art, 0, 0, w, h);
      }}
    />
  );
}

/** A small picture of a level's board: its shape and what is on it. */
export function MiniBoard({ level, size = 54 }: { level: Pick<LevelDef, 'rows' | 'cols' | 'board'>; size?: number }) {
  const board = boardOf(level);
  return (
    <CanvasView
      width={size}
      height={size}
      className="mini-board"
      deps={[JSON.stringify(board)]}
      draw={(ctx, w) => {
        const rows = board.shape.length;
        const cols = board.shape[0]?.length ?? 0;
        const cell = w / Math.max(rows, cols, 1);
        // A board that isn't square goes in the middle.
        ctx.save();
        ctx.translate((w - cols * cell) / 2, (w - rows * cell) / 2);
        board.shape.forEach((row, r) =>
          [...row].forEach((ch, c) => {
            if (ch !== '#') return;
            ctx.fillStyle = (r + c) % 2 ? '#2f9e52' : '#278a46';
            ctx.fillRect(c * cell, r * cell, cell, cell);
          }),
        );
        for (const it of board.items) {
          const x = it.c * cell;
          const y = it.r * cell;
          if (it.type === 'ice') {
            ctx.fillStyle = it.hp > 1 ? 'rgba(170,225,255,0.95)' : 'rgba(200,238,255,0.7)';
            ctx.fillRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
          } else if (it.type === 'frozen') {
            ctx.strokeStyle = '#e8f8ff';
            ctx.lineWidth = Math.max(1, cell * 0.18);
            ctx.strokeRect(x + cell * 0.2, y + cell * 0.2, cell * 0.6, cell * 0.6);
          } else if (it.type === 'stone') {
            ctx.fillStyle = it.hp > 1 ? '#5b6270' : '#8a919e';
            ctx.beginPath();
            ctx.arc(x + cell / 2, y + cell / 2, cell * 0.42, 0, Math.PI * 2);
            ctx.fill();
          } else if (it.type === 'bus') {
            ctx.fillStyle = '#ffcf3a';
            ctx.fillRect(x + cell * 0.08, y + cell * 0.18, cell * BUS_WIDTH - cell * 0.16, cell * 0.64);
          }
        }
        ctx.restore();
      }}
    />
  );
}
