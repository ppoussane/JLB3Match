import Phaser from 'phaser';
import { type Lineup, tileKey } from '../art/textures';
import { sfx } from '../audio/sfx';
import { FONT_BODY, textStyle } from '../config';
import type { Goal, Hit, LevelDef, RemovedTile, SpeedTimes } from '../core/types';
import { formatTime, panel } from '../ui/ui';

const DIAL = { x: 540, y: 272, r: 92 };

/**
 * Clock pill colours, from the best speed reward still within reach down to none: gold while the player is
 * on record pace, blue for the top 10%, green for beating the average, and plain once none is left.
 */
const CLOCK_COLORS = [0x2a3c6b, 0x1c8a47, 0x1f6fc0, 0xc98a0c];

interface GoalItem {
  icon: Phaser.GameObjects.Image;
  text: Phaser.GameObjects.Text;
  target: number;
  done: boolean;
  baseScale: number;
}

const label = (size: number): Phaser.Types.GameObjects.Text.TextStyle =>
  textStyle(size, '#9fc3ff', { font: FONT_BODY, strokeThickness: 0, shadow: false });

/** The icon for a goal and its scale when it is one of `n` goals. */
export function goalIcon(goal: Goal, lineup: Lineup, n = 2): [string, number] {
  const k = n >= 4 ? 0.78 : n === 3 ? 0.9 : 1;
  switch (goal.type) {
    case 'collect':
      return [tileKey(lineup, goal.color), 0.86 * k];
    case 'balls':
      return ['ic-ball', 1.05 * k];
    case 'score':
      return ['ic-star', 0.95 * k];
    default:
      return [`ic-${goal.type}`, 1 * k];
  }
}

/** Goals (left), moves left with the match clock under them (centre), and score with star progress (right). */
export class Hud {
  private readonly ring: Phaser.GameObjects.Graphics;
  private readonly movesText: Phaser.GameObjects.Text;
  private readonly clockPill: Phaser.GameObjects.Graphics;
  private readonly clockText: Phaser.GameObjects.Text;
  private readonly scoreText: Phaser.GameObjects.Text;
  private readonly starFill: Phaser.GameObjects.Graphics;
  private readonly starIcons: Phaser.GameObjects.Image[] = [];
  private readonly goals: GoalItem[] = [];
  private readonly lit = [false, false, false];
  private shownScore = 0;
  private scoreTween?: Phaser.Tweens.Tween;
  private lastMoves = Infinity;
  private lastSecond = -1;
  private clockTier = -1;
  /** Centre and radius of the moves dial. */
  readonly dial: { x: number; y: number; r: number };

  /** `dy` moves the whole HUD down from its design position (see ui/layout.ts). */
  constructor(
    private readonly scene: Phaser.Scene,
    private readonly level: LevelDef,
    lineup: Lineup,
    private readonly dy = 0,
  ) {
    const depth = 20;
    this.dial = { ...DIAL, y: DIAL.y + dy };

    panel(scene, 36, 150 + dy, 372, 250).setDepth(depth);
    scene.add.text(222, 184 + dy, 'GOALS', label(30)).setOrigin(0.5).setDepth(depth);
    const n = level.goals.length;
    level.goals.forEach((g, i) => {
      const x = 36 + (372 / n) * (i + 0.5);
      const y = 262 + dy;
      const [key, scale] = goalIcon(g, lineup, n);
      const icon = scene.add.image(x, y, key).setScale(scale).setDepth(depth + 1);
      const target = g.type === 'score' ? g.target : g.count;
      const text = scene.add
        .text(x, y + 80, this.goalLabel(i, target), textStyle(g.type === 'score' || n >= 4 ? 38 : 46))
        .setOrigin(0.5)
        .setDepth(depth + 2);
      this.goals.push({ icon, text, target, done: false, baseScale: scale });
    });

    // Moves left on a dial, with the match clock in a pill across its bottom edge.
    const d = this.dial;
    const face = scene.add.graphics().setDepth(depth);
    face.fillStyle(0x000000, 0.35);
    face.fillCircle(d.x, d.y + 8, d.r + 22);
    face.fillStyle(0x0d1b3d, 0.96);
    face.fillCircle(d.x, d.y, d.r + 22);
    face.lineStyle(4, 0xffffff, 0.15);
    face.strokeCircle(d.x, d.y, d.r + 20);
    face.lineStyle(18, 0x1e2f5c, 1);
    face.strokeCircle(d.x, d.y, d.r);
    this.ring = scene.add.graphics().setDepth(depth + 1);
    this.movesText = scene.add.text(d.x, d.y - 20, '', textStyle(84)).setOrigin(0.5).setDepth(depth + 2);
    scene.add.text(d.x, d.y + 38, 'MOVES', label(26)).setOrigin(0.5).setDepth(depth + 2);
    this.clockPill = scene.add.graphics().setDepth(depth + 3);
    scene.add.image(d.x - 44, d.y + 104, 'ic-clock').setScale(0.34).setDepth(depth + 4);
    this.clockText = scene.add.text(d.x + 16, d.y + 104, '', textStyle(36)).setOrigin(0.5).setDepth(depth + 4);

    panel(scene, 672, 150 + dy, 372, 250).setDepth(depth);
    scene.add.text(858, 184 + dy, 'SCORE', label(30)).setOrigin(0.5).setDepth(depth);
    this.scoreText = scene.add.text(858, 254 + dy, '0', textStyle(68)).setOrigin(0.5).setDepth(depth + 1);
    const track = scene.add.graphics().setDepth(depth);
    track.fillStyle(0x060d22, 1);
    track.fillRoundedRect(704, 330 + dy, 308, 22, 11);
    this.starFill = scene.add.graphics().setDepth(depth + 1);
    level.stars.forEach((s) => {
      const x = Math.min(996, 704 + 308 * Math.min(1, s / level.stars[2]));
      this.starIcons.push(scene.add.image(x, 341 + dy, 'ic-star-off').setScale(0.5).setDepth(depth + 2));
    });
    this.setMoves(level.moves, level.moves);
    this.setClock(0, level.times);
  }

