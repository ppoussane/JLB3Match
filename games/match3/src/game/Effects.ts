import Phaser from 'phaser';
import { hexNum } from '../art/canvas';
import { GAME_W, textStyle } from '../config';
import { PIECES } from '../data/pieces';
import { DESIGN_H, layout } from '../ui/layout';
import { delayP, tweenP } from '../ui/ui';

export const pieceColor = (color: number): number => (color >= 0 ? hexNum(PIECES[color].color) : 0xffd54f);

const ADD = Phaser.BlendModes.ADD;

/** Particles, beams, shockwaves and big text. All fire-and-forget unless they return a promise. */
export class Effects {
  private readonly spark: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly confetti: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly stars: Phaser.GameObjects.Particles.ParticleEmitter;

  constructor(private readonly scene: Phaser.Scene) {
    this.spark = scene.add
      .particles(0, 0, 'p-spark', {
        lifespan: 420,
        speed: { min: 120, max: 400 },
        scale: { start: 0.85, end: 0 },
        alpha: { start: 1, end: 0 },
        gravityY: 500,
        blendMode: ADD,
        emitting: false,
      })
      .setDepth(50);
    this.confetti = scene.add
      .particles(0, 0, 'p-confetti', {
        lifespan: { min: 600, max: 1000 },
        speed: { min: 200, max: 480 },
        angle: { min: 200, max: 340 },
        gravityY: 1500,
        rotate: { min: 0, max: 360 },
        scale: { min: 0.7, max: 1.25 },
        alpha: { start: 1, end: 0, ease: 'Quad.In' },
        emitting: false,
      })
      .setDepth(50);
    this.stars = scene.add
      .particles(0, 0, 'p-star', {
        lifespan: 700,
        speed: { min: 60, max: 260 },
        scale: { start: 0.75, end: 0 },
        rotate: { start: 0, end: 220 },
        blendMode: ADD,
        emitting: false,
      })
      .setDepth(51);
  }

  burst(x: number, y: number, color: number, power = 1): void {
    this.spark.setParticleTint(color);
    this.spark.explode(Math.round(7 * power), x, y);
    this.confetti.setParticleTint(color);
    this.confetti.explode(Math.round(4 * power), x, y);
  }

  sparkle(x: number, y: number, count = 6, color = 0xffffff): void {
    this.stars.setParticleTint(color);
    this.stars.explode(count, x, y);
  }

  ring(x: number, y: number, color: number, scale: number, duration = 380): void {
    const img = this.scene.add.image(x, y, 'p-ring').setTint(color).setBlendMode(ADD).setScale(0.15).setDepth(45);
    this.scene.tweens.add({ targets: img, scale, alpha: 0, duration, ease: 'Cubic.Out', onComplete: () => img.destroy() });
  }

  glow(x: number, y: number, color: number, scale = 1.6, duration = 360): void {
    const img = this.scene.add.image(x, y, 'p-glow').setTint(color).setBlendMode(ADD).setScale(0.2).setDepth(44);
    this.scene.tweens.add({ targets: img, scale, alpha: 0, duration, ease: 'Quad.Out', onComplete: () => img.destroy() });
  }

  /** A light beam across a row (angle 0) or column (angle 90). */
  beam(x: number, y: number, angle: number, length: number, color: number, thickness = 1): void {
    const outer = this.scene.add.image(x, y, 'p-beam').setTint(color).setBlendMode(ADD).setAngle(angle).setDepth(46);
    outer.setDisplaySize(length, 130 * thickness);
    const core = this.scene.add.image(x, y, 'p-beam').setBlendMode(ADD).setAngle(angle).setDepth(46);
    core.setDisplaySize(length, 56 * thickness);
    for (const img of [outer, core]) {
      const sy = img.scaleY;
      img.scaleY = sy * 0.2;
      this.scene.tweens.chain({
        targets: img,
        tweens: [
          { scaleY: sy, duration: 70, ease: 'Quad.Out' },
          { scaleY: sy * 0.05, alpha: 0, duration: 380, ease: 'Quad.In' },
        ],
        onComplete: () => img.destroy(),
      });
    }
  }

  /** Jagged lightning from the golden ball to a target. */
  bolt(x1: number, y1: number, x2: number, y2: number, color: number): void {
    const g = this.scene.add.graphics().setDepth(47).setBlendMode(ADD);
    const steps = 7;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const j = i === 0 || i === steps ? 0 : (Math.random() - 0.5) * 34;
      pts.push({ x: x1 + dx * t + nx * j, y: y1 + dy * t + ny * j });
    }
    const draw = (width: number, c: number, a: number): void => {
      g.lineStyle(width, c, a);
      g.beginPath();
      g.moveTo(pts[0].x, pts[0].y);
      for (const p of pts.slice(1)) g.lineTo(p.x, p.y);
      g.strokePath();
    };
    draw(14, color, 0.45);
    draw(5, 0xffffff, 1);
    this.scene.tweens.add({ targets: g, alpha: 0, duration: 340, ease: 'Quad.In', onComplete: () => g.destroy() });
  }

  flash(alpha = 0.6, duration = 260): void {
    const r = this.scene.add.rectangle(GAME_W / 2, layout.H / 2, GAME_W, layout.H, 0xffffff, alpha).setDepth(70);
    this.scene.tweens.add({ targets: r, alpha: 0, duration, onComplete: () => r.destroy() });
  }

  shake(duration = 160, intensity = 0.006): void {
    this.scene.cameras.main.shake(duration, intensity);
  }

  floatText(x: number, y: number, text: string, size = 50, color = '#ffe066'): void {
    const t = this.scene.add.text(x, y, text, textStyle(size, color)).setOrigin(0.5).setDepth(60).setScale(0.6);
    this.scene.tweens.add({ targets: t, scale: 1, duration: 160, ease: 'Back.Out' });
    this.scene.tweens.add({ targets: t, y: y - 90, alpha: 0, duration: 800, delay: 260, ease: 'Quad.In', onComplete: () => t.destroy() });
  }

  /** Big centred word that pops in and floats away (combo words, GOAL!, etc). */
  async banner(text: string, color: string, size = 130, hold = 420, y = DESIGN_H * 0.42 + layout.mid): Promise<void> {
    const t = this.scene.add
      .text(GAME_W / 2, y, text, textStyle(size, color, { strokeThickness: Math.round(size / 7) }))
      .setOrigin(0.5)
      .setDepth(65)
      .setScale(0)
      .setAngle(-8);
    await tweenP(this.scene, { targets: t, scale: 1, angle: 0, duration: 280, ease: 'Back.Out' });
    await delayP(this.scene, hold);
    await tweenP(this.scene, { targets: t, scale: 1.25, alpha: 0, y: y - 60, duration: 260, ease: 'Quad.In' });
    t.destroy();
  }

  /** Confetti falling from the top of the screen. */
  confettiRain(colors: number[], duration = 2600): void {
    const em = this.scene.add
      .particles(0, 0, 'p-confetti', {
        x: { min: 0, max: GAME_W },
        y: -30,
        lifespan: (3200 * layout.H) / DESIGN_H,
        speedY: { min: 250, max: 520 },
        speedX: { min: -120, max: 120 },
        rotate: { min: 0, max: 360 },
        scale: { min: 0.9, max: 1.6 },
        tint: colors,
        frequency: 12,
        quantity: 2,
      })
      .setDepth(80);
    this.scene.time.delayedCall(duration, () => em.stop());
    this.scene.time.delayedCall(duration + 3500, () => em.destroy());
  }
}
