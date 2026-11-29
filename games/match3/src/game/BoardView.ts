import Phaser from 'phaser';
import { type Lineup, ensureBlockTexture, tileKey } from '../art/textures';
import { sfx } from '../audio/sfx';
import { CELL, TILE_SCALE } from '../config';
import type { Match3 } from '../core/match3';
import type { Blast, Block, Hit, PathPoint, Pos, Step, Tile } from '../core/types';
import { delayP, tweenP } from '../ui/ui';
import { type Effects, pieceColor } from './Effects';

interface TileView {
  tile: Tile;
  /** Moved, scaled and faded by the animations; `inner` scales the 118-unit art to the cell. */
  c: Phaser.GameObjects.Container;
  inner: Phaser.GameObjects.Container;
  base: Phaser.GameObjects.Image;
  overlay?: Phaser.GameObjects.Image;
  /** The block of ice round a frozen piece. */
  frost?: Phaser.GameObjects.Image;
}

interface BlockView {
  block: Block;
  img: Phaser.GameObjects.Image;
}

type StepOf<K extends Step['kind']> = Extract<Step, { kind: K }>;

/** Delay between chain-reaction waves, and per cell of distance from a blast. */
const WAVE_MS = 140;
const DIST_MS = 24;
/** One gravity tick: the time a falling piece takes to drop one cell. */
const TICK_MS = 62;
const COMBO_WORDS = ['', '', 'Nice!', 'Great!', 'Superb!', 'Amazing!', 'GOLAZO!'];
const ICE_COLOR = 0xbfeaff;
const STONE_COLOR = 0x9aa3b2;
const BUS_COLOR = 0xffc21a;

/**
 * Draws the board and animates the steps the rules engine returns.
 * Tile sprites are keyed by tile id, so every animation just looks up the sprite and moves it.
 * Depths: grass 2, ice 3, stones and buses 9, pieces 10, the board overlay 11 (see art/board.ts),
 * selection 12.
 */
export class BoardView {
  readonly layer: Phaser.GameObjects.Container;
  readonly rows: number;
  readonly cols: number;
  private readonly views = new Map<number, TileView>();
  private readonly iceViews = new Map<number, Phaser.GameObjects.Image>();
  private readonly blockViews = new Map<number, BlockView>();
  private readonly iceLayer: Phaser.GameObjects.Container;
  private readonly blockLayer: Phaser.GameObjects.Container;
  private readonly sel: Phaser.GameObjects.Image;
  private selected: TileView | null = null;
  private hinted: TileView[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly engine: Match3,
    private readonly lineup: Lineup,
    private readonly fx: Effects,
    readonly x: number,
    readonly y: number,
  ) {
    this.rows = engine.rows;
    this.cols = engine.cols;
    this.iceLayer = scene.add.container(0, 0).setDepth(3);
    this.blockLayer = scene.add.container(0, 0).setDepth(9);
    this.layer = scene.add.container(0, 0).setDepth(10);
    this.sel = scene.add.image(0, 0, 'sel').setDepth(12).setVisible(false).setScale(TILE_SCALE);
    scene.tweens.add({ targets: this.sel, alpha: { from: 1, to: 0.45 }, duration: 420, yoyo: true, repeat: -1 });
  }

  get width(): number {
    return this.cols * CELL;
  }

  get height(): number {
    return this.rows * CELL;
  }

  get centerX(): number {
    return this.x + this.width / 2;
  }

  get centerY(): number {
    return this.y + this.height / 2;
  }

  cellX(c: number): number {
    return this.x + c * CELL + CELL / 2;
  }

  cellY(r: number): number {
    return this.y + r * CELL + CELL / 2;
  }

  /** The cell under a screen position, if it is part of the board's shape. */
  cellAt(px: number, py: number): Pos | null {
    const p = { r: Math.floor((py - this.y) / CELL), c: Math.floor((px - this.x) / CELL) };
    return this.engine.isCell(p) ? p : null;
  }

