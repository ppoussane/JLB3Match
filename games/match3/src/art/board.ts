/**
 * The pitch under the pieces and the frame around a board of any shape, drawn with the Canvas 2D API.
 *
 * The board is two layers: the grass below the pieces, and an overlay above them that holds the stadium
 * background with a hole cut for every cell, plus the frame around the shape. Pieces are only visible
 * through the holes, so new pieces slide in from the edge of the shape and pieces falling through a gap
 * in the shape disappear and come out the other side.
 */
import { DEFAULT_PITCH } from '../content/types';
import type { Pos } from '../core/types';
import { TAU, darken, makeCanvas, mix, roundRectPath } from './canvas';

const cellsOf = (shape: string[]): Pos[] => {
  const out: Pos[] = [];
  shape.forEach((row, r) => [...row].forEach((ch, c) => ch === '#' && out.push({ r, c })));
  return out;
};

/** Mown grass in the `grass` colour with pitch markings, `cols x cell` by `rows x cell`. */
export function drawPitch(rows: number, cols: number, cell: number, grass: string = DEFAULT_PITCH): HTMLCanvasElement {
  const gw = cols * cell;
  const gh = rows * cell;
  const { canvas, ctx } = makeCanvas(gw, gh);
  for (let c = 0; c < cols; c++) {
    ctx.fillStyle = c % 2 === 0 ? grass : darken(grass, 0.1);
    ctx.fillRect(c * cell, 0, cell, gh);
  }
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      if ((r + c) % 2 === 0) continue;
      ctx.fillStyle = 'rgba(255,255,255,0.045)';
      ctx.fillRect(c * cell, r * cell, cell, cell);
    }
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, gh / 2);
  ctx.lineTo(gw, gh / 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(gw / 2, gh / 2, cell * 1.25, 0, TAU);
  ctx.stroke();
  ctx.strokeRect(gw * 0.22, -4, gw * 0.56, cell * 1.3);
  ctx.strokeRect(gw * 0.22, gh - cell * 1.3 + 4, gw * 0.56, cell * 1.3);
  const vig = ctx.createRadialGradient(gw / 2, gh / 2, gw * 0.35, gw / 2, gh / 2, gw * 0.75);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.25)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, gw, gh);
  return canvas;
}

export interface OverlayOpts {
  shape: string[];
  cell: number;
  /** Top-left corner of the board's first cell, in canvas units. */
  x: number;
  y: number;
  /** Size of the overlay canvas: the screen width, and down to just below the board. */
  width: number;
  height: number;
  /** The screen's background, drawn where there are no cells. */
  background: CanvasImageSource;
  /** How far the frame reaches out from the cells. */
  pad: number;
  /** The pitch colour; the frame is drawn in darker shades of it. */
  grass?: string;
}

/** The background with a hole for every cell and a frame drawn round the shape (see the file comment). */
export function drawBoardOverlay(o: OverlayOpts): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(o.width, o.height);
  ctx.drawImage(o.background, 0, 0, o.width, o.height, 0, 0, o.width, o.height);
  const cells = cellsOf(o.shape);

  // The frame: the cells grown by a few widths, each in one solid colour, so overlaps merge cleanly.
  const frame = makeCanvas(o.width, o.height);
  const f = frame.ctx;
  const grow = (e: number, color: string): void => {
    f.fillStyle = color;
    for (const p of cells) {
      roundRectPath(f, o.x + p.c * o.cell - e, o.y + p.r * o.cell - e, o.cell + 2 * e, o.cell + 2 * e, Math.max(2, e));
      f.fill();
    }
  };
  const grass = o.grass ?? DEFAULT_PITCH;
  const edge = darken(grass, 0.6);
  grow(o.pad, edge);
  grow(o.pad - 3, mix(darken(grass, 0.42), '#888888', 0.2));
  grow(o.pad - 6, edge);
  grow(8.5, mix('#ffffff', grass, 0.08));
  grow(3.5, darken(grass, 0.06));
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 20;
  ctx.shadowOffsetY = 10;
  ctx.drawImage(frame.canvas, 0, 0);
  ctx.restore();

  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000000';
  for (const p of cells) ctx.fillRect(o.x + p.c * o.cell, o.y + p.r * o.cell, o.cell, o.cell);
  ctx.globalCompositeOperation = 'source-over';
  return canvas;
}