  private goalLabel(i: number, remaining: number): string {
    if (this.level.goals[i].type === 'score' && remaining >= 1000) return `${(remaining / 1000).toFixed(1).replace(/\.0$/, '')}k`;
    return String(remaining);
  }

  /** Redraws the moves dial. Returns true when a move has just taken the player into their last five. */
  setMoves(left: number, total: number): boolean {
    const d = this.dial;
    const frac = Phaser.Math.Clamp(left / total, 0, 1);
    const low = left <= 5;
    const color = low ? 0xff4d5a : frac > 0.5 ? 0x3ddc6a : 0xffcf3a;
    this.ring.clear();
    if (frac > 0.001) {
      this.ring.lineStyle(18, color, 1);
      this.ring.beginPath();
      this.ring.arc(d.x, d.y, d.r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac, false);
      this.ring.strokePath();
    }
    const dropped = left < this.lastMoves;
    this.lastMoves = left;
    this.movesText.setText(String(left)).setColor(low ? '#ff6b6b' : '#ffffff');
    if (!low || left <= 0 || !dropped) return false;
    this.scene.tweens.add({ targets: this.movesText, scale: { from: 1.3, to: 1 }, duration: 300, ease: 'Quad.Out' });
    return true;
  }

  /** Time taken so far, in a pill coloured by the best speed reward still within reach (see CLOCK_COLORS). */
  setClock(seconds: number, times: SpeedTimes): void {
    const s = Math.floor(seconds);
    if (s !== this.lastSecond) {
      this.lastSecond = s;
      this.clockText.setText(formatTime(s));
    }
    const tier = seconds < times.record ? 3 : seconds < times.top10 ? 2 : seconds < times.average ? 1 : 0;
    if (tier === this.clockTier) return;
    this.clockTier = tier;
    const d = this.dial;
    const g = this.clockPill.clear();
    g.fillStyle(0x000000, 0.35);
    g.fillRoundedRect(d.x - 78, d.y + 83, 156, 50, 25);
    g.fillStyle(CLOCK_COLORS[tier], 1);
    g.fillRoundedRect(d.x - 78, d.y + 79, 156, 50, 25);
    g.lineStyle(4, 0xffffff, 0.35);
    g.strokeRoundedRect(d.x - 76, d.y + 81, 152, 46, 23);
  }

  setScore(score: number, duration = 450): void {
    this.scoreTween?.stop();
    if (duration <= 0) {
      this.shownScore = score;
      this.renderScore();
      return;
    }
    this.scoreTween = this.scene.tweens.addCounter({
      from: this.shownScore,
      to: score,
      duration,
      ease: 'Quad.Out',
      onUpdate: (tw) => {
        this.shownScore = Math.round(tw.getValue() ?? score);
        this.renderScore();
      },
    });
  }

  private renderScore(): void {
    this.scoreText.setText(this.shownScore.toLocaleString('en-US'));
    const frac = Math.min(1, this.shownScore / this.level.stars[2]);
    this.starFill.clear();
    if (frac > 0) {
      this.starFill.fillStyle(0xffcf3a, 1);
      this.starFill.fillRoundedRect(706, 332 + this.dy, Math.max(18, 304 * frac), 18, 9);
    }
    this.level.stars.forEach((s, i) => {
      if (this.lit[i] || this.shownScore < s) return;
      this.lit[i] = true;
      const icon = this.starIcons[i].setTexture('ic-star');
      this.scene.tweens.add({ targets: icon, scale: { from: 1, to: 0.5 }, duration: 320, ease: 'Back.Out' });
      sfx.star(i);
    });
  }

  setGoals(values: number[]): void {
    values.forEach((v, i) => {
      const g = this.goals[i];
      if (!g || g.done) return;
      const remaining = Math.max(0, g.target - v);
      if (remaining > 0) {
        g.text.setText(this.goalLabel(i, remaining));
        return;
      }
      g.done = true;
      g.text.setVisible(false);
      const check = this.scene.add.image(g.icon.x + 38, g.icon.y + 40, 'ic-check').setScale(0).setDepth(23);
      this.scene.tweens.add({ targets: check, scale: 0.62, duration: 320, ease: 'Back.Out' });
      this.scene.tweens.add({ targets: g.icon, scale: { from: g.baseScale * 1.3, to: g.baseScale }, duration: 320, ease: 'Back.Out' });
      sfx.coin();
    });
  }

  goalPos(i: number): { x: number; y: number } {
    return { x: this.goals[i].icon.x, y: this.goals[i].icon.y };
  }

  bump(i: number): void {
    const g = this.goals[i];
    this.scene.tweens.add({ targets: g.icon, scale: { from: g.baseScale * 1.22, to: g.baseScale }, duration: 200, ease: 'Quad.Out' });
  }

  /** Which goal a cleared obstacle counts towards, or -1. */
  goalIndexForHit(h: Hit): number {
    if (h.hp > 0) return -1;
    return this.level.goals.findIndex((g, i) => !this.goals[i].done && g.type === h.type);
  }

  /** Which goal a removed tile counts towards, or -1. */
  goalIndexFor(r: RemovedTile): number {
    return this.level.goals.findIndex(
      (g, i) =>
        !this.goals[i].done &&
        ((g.type === 'collect' && r.kind === 'piece' && r.color === g.color) || (g.type === 'balls' && r.kind === 'ball')),
    );
  }
}
