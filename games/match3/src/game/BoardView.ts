import Phaser from 'phaser';
import { type Lineup, boardKey, ensureBlockTexture, tileKey } from '../art/textures';
import { sfx } from '../audio/sfx';
import { BASE_CELL } from '../config';
import { BUS_WIDTH, type Match3 } from '../core/match3';
import type { Blast, Block, Hit, PathPoint, Pos, RemovedTile, Step, Tile } from '../core/types';
import { num, t } from '../i18n';
import type { BoardPlace } from '../ui/layout';
import { delayP, tweenP } from '../ui/ui';
import { type Effects, pieceColor } from './Effects';
import { Jiggle, cellsFallen, fallEase, fallTime, onPath } from './motion';
import { ALL, BOMB, ROCKET, boltOrder, planClear } from './timing';

interface TileView {
  tile: Tile;
  /** Moved, scaled and faded by the animations. */
  c: Phaser.GameObjects.Container;
  /** Squashed, rocked and nudged by the springs in `body`. */
  inner: Phaser.GameObjects.Container;
  body: Jiggle;
  base: Phaser.GameObjects.Image;
  overlay?: Phaser.GameObjects.Image;
  /** The block of ice round a frozen piece. */
  frost?: Phaser.GameObjects.Image;
}

interface BlockView {
  block: Block;
  img: Phaser.GameObjects.Image;
}

/** A piece on its way down. */
interface Faller {
  v: TileView;
  from: Pos;
  path: readonly PathPoint[];
  /** ms after the fall starts. */
  delay: number;
  landed: boolean;
}

type StepOf<K extends Step['kind']> = Extract<Step, { kind: K }>;

/** Pieces higher up a column let go a moment later, so a column pours instead of dropping as one block. */
const POUR_MS = 13;
/** How long a matched piece swells before it bursts. */
const SWELL_MS = 75;
/** When the pieces that make a special piece have come together. */
const MERGE_MS = 150;
const COMBO_WORDS = ['', '', t('Nice!'), t('Great!'), t('Superb!'), t('Amazing!'), t('GOLAZO!')];
const ICE_COLOR = 0xbfeaff;
const STONE_COLOR = 0xb3a596;
const BUS_COLOR = 0xffc21a;
const GOLD = 0xffd54f;

/**
 * Draws the board and animates the steps the rules engine returns.
 *
 * Sprites are keyed by tile id, so every animation just looks up the sprite and moves it. Tweens move the outer
 * container; falls and springs (see motion.ts) run in update(), so a piece can still be wobbling from its
 * landing while it is already being swapped or knocked by a blast.
 *
 * Depths: grass 2, ice 3, stones and buses 9, pieces 10, the board overlay 11 (see art/board.ts),
 * selection 12.
 */
