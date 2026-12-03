/** The board painter: pick a size, then click or drag to paint cells and obstacles with the game's own rules and art. */
import { type PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { darken } from '@game/art/canvas';
import { drawBus, drawFrozen, drawIce, drawObstacleIcon, drawStone, stoneLook } from '@game/art/obstacles';
import { BOARD_SIZES, BUS_WIDTH, MAX_HP, OBSTACLE_INFO, SHAPES, countItems, presetsFor, resizeBoard, withShape } from '@game/content/board';
import { DEFAULT_PITCH } from '@game/content/types';
import type { BoardDef, ObstacleType, Pos } from '@game/core/types';
import { Button } from '../components/ui';
import { type Tool, isOn, lineCells, paint } from '../lib/level';

interface ToolDef {
  id: string;
  label: string;
  tool: Tool;
  icon?: ObstacleType;
  hp?: number;
}

const TOOLS: ToolDef[] = [
  { id: 'cells', label: 'Cell on/off', tool: { kind: 'cells' } },
  { id: 'ice1', label: 'Ice', tool: { kind: 'item', type: 'ice', hp: 1 }, icon: 'ice', hp: 1 },
  { id: 'ice2', label: 'Thick ice', tool: { kind: 'item', type: 'ice', hp: 2 }, icon: 'ice', hp: 2 },
  { id: 'frozen1', label: 'Frozen', tool: { kind: 'item', type: 'frozen', hp: 1 }, icon: 'frozen', hp: 1 },
  { id: 'frozen2', label: 'Frozen ×2', tool: { kind: 'item', type: 'frozen', hp: 2 }, icon: 'frozen', hp: 2 },
  { id: 'stone1', label: 'Stone', tool: { kind: 'item', type: 'stone', hp: 1 }, icon: 'stone', hp: 1 },
  { id: 'stone2', label: 'Hard stone', tool: { kind: 'item', type: 'stone', hp: 2 }, icon: 'stone', hp: 2 },
  { id: 'bus', label: 'Bus', tool: { kind: 'item', type: 'bus', hp: 5 }, icon: 'bus' },
  { id: 'erase', label: 'Eraser', tool: { kind: 'erase' } },
];

/** Obstacle pictures, drawn once per size. */
const art = new Map<string, HTMLCanvasElement>();
function cached(key: string, make: () => HTMLCanvasElement): HTMLCanvasElement {
  let c = art.get(key);
  if (!c) {
    c = make();
    art.set(key, c);
  }
  return c;
}

function ToolIcon({ t }: { t: ToolDef }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const s = 28;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = s * dpr;
    c.height = s * dpr;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, s, s);
    if (t.icon === 'ice') ctx.drawImage(drawIce(s * 2, t.hp ?? 1), 0, 0, s, s);
    else if (t.icon === 'stone') ctx.drawImage(drawStone(s * 2, stoneLook(t.hp ?? 1, t.hp ?? 1)), 0, 0, s, s);
    else if (t.icon === 'frozen') {
      ctx.fillStyle = '#eec09a';
      ctx.beginPath();
      ctx.arc(s / 2, s / 2, s * 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.drawImage(drawFrozen(s * 2, t.hp ?? 1), 0, 0, s, s);
    } else if (t.icon === 'bus') ctx.drawImage(drawObstacleIcon('bus', s * 2), 0, 0, s, s);
    else if (t.tool.kind === 'cells') {
      ctx.fillStyle = '#2f9e52';
      ctx.fillRect(3, 3, 11, 11);
      ctx.fillRect(14, 14, 11, 11);
      ctx.fillStyle = '#0b1630';
      ctx.fillRect(14, 3, 11, 11);
      ctx.fillRect(3, 14, 11, 11);
    } else {
      ctx.strokeStyle = '#d33';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(7, 7);
      ctx.lineTo(21, 21);
      ctx.moveTo(21, 7);
      ctx.lineTo(7, 21);
      ctx.stroke();
    }
  }, [t]);
  return <canvas ref={ref} style={{ width: 28, height: 28 }} aria-hidden />;
}