  // ---------------------------------------------------------------- sprites

  private textureFor(t: Tile): string {
    if (t.kind === 'ball') return 'ball';
    if (t.special === 'golden') return 'golden';
    return tileKey(this.lineup, t.color);
  }

  private makeView(t: Tile, x: number, y: number): TileView {
    const c = this.scene.add.container(x, y);
    const inner = this.scene.add.container(0, 0).setScale(TILE_SCALE);
    const base = this.scene.add.image(0, 0, this.textureFor(t));
    inner.add(base);
    c.add(inner);
    const v: TileView = { tile: t, c, inner, base };
    if (t.frozen) {
      v.frost = this.scene.add.image(0, 0, `frozen-${Math.min(2, t.frozen)}`);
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
      tw.add({ targets: v.base, angle: { from: -6, to: 6 }, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    } else if (s === 'golden') {
      tw.add({ targets: v.base, angle: 360, duration: 5000, repeat: -1 });
      tw.add({ targets: v.base, scale: 1.07, duration: 520, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    } else if (s === 'lineH' || s === 'lineV') {
      v.overlay = this.scene.add.image(0, 0, 'ov-line').setAngle(s === 'lineV' ? 90 : 0);
      v.inner.add(v.overlay);
      tw.add({ targets: v.overlay, alpha: 0.5, scaleX: 1.08, duration: 480, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    } else if (s === 'bomb') {
      v.overlay = this.scene.add.image(0, 0, 'ov-bomb');
      v.inner.add(v.overlay);
      tw.add({ targets: v.overlay, angle: 360, duration: 3200, repeat: -1 });
      tw.add({ targets: v.base, scale: 1.06, duration: 450, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    }
  }

  private destroyView(v: TileView): void {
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

  /** Ice sheets, stones and buses, as the level starts. */
  private makeObstacles(): void {
    for (let r = 0; r < this.rows; r++)
      for (let c = 0; c < this.cols; c++) {
        const ice = this.engine.iceAt({ r, c });
        if (ice > 0) {
          const img = this.scene.add.image(this.cellX(c), this.cellY(r), `ice-${Math.min(2, ice)}`);
          this.iceLayer.add(img);
          this.iceViews.set(this.cellKey({ r, c }), img);
        }
      }
    for (const b of this.engine.blocks) {
      const key = ensureBlockTexture(this.scene, b.type, b.hp, b.maxHp);
      const img = this.scene.add.image(this.x + (b.c + b.w / 2) * CELL, this.cellY(b.r), key);
      if (b.type === 'stone') img.setScale(TILE_SCALE);
      this.blockLayer.add(img);
      this.blockViews.set(b.id, { block: b, img });
    }
  }

  /** Level start: obstacles appear, then every piece drops onto the pitch. */
  async dropIn(): Promise<void> {
    this.makeObstacles();
    for (const img of [...this.iceViews.values(), ...[...this.blockViews.values()].map((b) => b.img)]) {
      const s = img.scale;
      img.setScale(s * 0.3).setAlpha(0);
      this.scene.tweens.add({ targets: img, scale: s, alpha: 1, duration: 380, delay: 200 + Math.random() * 300, ease: 'Back.Out' });
    }
    let end = 0;
    for (let r = 0; r < this.rows; r++)
      for (let c = 0; c < this.cols; c++) {
        const t = this.engine.grid[r][c];
        if (!t) continue;
        const v = this.makeView(t, this.cellX(c), this.cellY(r) - 260 - r * 12);
        v.c.setAlpha(0);
        const delay = c * 32 + (this.rows - 1 - r) * 42;
        this.scene.tweens.add({ targets: v.c, y: this.cellY(r), duration: 520, delay, ease: 'Back.Out' });
        this.scene.tweens.add({ targets: v.c, alpha: 1, duration: 160, delay: delay + 60 });
        end = Math.max(end, delay + 520);
      }
    await delayP(this.scene, end);
  }

  // ---------------------------------------------------------------- selection and hints

  select(p: Pos | null): void {
    if (this.selected) {
      this.scene.tweens.add({ targets: this.selected.c, scale: 1, duration: 100 });
      this.selected = null;
    }
    const v = p ? this.viewAt(p) : undefined;
    if (!p || !v) {
      this.sel.setVisible(false);
      return;
    }
    this.selected = v;
    this.sel.setPosition(this.cellX(p.c), this.cellY(p.r)).setVisible(true);
    this.layer.bringToTop(v.c);
    this.scene.tweens.add({ targets: v.c, scale: 1.12, duration: 140, ease: 'Back.Out' });
  }

  showHint(a: Pos, b: Pos): void {
    this.clearHint();
    for (const p of [a, b]) {
      const v = this.viewAt(p);
      if (!v) continue;
      this.hinted.push(v);
      this.scene.tweens.add({ targets: v.c, angle: { from: -9, to: 9 }, duration: 110, yoyo: true, repeat: 5, ease: 'Sine.InOut' });
      this.scene.tweens.add({ targets: v.c, scale: 1.1, duration: 220, yoyo: true, repeat: 2, ease: 'Sine.InOut' });
    }
  }

  clearHint(): void {
    for (const v of this.hinted) {
      this.scene.tweens.killTweensOf(v.c);
      v.c.setAngle(0).setScale(1);
    }
    this.hinted = [];
  }

  /** A short wobble on a piece that can't be moved (frozen). */
  nudge(p: Pos): void {
    const v = this.viewAt(p);
    if (!v) return;
    sfx.invalid();
    this.scene.tweens.add({ targets: v.c, angle: { from: -8, to: 8 }, duration: 60, yoyo: true, repeat: 2, onComplete: () => v.c.setAngle(0) });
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
    const go = (v: TileView, to: Pos): Promise<void> =>
      tweenP(this.scene, { targets: v.c, x: this.cellX(to.c), y: this.cellY(to.r), duration: 120, yoyo: true, ease: 'Quad.InOut' });
    await Promise.all([go(va, b), go(vb, a)]);
    sfx.invalid();
    await tweenP(this.scene, { targets: va.c, angle: { from: -10, to: 10 }, duration: 50, yoyo: true, repeat: 1 });
    va.c.setAngle(0);
  }

  /** Red card booster: the card flies onto the tile before it is sent off. */
  async redCard(p: Pos): Promise<void> {
    const x = this.cellX(p.c);
    const y = this.cellY(p.r);
    const card = this.scene.add.image(x + 160, y - 320, 'ic-card').setDepth(60).setScale(2).setAlpha(0).setAngle(-30);
    sfx.whistle(1);
    await tweenP(this.scene, { targets: card, x, y, scale: 1.1, alpha: 1, angle: 8, duration: 300, ease: 'Back.Out' });
    this.fx.flash(0.2, 160);
    await tweenP(this.scene, { targets: card, alpha: 0, scale: 1.6, duration: 200, delay: 120 });
    card.destroy();
  }

  private async animSwap(s: StepOf<'swap'>): Promise<void> {
    const va = this.views.get(s.ids[0]);
    const vb = this.views.get(s.ids[1]);
    if (!va || !vb) return;
    this.layer.bringToTop(va.c);
    sfx.swap();
    await Promise.all([
      tweenP(this.scene, { targets: va.c, x: this.cellX(s.b.c), y: this.cellY(s.b.r), scale: 1, duration: 170, ease: 'Quad.InOut' }),
      tweenP(this.scene, { targets: vb.c, x: this.cellX(s.a.c), y: this.cellY(s.a.r), scale: 1, duration: 170, ease: 'Quad.InOut' }),
    ]);
  }

  private async animTransform(s: StepOf<'transform'>): Promise<void> {
    sfx.special();
    s.tiles.forEach((t, i) => {
      const v = this.views.get(t.id);
      if (!v) return;
      this.scene.time.delayedCall(i * 45, () => {
        this.decorate(v);
        v.c.setScale(1.35);
        this.scene.tweens.add({ targets: v.c, scale: 1, duration: 220, ease: 'Back.Out' });
        this.fx.sparkle(v.c.x, v.c.y, 4);
      });
    });
    await delayP(this.scene, s.tiles.length * 45 + 320);
  }

  private async animClear(s: StepOf<'clear'>): Promise<void> {
    let end = 0;
    for (const b of s.blasts) this.scene.time.delayedCall(b.wave * WAVE_MS, () => this.blastFx(b));
    sfx.pop(s.combo);

    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const r of s.removed) {
      const v = this.views.get(r.id);
      if (!v) continue;
      this.views.delete(r.id);
      if (this.selected === v) this.select(null);
      const x = this.cellX(r.pos.c);
      const y = this.cellY(r.pos.r);
      if (r.wave === 0) {
        sx += x;
        sy += y;
        n++;
      }
      const delay = r.wave * WAVE_MS + (r.wave > 0 ? r.dist * DIST_MS : 0);
      const into = r.mergeTo;
      if (into && (into.r !== r.pos.r || into.c !== r.pos.c)) {
        // slides into the special piece being made
        this.scene.tweens.add({
          targets: v.c,
          x: this.cellX(into.c),
          y: this.cellY(into.r),
          scale: 0.75,
          alpha: 0.3,
          duration: 130,
          delay,
          ease: 'Quad.In',
          onComplete: () => this.destroyView(v),
        });
        end = Math.max(end, delay + 130);
      } else if (into) {
        this.scene.tweens.add({ targets: v.c, scale: 0.6, alpha: 0, duration: 120, delay, onComplete: () => this.destroyView(v) });
      } else {
        this.scene.tweens.add({
          targets: v.c,
          scale: 1.22,
          duration: 80,
          delay,
          ease: 'Quad.Out',
          onStart: () => this.layer.bringToTop(v.c),
          onComplete: () => {
            this.fx.burst(x, y, r.kind === 'ball' ? 0xffffff : pieceColor(r.color), r.wave > 0 ? 0.7 : 1);
            this.scene.tweens.add({ targets: v.c, scale: 0, alpha: 0, angle: 30, duration: 150, ease: 'Back.In', onComplete: () => this.destroyView(v) });
          },
        });
        end = Math.max(end, delay + 240);
      }
    }

    for (const h of s.hits ?? []) {
      const delay = h.wave * WAVE_MS + (h.wave > 0 ? h.dist * DIST_MS : 0) + 40;
      this.scene.time.delayedCall(delay, () => this.hitFx(h));
      end = Math.max(end, delay + (h.hp <= 0 && h.type === 'bus' ? 700 : 300));
    }

    for (const cs of s.created) {
      const delay = 130;
      const x = this.cellX(cs.pos.c);
      const y = this.cellY(cs.pos.r);
      this.scene.time.delayedCall(delay, () => {
        const v = this.makeView(cs.tile, x, y);
        v.c.setScale(0);
        this.scene.tweens.add({ targets: v.c, scale: 1, duration: 320, ease: 'Back.Out' });
        this.fx.glow(x, y, cs.tile.special === 'golden' ? 0xffd54f : 0xffffff, 1.5);
        this.fx.sparkle(x, y, 8, cs.tile.special === 'golden' ? 0xffe27a : 0xffffff);
        sfx.special();
      });
      end = Math.max(end, delay + 330);
    }

    if (s.points > 0) {
      const cx = n > 0 ? sx / n : this.centerX;
      const cy = n > 0 ? sy / n : this.centerY;
      this.fx.floatText(cx, cy - 20, `+${s.points.toLocaleString('en-US')}`, s.points >= 500 ? 62 : 48);
    }
    if (s.combo >= 2) {
      sfx.combo(s.combo);
      const word = COMBO_WORDS[Math.min(s.combo, COMBO_WORDS.length - 1)];
      void this.fx.banner(word, s.combo >= 5 ? '#ff9f1c' : '#ffe066', 104 + Math.min(s.combo, 6) * 8, 260, this.y + this.height * 0.3);
    }
    await delayP(this.scene, end + 30);
  }

  /** An obstacle takes a hit: ice cracks, stones crumble, a defender gets knocked off the bus. */
  private hitFx(h: Hit): void {
    const x = this.cellX(h.pos.c);
    const y = this.cellY(h.pos.r);
    const tw = this.scene.tweens;
    switch (h.type) {
      case 'ice': {
        const k = this.cellKey(h.pos);
        const img = this.iceViews.get(k);
        sfx.crack();
        this.fx.burst(x, y, ICE_COLOR, 0.8);
        if (!img) return;
        if (h.hp > 0) {
          img.setTexture(`ice-${Math.min(2, h.hp)}`);
          tw.add({ targets: img, scale: { from: 1.12, to: 1 }, duration: 200, ease: 'Back.Out' });
        } else {
          this.iceViews.delete(k);
          tw.add({ targets: img, scale: 1.25, alpha: 0, duration: 260, ease: 'Quad.Out', onComplete: () => img.destroy() });
          this.fx.sparkle(x, y, 6, ICE_COLOR);
        }
        return;
      }
      case 'frozen': {
        const v = this.views.get(h.id);
        sfx.crack();
        if (!v?.frost) return;
        const fx = v.c.x;
        const fy = v.c.y;
        this.fx.burst(fx, fy, ICE_COLOR, 1);
        if (h.hp > 0) {
          v.frost.setTexture(`frozen-${Math.min(2, h.hp)}`);
          tw.add({ targets: v.c, scale: { from: 1.15, to: 1 }, duration: 220, ease: 'Back.Out' });
        } else {
          const frost = v.frost;
          v.frost = undefined;
          tw.add({ targets: frost, scale: 1.4, alpha: 0, duration: 280, ease: 'Quad.Out', onComplete: () => frost.destroy() });
          this.fx.sparkle(fx, fy, 8, ICE_COLOR);
          tw.add({ targets: v.c, scale: { from: 1.2, to: 1 }, duration: 300, ease: 'Back.Out' });
        }
        return;
      }
      case 'stone': {
        const bv = this.blockViews.get(h.id);
        sfx.thud();
        this.fx.burst(x, y, STONE_COLOR, 1.1);
        this.fx.shake(90, 0.003);
        if (!bv) return;
        if (h.hp > 0) {
          bv.img.setTexture(ensureBlockTexture(this.scene, 'stone', h.hp, bv.block.maxHp));
          tw.add({ targets: bv.img, angle: { from: -6, to: 6 }, duration: 50, yoyo: true, repeat: 1, onComplete: () => bv.img.setAngle(0) });
        } else {
          this.blockViews.delete(h.id);
          tw.add({ targets: bv.img, scale: 0.2, alpha: 0, angle: 40, duration: 300, ease: 'Back.In', onComplete: () => bv.img.destroy() });
        }
        return;
      }
      case 'bus': {
        const bv = this.blockViews.get(h.id);
        if (!bv) return;
        const bx = bv.img.x;
        const by = bv.img.y;
        this.fx.burst(bx, by, BUS_COLOR, 0.9);
        this.knockOff(bx, by);
        if (h.hp > 0) {
          sfx.horn();
          bv.img.setTexture(ensureBlockTexture(this.scene, 'bus', h.hp, bv.block.maxHp));
          tw.add({ targets: bv.img, x: { from: bx - 8, to: bx }, duration: 220, ease: 'Elastic.Out' });
        } else {
          // Every defender is off: the bus drives away.
          this.blockViews.delete(h.id);
          sfx.horn(true);
          bv.img.setTexture(ensureBlockTexture(this.scene, 'bus', 0, bv.block.maxHp));
          this.fx.floatText(bx, by - 40, 'BUS GONE!', 54, '#ffe066');
          tw.chain({
            targets: bv.img,
            tweens: [
              { x: bx - 14, duration: 140, ease: 'Quad.Out' },
              { x: bx + 900, alpha: 0.6, duration: 520, ease: 'Quad.In' },
            ],
            onComplete: () => bv.img.destroy(),
          });
        }
        return;
      }
    }
  }

  /** A defender flies off the bus. */
  private knockOff(x: number, y: number): void {
    const head = this.scene.add.image(x, y - 10, 'p-head').setDepth(56);
    const dir = Math.random() < 0.5 ? -1 : 1;
    this.scene.tweens.add({ targets: head, x: x + dir * 160, angle: dir * 300, duration: 600, ease: 'Linear' });
    this.scene.tweens.add({
      targets: head,
      y: { from: y - 10, to: y - 150 },
      alpha: 0,
      duration: 600,
      ease: 'Quad.Out',
      onComplete: () => head.destroy(),
    });
  }

  private blastFx(b: Blast): void {
    const x = this.cellX(b.pos.c);
    const y = this.cellY(b.pos.r);
    const color = pieceColor(b.color ?? -1);
    const w = this.width + 40;
    const h = this.height + 40;
    const row = (r: number, t = 1): void => {
      if (r >= 0 && r < this.rows) this.fx.beam(this.centerX, this.cellY(r), 0, w, color, t);
    };
    const col = (c: number, t = 1): void => {
      if (c >= 0 && c < this.cols) this.fx.beam(this.cellX(c), this.centerY, 90, h, color, t);
    };
    switch (b.kind) {
      case 'row':
        row(b.pos.r);
        this.fx.glow(x, y, color, 1.3);
        sfx.line();
        this.fx.shake(110, 0.003);
        break;
      case 'col':
        col(b.pos.c);
        this.fx.glow(x, y, color, 1.3);
        sfx.line();
        this.fx.shake(110, 0.003);
        break;
      case 'cross':
        row(b.pos.r, 1.2);
        col(b.pos.c, 1.2);
        this.fx.glow(x, y, 0xffffff, 2);
        sfx.line();
        this.fx.shake(200, 0.007);
        break;
      case 'bigCross':
        for (let d = -1; d <= 1; d++) {
          row(b.pos.r + d, 1.1);
          col(b.pos.c + d, 1.1);
        }
        this.fx.glow(x, y, 0xffffff, 2.6);
        sfx.line();
        sfx.bomb();
        this.fx.shake(260, 0.01);
        break;
      case 'bomb':
        this.fx.ring(x, y, color, 2.3);
        this.fx.glow(x, y, color, 2.3);
        sfx.bomb();
        this.fx.shake(180, 0.007);
        break;
      case 'bigBomb':
        this.fx.ring(x, y, color, 3.8, 480);
        this.fx.ring(x, y, 0xffffff, 2.6, 380);
        this.fx.glow(x, y, color, 3.6, 480);
        sfx.bomb();
        this.fx.shake(300, 0.013);
        break;
      case 'color': {
        this.fx.glow(x, y, 0xffd54f, 2.4, 500);
        sfx.golden();
        const targets = [...b.targets].sort((p, q) => Math.hypot(p.r - b.pos.r, p.c - b.pos.c) - Math.hypot(q.r - b.pos.r, q.c - b.pos.c));
        targets.forEach((p, i) => {
          this.scene.time.delayedCall(Math.min(i * 22, 400), () => this.fx.bolt(x, y, this.cellX(p.c), this.cellY(p.r), color));
        });
        break;
      }
      case 'all':
        this.fx.flash(0.75, 420);
        sfx.golden();
        sfx.bomb();
        this.fx.shake(420, 0.016);
        for (let i = 0; i < 18; i++) {
          const p = b.targets[Math.floor(Math.random() * b.targets.length)];
          if (p) this.scene.time.delayedCall(i * 25, () => this.fx.bolt(x, y, this.cellX(p.c), this.cellY(p.r), 0xffd54f));
        }
        break;
    }
  }

  /**
   * Every piece follows its path one cell per tick, so whole columns move together; runs of steps in the
   * same direction become one tween. Pieces passing a gap in the shape go behind the board overlay.
   */
  private async animFall(s: StepOf<'fall'>): Promise<void> {
    let end = 0;
    let landed = false;
    const run = (v: TileView, start: Pos, path: PathPoint[]): void => {
      if (path.length === 0) return;
      const segs: { to: PathPoint; t0: number; t1: number; dr: number; dc: number }[] = [];
      let prev: Pos = start;
      for (const p of path) {
        const dr = Math.sign(p.r - prev.r);
        const dc = Math.sign(p.c - prev.c);
        const last = segs.at(-1);
        if (last && last.t1 === p.t - 1 && last.dr === dr && last.dc === dc) {
          last.to = p;
          last.t1 = p.t;
        } else segs.push({ to: p, t0: p.t - 1, t1: p.t, dr, dc });
        prev = p;
      }
      const jitter = ((start.c * 7) % 4) * 10;
      let clock = 0;
      const tweens = segs.map((sg, i) => {
        const delay = (i === 0 ? sg.t0 * TICK_MS + jitter : sg.t0 * TICK_MS + jitter - clock) || 0;
        const duration = (sg.t1 - sg.t0) * TICK_MS;
        clock = sg.t1 * TICK_MS + jitter;
        return { x: this.cellX(sg.to.c), y: this.cellY(sg.to.r), duration, delay: Math.max(0, delay), ease: i === 0 ? 'Sine.In' : 'Linear' };
      });
      this.scene.tweens.chain({
        targets: v.c,
        tweens,
        onComplete: () => {
          this.scene.tweens.add({ targets: v.c, scaleX: 1.12, scaleY: 0.86, duration: 70, yoyo: true, ease: 'Quad.Out' });
          if (!landed) {
            landed = true;
            sfx.land();
          }
        },
      });
      end = Math.max(end, clock + 140);
    };
    for (const m of s.moves) {
      const v = this.views.get(m.id);
      if (!v) continue;
      if (m.path?.length) run(v, m.from, m.path);
      else run(v, m.from, [{ ...m.to, t: Math.max(1, m.to.r - m.from.r) }]);
    }
    for (const sp of s.spawns) {
      const path = sp.path?.length ? sp.path : [{ ...sp.to, t: 1 }];
      const start = { r: path[0].r - 1, c: path[0].c };
      run(this.makeView(sp.tile, this.cellX(start.c), this.cellY(start.r)), start, path);
    }
    await delayP(this.scene, end);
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
        await tweenP(this.scene, { targets: v.c, y: netY, scale: 0.8, angle: 240, duration: 420, ease: 'Quad.In' });
        this.fx.burst(v.c.x, netY, 0xffffff, 1.6);
        this.fx.ring(v.c.x, netY, 0xffffff, 1.6);
        this.destroyView(v);
      }),
    );
    sfx.goal();
    this.fx.flash(0.35, 300);
    this.fx.shake(260, 0.008);
    await this.fx.banner('GOAL!', '#ffe066', 200, 520);
  }

  private async animShuffle(s: StepOf<'shuffle'>): Promise<void> {
    void this.fx.banner('Shuffle!', '#9be7ff', 110, 300, this.centerY);
    await Promise.all(
      s.moves.map((m) => {
        const v = this.views.get(m.id);
        if (!v) return Promise.resolve();
        return tweenP(this.scene, { targets: v.c, x: this.cellX(m.to.c), y: this.cellY(m.to.r), duration: 560, ease: 'Back.InOut' });
      }),
    );
  }
}