export class BoardView {
  readonly layer: Phaser.GameObjects.Container;
  readonly rows: number;
  readonly cols: number;
  readonly x: number;
  readonly y: number;
  readonly cell: number;
  /** Called as a piece bursts or an obstacle takes a hit, so it can fly to its goal. */
  onPop: (r: RemovedTile) => void = () => undefined;
  onHit: (h: Hit) => void = () => undefined;
  /** The cell's size next to the one the effects were designed for. */
  private readonly k: number;
  private readonly views = new Map<number, TileView>();
  /** Pieces whose springs are moving. */
  private readonly live = new Set<TileView>();
  private readonly iceViews = new Map<number, Phaser.GameObjects.Image>();
  private readonly blockViews = new Map<number, BlockView>();
  private readonly iceLayer: Phaser.GameObjects.Container;
  private readonly blockLayer: Phaser.GameObjects.Container;
  private readonly sel: Phaser.GameObjects.Image;
  private fall: { list: Faller[]; ms: number; done: () => void } | null = null;
  private selected: TileView | null = null;
  /** The piece being dragged and how far it leans after the finger. */
  private held: { v: TileView; x: number; y: number } | null = null;
  private hint?: Phaser.Time.TimerEvent;
  private idleIn = 1500;
  private glintIn = 400;
  private lastLand = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly engine: Match3,
    private readonly lineup: Lineup,
    private readonly fx: Effects,
    place: BoardPlace,
  ) {
    this.rows = engine.rows;
    this.cols = engine.cols;
    this.x = place.x;
    this.y = place.y;
    this.cell = place.cell;
    this.k = place.cell / BASE_CELL;
    this.iceLayer = scene.add.container(0, 0).setDepth(3);
    this.blockLayer = scene.add.container(0, 0).setDepth(9);
    this.layer = scene.add.container(0, 0).setDepth(10);
    this.sel = scene.add.image(0, 0, boardKey('sel', this.cell)).setDepth(12).setVisible(false);
    scene.tweens.add({ targets: this.sel, alpha: { from: 1, to: 0.5 }, scale: { from: 1, to: 1.05 }, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
  }

  get width(): number {
    return this.cols * this.cell;
  }

  get height(): number {
    return this.rows * this.cell;
  }

  get centerX(): number {
    return this.x + this.width / 2;
  }

  get centerY(): number {
    return this.y + this.height / 2;
  }

  cellX(c: number): number {
    return this.x + c * this.cell + this.cell / 2;
  }

  cellY(r: number): number {
    return this.y + r * this.cell + this.cell / 2;
  }

  /** The cell under a screen position, if it is part of the board's shape. */
  cellAt(px: number, py: number): Pos | null {
    const p = { r: Math.floor((py - this.y) / this.cell), c: Math.floor((px - this.x) / this.cell) };
    return this.engine.isCell(p) ? p : null;
  }

  // ---------------------------------------------------------------- every frame

  /** Moves falling pieces and springs on. Call every frame, whoever's turn it is. */
  update(delta: number): void {
    const ms = Math.min(50, delta);
    if (this.fall) this.stepFall(ms);
    if (this.held) {
      const b = this.held.v.body;
      b.x += (this.held.x - b.x) * Math.min(1, ms / 30);
      b.y += (this.held.y - b.y) * Math.min(1, ms / 30);
      b.vx = b.vy = 0;
      this.live.add(this.held.v);
    }
    for (const v of this.live) {
      const holding = this.held?.v === v;
      const { x, y } = v.body;
      const moving = v.body.step(ms / 1000);
      if (holding) Object.assign(v.body, { x, y, vx: 0, vy: 0 });
      else if (!moving) this.live.delete(v);
      const b = v.body;
      // Squashed from the top: the feet stay on the ground.
      v.inner.setPosition(b.x, b.y + b.squash * this.cell * 0.42).setScale(1 + b.squash * 0.7, 1 - b.squash).setAngle(b.tilt);
    }
  }

  /** Small signs of life while the player thinks: a hop, a nod, a glint on a golden ball. */
  idle(delta: number): void {
    this.glintIn -= delta;
    if (this.glintIn <= 0) {
      this.glintIn = 260 + Math.random() * 260;
      for (const v of this.views.values())
        if (v.tile.special === 'golden') this.fx.sparkle(v.c.x + (Math.random() - 0.5) * this.cell * 0.7, v.c.y + (Math.random() - 0.5) * this.cell * 0.7, 1, 0xfff2b0);
    }
    this.idleIn -= delta;
    if (this.idleIn > 0) return;
    this.idleIn = 600 + Math.random() * 1100;
    const free = [...this.views.values()].filter((v) => !v.tile.frozen && v !== this.selected && !this.live.has(v));
    const v = free[Math.floor(Math.random() * free.length)];
    if (!v) return;
    if (Math.random() < 0.5) this.hop(v, 0.7);
    else {
      v.body.vt += (Math.random() < 0.5 ? -1 : 1) * 210;
      this.live.add(v);
    }
  }

  private hop(v: TileView, power = 1): void {
    v.body.vy -= 900 * power * this.k;
    v.body.vs -= 3.2 * power;
    this.live.add(v);
  }

  /** Pushes the pieces round a point away from it, the nearest hardest. They spring back. */
  private kick(x: number, y: number, cells: number, power: number): void {
    const reach = cells * this.cell;
    for (const v of this.views.values()) {
      const dx = v.c.x - x;
      const dy = v.c.y - y;
      const d = Math.hypot(dx, dy);
      if (d < 2 || d > reach || v.tile.frozen) continue;
      const f = power * this.k * (1 - d / reach);
      v.body.vx += (dx / d) * f;
      v.body.vy += (dy / d) * f;
      v.body.vt += (dx / d) * f * 0.14;
      this.live.add(v);
    }
  }

  // ---------------------------------------------------------------- sprites

  private textureFor(t: Tile): string {
    return boardKey(t.kind === 'ball' ? 'ball' : t.special === 'golden' ? 'golden' : tileKey(this.lineup, t.color), this.cell);
  }

  private makeView(t: Tile, x: number, y: number): TileView {
    const c = this.scene.add.container(x, y);
    const inner = this.scene.add.container(0, 0);
    const base = this.scene.add.image(0, 0, this.textureFor(t));
    inner.add(base);
    c.add(inner);
    const v: TileView = { tile: t, c, inner, base, body: new Jiggle() };
    if (t.frozen) {
      v.frost = this.scene.add.image(0, 0, boardKey(`frozen-${Math.min(2, t.frozen)}`, this.cell));
      inner.add(v.frost);
    }
    this.layer.add(c);
    this.decorate(v);
    this.views.set(t.id, v);
    return v;
  }

  /** Overlays and idle animation for special pieces. */
  private decorate(v: TileView): void {
    const tw = this.scene.tweens;
    tw.killTweensOf(v.base);
    if (v.overlay) {
      tw.killTweensOf(v.overlay);
      v.overlay.destroy();
      v.overlay = undefined;
    }
    v.base.setTexture(this.textureFor(v.tile)).setAngle(0).setScale(1);
    const s = v.tile.special;
    if (v.tile.kind === 'ball') {
      tw.add({ targets: v.base, angle: { from: -8, to: 8 }, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    } else if (s === 'golden') {
      tw.add({ targets: v.base, angle: 360, duration: 4200, repeat: -1 });
      tw.add({ targets: v.base, scale: 1.08, duration: 480, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    } else if (s === 'lineH' || s === 'lineV') {
      // The arrows keep reaching out the way it will shoot.
      v.overlay = this.scene.add.image(0, 0, boardKey('ov-line', this.cell)).setAngle(s === 'lineV' ? 90 : 0);
      v.inner.add(v.overlay);
      tw.add({ targets: v.overlay, scaleX: { from: 0.9, to: 1.12 }, alpha: { from: 1, to: 0.7 }, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
      tw.add({ targets: v.base, scaleX: s === 'lineH' ? 1.05 : 0.97, scaleY: s === 'lineH' ? 0.97 : 1.05, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    } else if (s === 'bomb') {
      v.overlay = this.scene.add.image(0, 0, boardKey('ov-bomb', this.cell));
      v.inner.add(v.overlay);
      tw.add({ targets: v.overlay, angle: 360, duration: 2800, repeat: -1 });
      // A heartbeat.
      tw.add({ targets: [v.base, v.overlay], scale: 1.09, duration: 170, yoyo: true, repeat: -1, repeatDelay: 380, ease: 'Quad.Out' });
    }
  }

  private destroyView(v: TileView): void {
    this.live.delete(v);
    if (this.held?.v === v) this.held = null;
    this.scene.tweens.killTweensOf([v.c, v.base, ...(v.overlay ? [v.overlay] : []), ...(v.frost ? [v.frost] : [])]);
    v.c.destroy();
  }

  private viewAt(p: Pos): TileView | undefined {
    const t = this.engine.at(p);
    return t ? this.views.get(t.id) : undefined;
  }

  private cellKey(p: Pos): number {
    return p.r * this.cols + p.c;
  }

  /** Lights a piece up, for `ms` or until it is gone. */
  private shine(v: TileView, ms = 0, color = 0x8a8a8a): void {
    v.base.setTint(color).setTintMode(Phaser.TintModes.ADD);
    if (ms > 0)
      this.scene.time.delayedCall(ms, () => {
        if (v.base.active) v.base.clearTint().setTintMode(Phaser.TintModes.MULTIPLY);
      });
  }

  /** Ice sheets, stones and buses, as the level starts. */
  private makeObstacles(): void {
    for (let r = 0; r < this.rows; r++)
      for (let c = 0; c < this.cols; c++) {
        const ice = this.engine.iceAt({ r, c });
        if (ice > 0) {
          const img = this.scene.add.image(this.cellX(c), this.cellY(r), boardKey(`ice-${Math.min(2, ice)}`, this.cell));
          this.iceLayer.add(img);
          this.iceViews.set(this.cellKey({ r, c }), img);
        }
      }
    for (const b of this.engine.blocks) {
      const img = this.scene.add.image(this.x + (b.c + b.w / 2) * this.cell, this.cellY(b.r), this.blockTexture(b, b.hp));
      this.blockLayer.add(img);
      this.blockViews.set(b.id, { block: b, img });
    }
  }

  private blockTexture(b: Block, hp: number): string {
    return ensureBlockTexture(this.scene, b.type, hp, b.maxHp, this.cell);
  }

  /** Level start: obstacles appear, then the players pour onto the pitch. */
  async dropIn(): Promise<void> {
    this.makeObstacles();
    for (const img of [...this.iceViews.values(), ...[...this.blockViews.values()].map((b) => b.img)]) {
      img.setScale(0.3).setAlpha(0);
      this.scene.tweens.add({ targets: img, scale: 1, alpha: 1, duration: 380, delay: 200 + Math.random() * 300, ease: 'Back.Out' });
    }
    // From above the board, where the overlay hides them.
    const far = this.rows + 1.5;
    const duration = fallTime(far);
    let end = 0;
    for (let r = 0; r < this.rows; r++)
      for (let c = 0; c < this.cols; c++) {
        const t = this.engine.grid[r][c];
        if (!t) continue;
        const v = this.makeView(t, this.cellX(c), this.cellY(r) - far * this.cell);
        const delay = c * 38 + (this.rows - 1 - r) * 36;
        this.scene.tweens.add({ targets: v.c, y: this.cellY(r), duration, delay, ease: fallEase(far), onComplete: () => this.land(v, 5) });
        end = Math.max(end, delay + duration);
      }
    await delayP(this.scene, end + 120);
  }

  /** The players do a Mexican wave across the pitch. */
  celebrate(): void {
    for (let lap = 0; lap < 2; lap++)
      for (let c = 0; c < this.cols; c++)
        this.scene.time.delayedCall(lap * 560 + c * 70, () => {
          for (const v of this.views.values()) if (Math.abs(v.c.x - this.cellX(c)) < this.cell / 2 && !v.tile.frozen) this.hop(v, 1.35);
        });
  }

  // ---------------------------------------------------------------- selection, dragging and hints

  select(p: Pos | null): void {
    if (this.selected) {
      this.scene.tweens.add({ targets: this.selected.c, scale: 1, duration: 100 });
      this.selected = null;
    }
    this.held = null;
    const v = p ? this.viewAt(p) : undefined;
    if (!p || !v) {
      this.sel.setVisible(false);
      return;
    }
    this.selected = v;
    this.sel.setPosition(this.cellX(p.c), this.cellY(p.r)).setVisible(true);
    this.layer.bringToTop(v.c);
    this.scene.tweens.add({ targets: v.c, scale: 1.1, duration: 130, ease: 'Back.Out' });
    v.body.vs += 3.4;
    this.live.add(v);
  }

  /** The selected piece leans after the player's finger, `dx` and `dy` from where they touched it. */
  lean(dx: number, dy: number): void {
    const v = this.selected;
    if (!v || v.tile.frozen) return;
    const most = this.cell * 0.24;
    const across = Math.abs(dx) > Math.abs(dy);
    this.held = { v, x: across ? Phaser.Math.Clamp(dx * 0.8, -most, most) : 0, y: across ? 0 : Phaser.Math.Clamp(dy * 0.8, -most, most) };
  }

  /** The player lets go: the piece springs back. */
  release(): void {
    this.held = null;
  }

  /** The two pieces of a good swap keep nudging towards each other. */
  showHint(a: Pos, b: Pos): void {
    this.clearHint();
    const va = this.viewAt(a);
    const vb = this.viewAt(b);
    if (!va || !vb) return;
    const dx = Math.sign(b.c - a.c);
    const dy = Math.sign(b.r - a.r);
    const nudge = (): void => {
      for (const [v, s] of [
        [va, 1],
        [vb, -1],
      ] as const) {
        v.body.vx += dx * s * 620 * this.k;
        v.body.vy += dy * s * 620 * this.k;
        this.shine(v, 130, 0x3a3a3a);
        this.live.add(v);
      }
    };
    nudge();
    this.hint = this.scene.time.addEvent({ delay: 360, repeat: 2, callback: nudge });
  }

  clearHint(): void {
    this.hint?.remove();
    this.hint = undefined;
  }

  /** A piece is hit by something landing on it. */
  knock(p: Pos): void {
    const v = this.viewAt(p);
    if (!v) return;
    v.body.vs += 6;
    this.live.add(v);
    this.kick(this.cellX(p.c), this.cellY(p.r), 2, 260);
  }

  /** A short wobble on a piece that can't be moved (frozen). */
  nudge(p: Pos): void {
    const v = this.viewAt(p);
    if (!v) return;
    sfx.invalid();
    v.body.vt += 260;
    this.live.add(v);
    if (v.frost) this.fx.sparkle(v.c.x, v.c.y, 4, ICE_COLOR);
  }

  // ---------------------------------------------------------------- step animations

  play(step: Step): Promise<void> {
    switch (step.kind) {
      case 'swap':
        return this.animSwap(step);
      case 'transform':
        return this.animTransform(step);
      case 'clear':
        return this.animClear(step);
      case 'fall':
        return this.animFall(step);
      case 'goal':
        return this.animGoal(step);
      case 'shuffle':
        return this.animShuffle(step);
    }
  }

  /** A swap that makes no match: the pieces bump into each other, bounce back and shake their heads. */
  async invalid(a: Pos, b: Pos): Promise<void> {
    const va = this.viewAt(a);
    const vb = this.viewAt(b);
    if (!va || !vb) return;
    if (va.tile.frozen || vb.tile.frozen) {
      this.nudge(va.tile.frozen ? a : b);
      return;
    }
    this.layer.bringToTop(va.c);
    sfx.swap();
    const bump = (v: TileView, from: Pos, to: Pos, scale: number): Promise<void> => {
      this.scene.tweens.killTweensOf(v.c);
      const x = this.cellX(from.c);
      const y = this.cellY(from.r);
      return new Promise((resolve) => {
        this.scene.tweens.chain({
          targets: v.c,
          tweens: [
            { x: x + (this.cellX(to.c) - x) * 0.56, y: y + (this.cellY(to.r) - y) * 0.56, scale, duration: 105, ease: 'Quad.Out' },
            { x, y, scale: 1, duration: 190, ease: 'Back.Out' },
          ],
          onComplete: () => resolve(),
        });
      });
    };
    const back = Promise.all([bump(va, a, b, 1.1), bump(vb, b, a, 0.9)]);
    await delayP(this.scene, 105);
    sfx.invalid();
    va.body.vt += 420;
    vb.body.vt -= 260;
    this.live.add(va).add(vb);
    await back;
  }

  /** Red card booster: the card flies onto the tile before it is sent off. */
  async redCard(p: Pos): Promise<void> {
    const x = this.cellX(p.c);
    const y = this.cellY(p.r);
    const card = this.scene.add.image(x + 160, y - 320, 'ic-card').setDepth(60).setScale(2).setAlpha(0).setAngle(-30);
    sfx.whistle(1);
    await tweenP(this.scene, { targets: card, x, y, scale: 1.1 * this.k, alpha: 1, angle: 8, duration: 280, ease: 'Back.In' });
    this.fx.flash(0.2, 160);
    this.fx.ring(x, y, 0xff5a5a, 1.1 * this.k, 300);
    this.kick(x, y, 2.2, 420);
    await tweenP(this.scene, { targets: card, alpha: 0, scale: 1.8, duration: 200, delay: 120 });
    card.destroy();
  }

  /** The Free Kick booster: a ball is struck in from the touchline, low across the row, before the row clears. */
  async freeKick(p: Pos): Promise<void> {
    const y = this.cellY(p.r);
    const fromLeft = p.c >= this.cols / 2;
    const x0 = fromLeft ? this.x - 90 : this.x + this.width + 90;
    const x1 = fromLeft ? this.x + this.width + 90 : this.x - 90;
    const ball = this.scene.add.image(x0, y - 120 * this.k, 'ic-ball').setDepth(60).setScale(1.25 * this.k);
    sfx.whistle(1);
    await tweenP(this.scene, { targets: ball, y, duration: 180, ease: 'Quad.In' });
    this.fx.ring(x0, y, 0xffffff, 0.8 * this.k, 240);
    let since = 0;
    await tweenP(this.scene, {
      targets: ball,
      x: x1,
      angle: fromLeft ? 900 : -900,
      duration: 380,
      ease: 'Quad.In',
      onUpdate: () => {
        if (this.scene.time.now - since < 24) return;
        since = this.scene.time.now;
        this.fx.trail(ball.x, ball.y, 0xffffff);
      },
    });
    ball.destroy();
  }

  /** The two pieces change places: the one the player moved passes over the other. */
  private async animSwap(s: StepOf<'swap'>): Promise<void> {
    const va = this.views.get(s.ids[0]);
    const vb = this.views.get(s.ids[1]);
    if (!va || !vb) return;
    const MS = 190;
    this.layer.bringToTop(va.c);
    sfx.swap();
    const cross = (v: TileView, to: Pos, mid: number): Promise<void> => {
      this.scene.tweens.killTweensOf(v.c);
      this.scene.tweens.chain({
        targets: v.c,
        tweens: [
          { scale: mid, duration: MS / 2, ease: 'Sine.Out' },
          { scale: 1, duration: MS / 2, ease: 'Sine.In' },
        ],
      });
      return tweenP(this.scene, { targets: v.c, x: this.cellX(to.c), y: this.cellY(to.r), duration: MS, ease: 'Sine.InOut' });
    };
    await Promise.all([cross(va, s.b, 1.18), cross(vb, s.a, 0.82)]);
    // Both overshoot a little and settle.
    const dx = Math.sign(s.b.c - s.a.c);
    const dy = Math.sign(s.b.r - s.a.r);
    va.body.vx += dx * 320 * this.k;
    va.body.vy += dy * 320 * this.k;
    vb.body.vx -= dx * 240 * this.k;
    vb.body.vy -= dy * 240 * this.k;
    this.live.add(va).add(vb);
  }

  private async animTransform(s: StepOf<'transform'>): Promise<void> {
    sfx.special();
    s.tiles.forEach((t, i) => {
      const v = this.views.get(t.id);
      if (!v) return;
      this.scene.time.delayedCall(i * 45, () => {
        this.decorate(v);
        this.shine(v, 160);
        v.c.setScale(1.45);
        this.scene.tweens.add({ targets: v.c, scale: 1, duration: 300, ease: 'Back.Out' });
        this.fx.ring(v.c.x, v.c.y, GOLD, 0.7 * this.k, 300);
        this.fx.sparkle(v.c.x, v.c.y, 5, 0xfff2b0);
      });
    });
    await delayP(this.scene, s.tiles.length * 45 + 320);
  }

  private async animClear(s: StepOf<'clear'>): Promise<void> {
    const plan = planClear(s);
    const at = (ms: number, run: () => void): void => {
      if (ms <= 0) run();
      else this.scene.time.delayedCall(ms, run);
    };
    let end = plan.end + SWELL_MS + 60;
    sfx.pop(s.combo);

    const leaving = new Map<number, TileView>();
    for (const r of s.removed) {
      const v = this.views.get(r.id);
      if (!v) continue;
      this.views.delete(r.id);
      if (this.selected === v) this.select(null);
      leaving.set(this.cellKey(r.pos), v);
    }
    const origins = new Set(s.blasts.map((b) => this.cellKey(b.pos)));
    s.blasts.forEach((b, i) => at(plan.blasts[i], () => this.blastFx(b, leaving)));

    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const r of s.removed) {
      const v = leaving.get(this.cellKey(r.pos));
      if (!v) continue;
      if (r.wave === 0) {
        sx += this.cellX(r.pos.c);
        sy += this.cellY(r.pos.r);
        n++;
      }
      const { at: when, by } = plan.tiles.get(r.id) ?? { at: 0 };
      at(when, () => {
        this.onPop(r);
        if (origins.has(this.cellKey(r.pos))) this.vanish(v, r);
        else if (r.mergeTo) this.merge(v, r, r.mergeTo);
        else if (by && by.kind !== 'color') this.blow(v, r, by);
        else this.pop(v, r);
      });
    }

    (s.hits ?? []).forEach((h, i) => {
      at(plan.hits[i], () => {
        this.onHit(h);
        this.hitFx(h);
      });
      end = Math.max(end, plan.hits[i] + (h.hp <= 0 && h.type === 'bus' ? 620 : 200));
    });

    for (const cs of s.created) {
      at(MERGE_MS, () => this.born(cs.tile, cs.pos));
      end = Math.max(end, MERGE_MS + 260);
    }

    if (s.points > 0) {
      const cx = n > 0 ? sx / n : this.centerX;
      const cy = n > 0 ? sy / n : this.centerY;
      const color = s.removed.find((r) => r.wave === 0 && r.color >= 0)?.color ?? -1;
      // With a blast, as it spreads rather than before it goes off.
      at(s.blasts.length ? Math.min(plan.end, plan.blasts[0] + 170) : SWELL_MS, () =>
        this.fx.floatText(cx, cy - 20, `+${num(s.points)}`, s.points >= 500 ? 66 : 50, color >= 0 && s.points < 500 ? lightText(pieceColor(color)) : '#ffe066'),
      );
    }
    if (s.combo >= 2) {
      sfx.combo(s.combo);
      const word = COMBO_WORDS[Math.min(s.combo, COMBO_WORDS.length - 1)];
      void this.fx.banner(word, s.combo >= 5 ? '#ff9f1c' : '#ffd43b', 104 + Math.min(s.combo, 6) * 8, 200, this.y + this.height * 0.3);
    }
    // The fall starts as the last pieces are still shrinking away.
    await delayP(this.scene, end);
  }

  private colorOf(r: RemovedTile): number {
    return r.kind === 'ball' ? 0xffffff : pieceColor(r.color);
  }

  /** A matched piece lights up, swells and bursts into its colour, rocking its neighbours. */
  private pop(v: TileView, r: RemovedTile): void {
    const { x, y } = v.c;
    this.layer.bringToTop(v.c);
    this.shine(v);
    this.scene.tweens.killTweensOf(v.c);
    this.scene.tweens.chain({
      targets: v.c,
      tweens: [
        { scale: 1.2, duration: SWELL_MS, ease: 'Quad.Out' },
        { scale: 0, duration: 125, ease: 'Quad.In' },
      ],
      onComplete: () => this.destroyView(v),
    });
    this.scene.time.delayedCall(SWELL_MS, () => {
      this.fx.burst(x, y, this.colorOf(r));
      this.kick(x, y, 1.8, 170);
    });
  }

  /** A piece hit by a blast is thrown away from it, spinning. */
  private blow(v: TileView, r: RemovedTile, by: Blast): void {
    const { x, y } = v.c;
    const dx = r.pos.c - by.pos.c;
    const dy = r.pos.r - by.pos.r;
    const d = Math.hypot(dx, dy) || 1;
    const far = this.cell * (by.kind === 'bomb' || by.kind === 'bigBomb' || by.kind === 'all' ? 0.75 : 0.45);
    this.layer.bringToTop(v.c);
    this.shine(v, 0, 0x383838);
    this.fx.burst(x, y, this.colorOf(r), 0.8);
    this.scene.tweens.killTweensOf(v.c);
    this.scene.tweens.add({ targets: v.c, x: x + (dx / d) * far, y: y + (dy / d) * far, angle: (dx || dy) > 0 ? 70 : -70, duration: 190, ease: 'Quad.Out' });
    this.scene.tweens.add({ targets: v.c, scale: { from: 1.12, to: 0 }, duration: 190, ease: 'Quad.In', onComplete: () => this.destroyView(v) });
  }

  /** The piece a blast came from, spent. */
  private vanish(v: TileView, r: RemovedTile): void {
    this.fx.burst(v.c.x, v.c.y, this.colorOf(r), 1.2);
    this.scene.tweens.killTweensOf(v.c);
    this.scene.tweens.add({ targets: v.c, scale: v.c.scale * 1.3, alpha: 0, duration: 110, ease: 'Quad.Out', onComplete: () => this.destroyView(v) });
  }

  /** A matched piece rushes into the special piece being made. */
  private merge(v: TileView, r: RemovedTile, into: Pos): void {
    this.shine(v);
    this.scene.tweens.killTweensOf(v.c);
    const here = into.r === r.pos.r && into.c === r.pos.c;
    if (!here) this.layer.sendToBack(v.c);
    this.scene.tweens.add({
      targets: v.c,
      x: this.cellX(into.c),
      y: this.cellY(into.r),
      scale: here ? 1.25 : 0.7,
      duration: MERGE_MS - 10,
      ease: here ? 'Quad.Out' : 'Cubic.In',
      onComplete: () => this.destroyView(v),
    });
  }

  /** A new special piece arrives with a burst of light. */
  private born(t: Tile, p: Pos): void {
    const x = this.cellX(p.c);
    const y = this.cellY(p.r);
    const color = t.special === 'golden' ? GOLD : pieceColor(t.color);
    const v = this.makeView(t, x, y);
    this.shine(v, 120);
    v.c.setScale(0.3);
    this.scene.tweens.add({ targets: v.c, scale: 1, duration: 360, ease: 'Back.Out', easeParams: [3.2] });
    this.fx.rays(x, y, color, t.special === 'golden' ? 1.25 : 0.95, 640);
    this.fx.glow(x, y, 0xffffff, 1.4, 300);
    this.fx.ring(x, y, color, 1.15 * this.k, 400);
    this.fx.sparkle(x, y, t.special === 'golden' ? 14 : 9, t.special === 'golden' ? 0xffe27a : 0xffffff);
    this.kick(x, y, 2.4, 420);
    sfx.special();
  }

  /** An obstacle takes a hit: ice cracks, stones crumble, a defender gets knocked off the bus. */
  private hitFx(h: Hit): void {
    const x = this.cellX(h.pos.c);
    const y = this.cellY(h.pos.r);
    const tw = this.scene.tweens;
    switch (h.type) {
      case 'ice': {
        const key = this.cellKey(h.pos);
        const img = this.iceViews.get(key);
        sfx.crack();
        this.fx.shatter(x, y, ICE_COLOR, h.hp > 0 ? 5 : 8, 1);
        if (!img) return;
        if (h.hp > 0) {
          img.setTexture(boardKey(`ice-${Math.min(2, h.hp)}`, this.cell));
          tw.add({ targets: img, scale: { from: 1.14, to: 1 }, duration: 240, ease: 'Back.Out' });
        } else {
          this.iceViews.delete(key);
          tw.add({ targets: img, scale: 1.25, alpha: 0, duration: 260, ease: 'Quad.Out', onComplete: () => img.destroy() });
          this.fx.sparkle(x, y, 6, ICE_COLOR);
        }
        return;
      }
      case 'frozen': {
        const v = this.views.get(h.id);
        sfx.crack();
        if (!v?.frost) return;
        this.fx.shatter(v.c.x, v.c.y, ICE_COLOR, h.hp > 0 ? 6 : 11, 2);
        v.body.vt += (Math.random() < 0.5 ? -1 : 1) * 240;
        v.body.vs += 4;
        this.live.add(v);
        if (h.hp > 0) v.frost.setTexture(boardKey(`frozen-${Math.min(2, h.hp)}`, this.cell));
        else {
          const frost = v.frost;
          v.frost = undefined;
          tw.add({ targets: frost, scale: 1.45, alpha: 0, duration: 280, ease: 'Quad.Out', onComplete: () => frost.destroy() });
          this.fx.sparkle(v.c.x, v.c.y, 9, ICE_COLOR);
          this.fx.ring(v.c.x, v.c.y, ICE_COLOR, 0.9 * this.k, 340);
          // Free at last.
          this.hop(v, 1.1);
        }
        return;
      }
      case 'stone': {
        const bv = this.blockViews.get(h.id);
        sfx.thud();
        this.fx.shatter(x, y, STONE_COLOR, h.hp > 0 ? 6 : 12, h.hp > 0 ? 2 : 5);
        this.fx.shake(90, 0.003);
        if (!bv) return;
        if (h.hp > 0) {
          bv.img.setTexture(this.blockTexture(bv.block, h.hp));
          tw.add({ targets: bv.img, angle: { from: -7, to: 7 }, duration: 45, yoyo: true, repeat: 2, onComplete: () => bv.img.setAngle(0) });
        } else {
          this.blockViews.delete(h.id);
          this.kick(x, y, 2.2, 360);
          tw.add({ targets: bv.img, scale: 1.2, alpha: 0, duration: 130, ease: 'Quad.Out', onComplete: () => bv.img.destroy() });
        }
        return;
      }
      case 'bus': {
        const bv = this.blockViews.get(h.id);
        if (!bv) return;
        const bx = this.x + (h.pos.c + BUS_WIDTH / 2) * this.cell;
        const by = bv.img.y;
        this.fx.burst(bx, by, BUS_COLOR, 0.9);
        this.knockOff(bx, by);
        tw.killTweensOf(bv.img);
        if (h.hp > 0) {
          sfx.horn();
          bv.img.setTexture(this.blockTexture(bv.block, h.hp));
          tw.add({ targets: bv.img, x: { from: bx - 12 * this.k, to: bx }, duration: 420, ease: 'Elastic.Out' });
          tw.add({ targets: bv.img, scaleY: { from: 0.9, to: 1 }, duration: 320, ease: 'Back.Out' });
        } else {
          // Every defender is off: the bus drives away in a cloud of exhaust.
          this.blockViews.delete(h.id);
          sfx.horn(true);
          bv.img.setTexture(this.blockTexture(bv.block, 0));
          this.fx.floatText(bx, by - 40, t('BUS GONE!'), 54, '#ffe066');
          const back = bx - this.cell * 1.4;
          this.fx.shatter(back, by + this.cell * 0.25, 0xe8ecf6, 0, 6);
          tw.chain({
            targets: bv.img,
            tweens: [
              { x: bx - 18 * this.k, duration: 150, ease: 'Quad.Out' },
              { x: bx + 1000, duration: 520, ease: 'Cubic.In' },
            ],
            onComplete: () => bv.img.destroy(),
          });
        }
        return;
      }
    }
  }

  /** A defender is sent flying off the bus. */
  private knockOff(x: number, y: number): void {
    const head = this.scene.add.image(x, y - 10, 'p-head').setDepth(56).setScale(this.k);
    const dir = Math.random() < 0.5 ? -1 : 1;
    this.scene.tweens.add({ targets: head, x: x + dir * 230, angle: dir * 420, duration: 760, ease: 'Linear' });
    this.scene.tweens.chain({
      targets: head,
      tweens: [
        { y: y - 190, scale: 1.35 * this.k, duration: 320, ease: 'Quad.Out' },
        { y: y + 60, alpha: 0, duration: 440, ease: 'Quad.In' },
      ],
      onComplete: () => head.destroy(),
    });
  }

  /** What a blast looks like, timed to match when its pieces burst (see timing.ts). */
  private blastFx(b: Blast, leaving: ReadonlyMap<number, TileView>): void {
    const x = this.cellX(b.pos.c);
    const y = this.cellY(b.pos.r);
    const color = pieceColor(b.color ?? -1);
    const source = leaving.get(this.cellKey(b.pos));
    const later = (ms: number, run: () => void): void => void this.scene.time.delayedCall(ms, run);
    /** Two shots along a row or column, from the blast's cell out past the edges of the board. */
    const line = (across: boolean, n: number, thick = 1): void => {
      if (n < 0 || n >= (across ? this.rows : this.cols)) return;
      const sx = across ? x : this.cellX(n);
      const sy = across ? this.cellY(n) : y;
      for (const dir of [-1, 1]) {
        const cells = across ? (dir < 0 ? b.pos.c : this.cols - 1 - b.pos.c) : dir < 0 ? b.pos.r : this.rows - 1 - b.pos.r;
        const length = (cells + 0.75) * this.cell;
        this.fx.shot(sx, sy, across ? dir : 0, across ? 0 : dir, length, color, (length / this.cell) * ROCKET.cell, thick);
      }
    };
    if (source) this.layer.bringToTop(source.c);
    switch (b.kind) {
      case 'row':
      case 'col':
      case 'cross':
      case 'bigCross': {
        if (source) {
          this.shine(source);
          this.scene.tweens.add({ targets: source.c, scale: 1.3, duration: ROCKET.lead, ease: 'Quad.Out' });
        }
        const wide = b.kind === 'bigCross' ? 1 : 0;
        later(ROCKET.lead, () => {
          for (let d = -wide; d <= wide; d++) {
            if (b.kind !== 'col') line(true, b.pos.r + d, b.kind === 'row' ? 1 : 1.15);
            if (b.kind !== 'row') line(false, b.pos.c + d, b.kind === 'col' ? 1 : 1.15);
          }
          this.fx.glow(x, y, b.kind === 'row' || b.kind === 'col' ? color : 0xffffff, wide ? 2.6 : 1.8);
          sfx.line();
          if (wide) sfx.bomb();
          this.kick(x, y, wide ? 5 : 2.4, wide ? 900 : 380);
          this.fx.shake(wide ? 260 : 120, wide ? 0.01 : 0.004);
          if (b.kind === 'cross' || wide) this.fx.punch(wide ? 0.028 : 0.014);
        });
        break;
      }
      case 'bomb':
      case 'bigBomb': {
        const big = b.kind === 'bigBomb';
        if (source) {
          // It swells and shakes, then goes off.
          this.shine(source);
          this.scene.tweens.add({ targets: source.c, scale: big ? 1.9 : 1.5, duration: BOMB.lead, ease: 'Back.In' });
          this.scene.tweens.add({ targets: source.c, angle: { from: -9, to: 9 }, duration: 26, yoyo: true, repeat: 2 });
        }
        later(BOMB.lead, () => {
          this.fx.explosion(x, y, color, this.cell * (big ? 2.75 : 1.75));
          sfx.bomb();
          this.kick(x, y, big ? 6.5 : 4.2, big ? 1500 : 950);
          this.fx.shake(big ? 320 : 190, big ? 0.014 : 0.008);
          this.fx.punch(big ? 0.035 : 0.018);
        });
        break;
      }
      case 'color': {
        const bolts = boltOrder(b);
        const total = (bolts.at(-1)?.at ?? 0) + 60;
        if (source) {
          this.scene.tweens.killTweensOf(source.base);
          this.scene.tweens.add({ targets: source.base, angle: source.base.angle + 1080, duration: total, ease: 'Quad.In' });
          this.scene.tweens.add({ targets: source.c, scale: 1.55, duration: total, ease: 'Sine.Out' });
        }
        this.fx.glow(x, y, GOLD, 2.6, total + 120);
        this.fx.rays(x, y, GOLD, 1.5, total + 260);
        sfx.golden();
        for (const { pos, at } of bolts) {
          later(at, () => {
            this.fx.bolt(x, y, this.cellX(pos.c), this.cellY(pos.r), color);
            const v = leaving.get(this.cellKey(pos)) ?? this.viewAt(pos);
            if (v) this.charge(v);
          });
        }
        later(total, () => {
          this.fx.ring(x, y, GOLD, 2.4 * this.k, 420);
          this.fx.shake(160, 0.005);
        });
        break;
      }
      case 'all':
        if (source) this.scene.tweens.add({ targets: source.c, scale: 1.8, duration: ALL.lead, ease: 'Back.In' });
        sfx.golden();
        later(ALL.lead, () => {
          this.fx.flash(0.75, 420);
          this.fx.explosion(x, y, GOLD, this.cell * 4.5);
          sfx.bomb();
          this.fx.shake(460, 0.016);
          this.fx.punch(0.045);
          for (let i = 0; i < 14; i++) {
            const p = b.targets[Math.floor(Math.random() * b.targets.length)];
            if (p) later(i * 24, () => this.fx.bolt(x, y, this.cellX(p.c), this.cellY(p.r), GOLD));
          }
        });
        break;
    }
  }

  /** Struck by lightning: the piece glows and shakes until it bursts. */
  private charge(v: TileView): void {
    if (!v.c.active) return;
    this.shine(v, 190, 0x6b6b4a);
    this.scene.tweens.add({ targets: v.c, scale: 1.14, duration: 120, ease: 'Quad.Out', yoyo: true });
    this.scene.time.addEvent({
      delay: 34,
      repeat: 4,
      callback: () => {
        if (!v.c.active) return;
        v.body.vx += (Math.random() - 0.5) * 700 * this.k;
        v.body.vy += (Math.random() - 0.5) * 700 * this.k;
        this.live.add(v);
      },
    });
  }

  // ---------------------------------------------------------------- falling

  /**
   * Every piece follows the path the engine gave it, one cell a tick, with the ticks themselves speeding up like
   * gravity. Pieces passing a gap in the shape go behind the board overlay, as do new ones before they come in.
   */
  private async animFall(s: StepOf<'fall'>): Promise<void> {
    const list: Faller[] = [];
    for (const m of s.moves) {
      const v = this.views.get(m.id);
      const path = m.path?.length ? m.path : [{ ...m.to, t: Math.max(1, m.to.r - m.from.r) }];
      if (v) list.push({ v, from: m.from, path, delay: 0, landed: false });
    }
    for (const sp of s.spawns) {
      const path = sp.path?.length ? sp.path : [{ ...sp.to, t: 1 }];
      const from = { r: path[0].r - 1, c: path[0].c };
      list.push({ v: this.makeView(sp.tile, this.cellX(from.c), this.cellY(from.r)), from, path, delay: 0, landed: false });
    }
    if (list.length === 0) return;
    // Where pieces slide sideways into other columns they keep strictly to the engine's ticks, so none overlap.
    if (!list.some((f) => f.path.some((p) => p.c !== f.from.c))) {
      const columns = new Map<number, Faller[]>();
      for (const f of list) columns.set(f.from.c, [...(columns.get(f.from.c) ?? []), f]);
      for (const [c, col] of columns) {
        col.sort((a, b) => b.path.at(-1)!.r - a.path.at(-1)!.r);
        col.forEach((f, i) => (f.delay = i * POUR_MS + ((c * 7) % 4) * 9));
      }
    }
    await new Promise<void>((done) => (this.fall = { list, ms: 0, done }));
    await delayP(this.scene, 45);
  }

  private stepFall(ms: number): void {
    const f = this.fall!;
    f.ms += ms;
    let left = 0;
    for (const x of f.list) {
      if (x.landed) continue;
      const t = cellsFallen(f.ms - x.delay);
      const to = x.path.at(-1)!;
      if (t >= to.t) {
        x.landed = true;
        x.v.c.setPosition(this.cellX(to.c), this.cellY(to.r));
        this.land(x.v, x.path.length);
        continue;
      }
      left++;
      const p = onPath(x.from, x.path, t);
      x.v.c.setPosition(this.cellX(p.c), this.cellY(p.r));
      if (t > x.path[0].t - 1) {
        // Longer the faster it falls.
        x.v.body.squash = -0.1 * Math.min(1, t / 1.6);
        x.v.body.vs = 0;
        this.live.add(x.v);
      }
    }
    if (left > 0) return;
    this.fall = null;
    f.done();
  }

  /** A piece lands after falling `cells`: it squashes, and so does the one it lands on. */
  private land(v: TileView, cells: number): void {
    v.body.vs += 2.6 + Math.min(7, cells) * 0.75;
    v.body.vt += (Math.random() - 0.5) * 90;
    this.live.add(v);
    for (const u of this.views.values())
      if (Math.abs(u.c.x - v.c.x) < 2 && Math.abs(u.c.y - v.c.y - this.cell) < 4 && !u.tile.frozen) {
        u.body.vs += 1.5;
        this.live.add(u);
      }
    if (this.scene.time.now - this.lastLand > 55) {
      this.lastLand = this.scene.time.now;
      sfx.land();
    }
  }

  private async animGoal(s: StepOf<'goal'>): Promise<void> {
    const netY = this.y + this.height + 64;
    await Promise.all(
      s.removed.map(async (r) => {
        const v = this.views.get(r.id);
        if (!v) return;
        this.views.delete(r.id);
        // Over the board overlay, so the ball is seen dropping into the net even from a column that ends higher up.
        this.layer.remove(v.c);
        this.scene.add.existing(v.c);
        v.c.setDepth(12);
        this.scene.tweens.killTweensOf(v.base);
        this.scene.tweens.add({ targets: v.base, angle: v.base.angle + 420, duration: 480 });
        await tweenP(this.scene, { targets: v.c, y: v.c.y - this.cell * 0.28, scale: 1.2, duration: 150, ease: 'Quad.Out' });
        await tweenP(this.scene, { targets: v.c, y: netY, scale: 0.85, duration: 300, ease: 'Quad.In' });
        this.onPop(r);
        this.fx.burst(v.c.x, netY, 0xffffff, 1.6);
        this.fx.ring(v.c.x, netY, 0xffffff, 1.7 * this.k);
        this.fx.rays(v.c.x, netY, 0xffe066, 1.4, 700, 12);
        this.destroyView(v);
      }),
    );
    sfx.goal();
    this.fx.flash(0.35, 300);
    this.fx.shake(260, 0.008);
    this.fx.punch(0.02);
    this.celebrate();
    await this.fx.banner(t('GOAL!'), '#ffd43b', 210, 460);
  }

  private async animShuffle(s: StepOf<'shuffle'>): Promise<void> {
    void this.fx.banner(t('Shuffle!'), '#9be7ff', 110, 300, this.centerY);
    // Players that change into others do it halfway, while the pieces are lifted.
    for (const [i, r] of (s.recolor ?? []).entries()) {
      const v = this.views.get(r.id);
      if (!v) continue;
      this.scene.time.delayedCall(220 + (i % 12) * 16, () => {
        v.tile.color = r.color;
        this.decorate(v);
        this.fx.sparkle(v.c.x, v.c.y, 4, 0x9be7ff);
      });
    }
    await Promise.all(
      s.moves.map((m, i) => {
        const v = this.views.get(m.id);
        if (!v) return Promise.resolve();
        const delay = (i % 12) * 16;
        this.scene.tweens.add({ targets: v.c, scale: 1.2, duration: 240, delay, yoyo: true, ease: 'Sine.InOut' });
        return tweenP(this.scene, { targets: v.c, x: this.cellX(m.to.c), y: this.cellY(m.to.r), duration: 520, delay, ease: 'Cubic.InOut' });
      }),
    );
    for (const m of s.moves) {
      const v = this.views.get(m.id);
      if (v) this.land(v, 2);
    }
  }
}

/** A piece's colour, light enough to read as text on the pitch. */
function lightText(color: number): string {
  const c = Phaser.Display.Color.IntegerToColor(color).lighten(34);
  return Phaser.Display.Color.RGBToString(c.red, c.green, c.blue);
}