function drawBoard(ctx: CanvasRenderingContext2D, board: BoardDef, cell: number, hover: Pos | null, grass: string): void {
  const rows = board.shape.length;
  const cols = board.shape[0]?.length ?? 0;
  ctx.clearRect(0, 0, cols * cell, rows * cell);
  // pitch and void
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const x = c * cell;
      const y = r * cell;
      if (isOn(board, { r, c })) {
        ctx.fillStyle = r % 2 ? grass : darken(grass, 0.1);
        ctx.fillRect(x, y, cell, cell);
        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
      } else {
        ctx.fillStyle = '#0d1a38';
        ctx.fillRect(x, y, cell, cell);
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.setLineDash([3, 3]);
        ctx.strokeRect(x + 2.5, y + 2.5, cell - 5, cell - 5);
        ctx.setLineDash([]);
      }
    }
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const px = Math.round(cell * dpr);
  // ice under, then frozen players and stones, then buses on top
  const order: ObstacleType[] = ['ice', 'frozen', 'stone', 'bus'];
  for (const type of order)
    for (const it of board.items) {
      if (it.type !== type) continue;
      const x = it.c * cell;
      const y = it.r * cell;
      if (type === 'ice') ctx.drawImage(cached(`ice${it.hp}-${px}`, () => drawIce(px, it.hp)), x, y, cell, cell);
      else if (type === 'frozen') {
        // A stand-in piece inside the block of ice (the real piece is random in the game).
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.beginPath();
        ctx.arc(x + cell / 2, y + cell / 2, cell * 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.drawImage(cached(`frozen${it.hp}-${px}`, () => drawFrozen(px, it.hp)), x, y, cell, cell);
      } else if (type === 'stone') ctx.drawImage(cached(`stone${it.hp}-${px}`, () => drawStone(px, stoneLook(it.hp, it.hp))), x, y, cell, cell);
      else ctx.drawImage(cached(`bus${it.hp}-${px}`, () => drawBus(px, BUS_WIDTH, it.hp, it.hp)), x, y, cell * BUS_WIDTH, cell);
      if (type !== 'bus' && it.hp > 1) {
        // Strength badge
        ctx.fillStyle = '#0b1630';
        ctx.beginPath();
        ctx.arc(x + cell - cell * 0.18, y + cell * 0.18, cell * 0.14, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffcf3a';
        ctx.font = `600 ${Math.round(cell * 0.18)}px Fredoka, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(it.hp), x + cell - cell * 0.18, y + cell * 0.19);
      }
    }
  if (hover) {
    ctx.strokeStyle = '#ffcf3a';
    ctx.lineWidth = 2;
    ctx.strokeRect(hover.c * cell + 1, hover.r * cell + 1, cell - 2, cell - 2);
  }
}

export function BoardPainter({
  board,
  grass = DEFAULT_PITCH,
  onChange,
  onStrokeStart,
}: {
  board: BoardDef;
  /** The season's pitch colour. */
  grass?: string;
  onChange: (b: BoardDef) => void;
  onStrokeStart: () => void;
}) {
  const [toolId, setToolId] = useState('cells');
  const [busHp, setBusHp] = useState(5);
  const [hover, setHover] = useState<Pos | null>(null);
  const [size, setSize] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stroke = useRef<{ on: boolean; seen: Set<string>; board: BoardDef; last: Pos | null } | null>(null);
  const rows = board.shape.length;
  const cols = board.shape[0]?.length ?? 9;
  const cell = Math.max(1, Math.floor(Math.min(size / cols, (size * 1.2) / rows)));
  const sizeName = BOARD_SIZES.find((b) => b.rows === rows && b.cols === cols)?.name;

  const tool: Tool = useMemo(() => {
    const t = TOOLS.find((x) => x.id === toolId)!.tool;
    return t.kind === 'item' && t.type === 'bus' ? { ...t, hp: busHp } : t;
  }, [toolId, busHp]);

  // Fit the board to its container (measured before the first paint, then on resize).
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const fit = (): void => setSize(Math.max(180, Math.min(540, el.clientWidth)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = cols * cell * dpr;
    c.height = rows * cell * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawBoard(ctx, board, cell, hover, grass);
  }, [board, cell, rows, cols, hover, grass]);

  const cellAt = (e: PointerEvent<HTMLCanvasElement>): Pos | null => {
    const rect = e.currentTarget.getBoundingClientRect();
    const c = Math.floor(((e.clientX - rect.left) / rect.width) * cols);
    const r = Math.floor(((e.clientY - rect.top) / rect.height) * rows);
    return r >= 0 && r < rows && c >= 0 && c < cols ? { r, c } : null;
  };

  /** Paints the cells from the last pointer position to `p` (each cell once per stroke). */
  const apply = (p: Pos): void => {
    const s = stroke.current;
    if (!s) return;
    const path = s.last ? lineCells(s.last, p) : [p];
    s.last = p;
    let next = s.board;
    for (const q of path) {
      const key = `${q.r},${q.c}`;
      if (s.seen.has(key)) continue;
      s.seen.add(key);
      next = paint(next, tool, q, s.on);
    }
    if (next !== s.board) {
      s.board = next;
      onChange(next);
    }
  };

  const down = (e: PointerEvent<HTMLCanvasElement>): void => {
    const p = cellAt(e);
    if (!p || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    onStrokeStart();
    stroke.current = { on: !isOn(board, p), seen: new Set(), board, last: null };
    apply(p);
    // A bus is placed with a click, not dragged.
    if (tool.kind === 'item' && tool.type === 'bus') stroke.current = null;
  };

  const move = (e: PointerEvent<HTMLCanvasElement>): void => {
    const p = cellAt(e);
    setHover((h) => (p && h && h.r === p.r && h.c === p.c ? h : p));
    if (p && stroke.current) apply(p);
  };

  const up = (): void => {
    stroke.current = null;
  };

  const counts = countItems(board);
  const cells = board.shape.join('').split('').filter((ch) => ch === '#').length;

  return (
    <div className="painter">
      <div className="tools" role="toolbar" aria-label="Paint tools">
        {TOOLS.map((t) => (
          <button key={t.id} type="button" className={`tool${toolId === t.id ? ' active' : ''}`} onClick={() => setToolId(t.id)} title={t.icon ? OBSTACLE_INFO[t.icon].about : t.label}>
            <ToolIcon t={t} />
            <span>{t.label}</span>
          </button>
        ))}
      </div>
      {toolId === 'bus' && (
        <div className="bus-hp">
          <label>
            Defenders on the bus: <strong>{busHp}</strong>
            <input type="range" min={1} max={MAX_HP.bus} value={busHp} onChange={(e) => setBusHp(Number(e.target.value))} />
          </label>
          <span className="field-hint">Click the leftmost cell: the bus fills {BUS_WIDTH} cells to the right.</span>
        </div>
      )}
      <div ref={wrap} className="board-wrap">
        <canvas
          ref={canvas}
          className="board-canvas"
          style={{ width: cols * cell, height: rows * cell }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onPointerLeave={() => setHover(null)}
          role="img"
          aria-label={`Board: ${cells} cells, ${board.items.length} obstacles`}
        />
      </div>
      <div className="painter-foot">
        <span className="muted">
          {cells} cells · {counts.ice} ice · {counts.frozen} frozen · {counts.stone} stone{counts.stone === 1 ? '' : 's'} · {counts.bus} bus{counts.bus === 1 ? '' : 'es'}
        </span>
        <div className="painter-actions">
          <select
            value={sizeName ?? ''}
            onChange={(e) => {
              const to = BOARD_SIZES.find((b) => b.name === e.target.value);
              if (!to) return;
              onStrokeStart();
              onChange(resizeBoard(board, to.rows, to.cols));
            }}
            aria-label="Board size"
            title="Fewer columns make the pieces bigger. Changing the size keeps what fits; Undo brings the rest back."
          >
            {!sizeName && <option value="">{`${cols} x ${rows}`}</option>}
            {BOARD_SIZES.map((b) => (
              <option key={b.name} value={b.name}>
                {b.name}
              </option>
            ))}
          </select>
          <select
            value=""
            onChange={(e) => {
              const preset = SHAPES[e.target.value];
              if (!preset) return;
              onStrokeStart();
              onChange(withShape(board, [...preset.shape]));
            }}
            aria-label="Shape preset"
          >
            <option value="">Shape preset…</option>
            {presetsFor(rows, cols).map(([k, s]) => (
              <option key={k} value={k}>
                {s.name}
              </option>
            ))}
          </select>
          <Button
            small
            kind="ghost"
            disabled={board.items.length === 0}
            onClick={() => {
              onStrokeStart();
              onChange({ shape: board.shape, items: [] });
            }}
          >
            Clear obstacles
          </Button>
        </div>
      </div>
    </div>
  );
}
