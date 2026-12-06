import Phaser from 'phaser';
import { darken, hexNum, lighten } from '../art/canvas';
import { GAME_W, textStyle } from '../config';
import { PIECES } from '../data/pieces';
import { hasRtl } from '../i18n';
import { DESIGN_H, layout } from '../ui/layout';
import { delayP } from '../ui/ui';

export const pieceColor = (color: number): number => (color >= 0 ? hexNum(PIECES[color].color) : 0xffd54f);

const ADD = Phaser.BlendModes.ADD;

type Emitter = Phaser.GameObjects.Particles.ParticleEmitter;

/**
 * Particles, shots, explosions, shockwaves and big text. All fire-and-forget unless they return a promise.
 * Sizes are for a 108-unit cell; `k` scales them to the level's cell.
 */
export class Effects {
  private readonly spark: Emitter;
  private readonly trailSpark: Emitter;
  private readonly shard: Emitter;
  private readonly debris: Emitter;
  private readonly stars: Emitter;
  private readonly puffs: Emitter;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly k = 1,
  ) {
    const p = (key: string, depth: number, config: Phaser.Types.GameObjects.Particles.ParticleEmitterConfig): Emitter =>
      scene.add.particles(0, 0, key, { emitting: false, ...config }).setDepth(depth);
    this.puffs = p('p-puff', 43, {
      lifespan: { min: 380, max: 620 },
      speed: { min: 40 * k, max: 170 * k },
      scale: { start: 0.35 * k, end: 1.15 * k, ease: 'Quad.Out' },
      alpha: { start: 0.55, end: 0, ease: 'Quad.In' },
      rotate: { min: 0, max: 360 },
    });
    this.shard = p('p-shard', 49, {
      lifespan: { min: 360, max: 640 },
      speed: { min: 150 * k, max: 430 * k },
      gravityY: 1500 * k,
      rotate: { start: 0, end: 420 },
      scale: { start: 0.95 * k, end: 0.25 * k },
      alpha: { start: 1, end: 0, ease: 'Expo.In' },
    });
    this.debris = p('p-shard', 49, {
      lifespan: { min: 480, max: 900 },
      speed: { min: 260 * k, max: 820 * k },
      gravityY: 1700 * k,
      rotate: { start: 0, end: 700 },
      scale: { start: 1.35 * k, end: 0.4 * k },
      alpha: { start: 1, end: 0, ease: 'Expo.In' },
    });
    this.spark = p('p-spark', 50, {
      lifespan: { min: 260, max: 460 },
      speed: { min: 120 * k, max: 420 * k },
      scale: { start: 0.8 * k, end: 0 },
      alpha: { start: 1, end: 0 },
      gravityY: 420 * k,
      blendMode: ADD,
    });
    this.trailSpark = p('p-spark', 46, {
      lifespan: { min: 200, max: 380 },
      speed: { min: 0, max: 70 * k },
      scale: { start: 0.75 * k, end: 0 },
      alpha: { start: 0.9, end: 0 },
      blendMode: ADD,
    });
    this.stars = p('p-star', 51, {
      lifespan: { min: 420, max: 760 },
      speed: { min: 60 * k, max: 290 * k },
      scale: { start: 0.8 * k, end: 0 },
      rotate: { start: 0, end: 260 },
      blendMode: ADD,
    });
  }

  private at(emitter: Emitter, count: number, x: number, y: number, color: number): void {
    if (count <= 0) return;
    emitter.setParticleTint(color);
    emitter.explode(count, x, y);
  }

  /** A piece bursts: splinters and sparks in its colour, and a quick ring. */
  burst(x: number, y: number, color: number, power = 1): void {
    this.at(this.shard, Math.round(6 * power), x, y, color);
    this.at(this.spark, Math.round(5 * power), x, y, color);
    this.ring(x, y, color, 0.66 * this.k * Math.sqrt(power), 280);
  }

  /** Something hard breaks: bigger splinters and a little dust. */
  shatter(x: number, y: number, color: number, count = 8, dust = 3): void {
    this.at(this.debris, count, x, y, color);
    this.at(this.puffs, dust, x, y, color);
  }

  sparkle(x: number, y: number, count = 6, color = 0xffffff): void {
    this.at(this.stars, count, x, y, color);
  }

  /** One spark left behind by something flying past. */
  trail(x: number, y: number, color: number): void {
    this.trailSpark.setParticleTint(color);
    this.trailSpark.emitParticleAt(x, y, 1);
  }

  ring(x: number, y: number, color: number, scale: number, duration = 380): void {
    const img = this.scene.add.image(x, y, 'p-ring').setTint(color).setBlendMode(ADD).setScale(scale * 0.2).setDepth(45);
    this.scene.tweens.add({ targets: img, scale, duration, ease: 'Cubic.Out' });
    this.scene.tweens.add({ targets: img, alpha: 0, duration, ease: 'Quad.In', onComplete: () => img.destroy() });
  }

  glow(x: number, y: number, color: number, scale = 1.6, duration = 360): void {
    const img = this.scene.add.image(x, y, 'p-glow').setTint(color).setBlendMode(ADD).setScale(0.2 * this.k).setDepth(44);
    this.scene.tweens.add({ targets: img, scale: scale * this.k, alpha: 0, duration, ease: 'Quad.Out', onComplete: () => img.destroy() });
  }

  /** Light rays that open, turn and fade behind something special. */
  rays(x: number, y: number, color: number, scale = 1, duration = 620, depth = 43): void {
    const img = this.scene.add.image(x, y, 'p-rays').setTint(color).setBlendMode(ADD).setScale(0).setAngle(Math.random() * 60).setDepth(depth);
    this.scene.tweens.add({ targets: img, angle: img.angle + 55, duration, ease: 'Sine.Out' });
    this.scene.tweens.chain({
      targets: img,
      tweens: [
        { scale: scale * this.k, duration: duration * 0.35, ease: 'Back.Out' },
        { alpha: 0, scale: scale * this.k * 1.1, duration: duration * 0.65, ease: 'Quad.In' },
      ],
      onComplete: () => img.destroy(),
    });
  }

  /**
   * A shot along a line: a spinning football with a tail of light and sparks, and a beam that opens behind it.
   * (dx, dy) is the direction, one of them 0.
   */
  shot(x: number, y: number, dx: number, dy: number, length: number, color: number, duration: number, thick = 1): void {
    const { scene, k } = this;
    const angle = Phaser.Math.RadToDeg(Math.atan2(dy, dx));
    for (const [tint, wide, alpha] of [
      [color, 104, 0.75],
      [0xffffff, 30, 0.9],
    ]) {
      const beam = scene.add.image(x, y, 'p-beam').setOrigin(0, 0.5).setAngle(angle).setTint(tint).setAlpha(alpha).setBlendMode(ADD).setDepth(46);
      beam.setDisplaySize(1, wide * thick * k);
      const full = length / beam.width;
      const sy = beam.scaleY;
      scene.tweens.chain({
        targets: beam,
        tweens: [
          { scaleX: full, duration, ease: 'Linear' },
          { scaleY: sy * 0.04, alpha: 0, duration: 260, ease: 'Quad.In' },
        ],
        onComplete: () => beam.destroy(),
      });
    }
    const tail = scene.add.image(0, 0, 'p-comet').setOrigin(0.88, 0.5).setAngle(angle).setTint(color).setBlendMode(ADD).setScale(0.3 * k, 1.15 * k * thick);
    const ball = scene.add.image(0, 0, 'ball').setScale(0.62 * k);
    const c = scene.add.container(x, y, [tail, ball]).setDepth(48);
    scene.tweens.add({ targets: tail, scaleX: 1.05 * k, duration: Math.min(duration, 160), ease: 'Quad.Out' });
    scene.tweens.add({ targets: ball, angle: 540 * (dx + dy), duration });
    let last = 0;
    scene.tweens.add({
      targets: c,
      x: x + dx * length,
      y: y + dy * length,
      duration,
      ease: 'Linear',
      onUpdate: () => {
        const gone = Math.abs(c.x - x) + Math.abs(c.y - y);
        for (; last < gone; last += 26 * k) this.trail(x + dx * last + (dy ? (Math.random() - 0.5) * 44 * k : 0), y + dy * last + (dx ? (Math.random() - 0.5) * 44 * k : 0), Math.random() < 0.5 ? color : 0xffffff);
      },
      onComplete: () => {
        scene.tweens.add({ targets: c, alpha: 0, scale: 1.5, duration: 110, onComplete: () => c.destroy() });
        this.sparkle(c.x, c.y, 5, color);
      },
    });
  }

  /** A bomb goes off: a white-hot flash, fire in its colour, two shockwaves, splinters and smoke. */
  explosion(x: number, y: number, color: number, radius: number): void {
    const { scene } = this;
    const core = scene.add.image(x, y, 'p-glow').setBlendMode(ADD).setScale(0.3).setDepth(48);
    scene.tweens.chain({
      targets: core,
      tweens: [
        { scale: (radius * 1.7) / 256, duration: 80, ease: 'Quad.Out' },
        { scale: (radius * 1.2) / 256, alpha: 0, duration: 170, ease: 'Quad.Out' },
      ],
      onComplete: () => core.destroy(),
    });
    this.glow(x, y, color, (radius * 2.7) / 256 / this.k, 380);
    this.rays(x, y, color, (radius * 2.6) / 384 / this.k, 420, 44);
    this.ring(x, y, 0xffffff, (radius * 2.5) / 200, 330);
    scene.time.delayedCall(70, () => this.ring(x, y, color, (radius * 3.2) / 200, 460));
    const big = radius > 260 * this.k;
    this.at(this.debris, big ? 26 : 15, x, y, color);
    this.at(this.spark, big ? 16 : 10, x, y, 0xffffff);
    this.at(this.puffs, big ? 12 : 7, x, y, 0xe8ecf6);
  }

  /** Flickering lightning from the golden ball to a piece. */
  bolt(x1: number, y1: number, x2: number, y2: number, color: number): void {
    const g = this.scene.add.graphics().setDepth(47).setBlendMode(ADD);
    const steps = 7;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const strike = (): void => {
      g.clear();
      const pts = Array.from({ length: steps + 1 }, (_, i) => {
        const t = i / steps;
        const j = i === 0 || i === steps ? 0 : (Math.random() - 0.5) * 46 * this.k;
        return { x: x1 + dx * t + nx * j, y: y1 + dy * t + ny * j };
      });
      for (const [width, c, a] of [
        [18, color, 0.4],
        [6, 0xffffff, 1],
      ]) {
        g.lineStyle(width, c, a);
        g.beginPath();
        g.moveTo(pts[0].x, pts[0].y);
        for (const p of pts.slice(1)) g.lineTo(p.x, p.y);
        g.strokePath();
      }
    };
    strike();
    this.scene.time.addEvent({ delay: 45, repeat: 2, callback: strike });
    this.scene.tweens.add({ targets: g, alpha: 0, duration: 170, delay: 130, ease: 'Quad.In', onComplete: () => g.destroy() });
    this.glow(x2, y2, color, 0.75, 260);
    this.sparkle(x2, y2, 3, 0xfff2b0);
  }

  flash(alpha = 0.6, duration = 260): void {
    const r = this.scene.add.rectangle(GAME_W / 2, layout.H / 2, GAME_W, layout.H, 0xffffff, alpha).setDepth(70);
    this.scene.tweens.add({ targets: r, alpha: 0, duration, onComplete: () => r.destroy() });
  }

  shake(duration = 160, intensity = 0.006): void {
    this.scene.cameras.main.shake(duration, intensity);
  }

  /** Something is stamped into place on the results: light and stars burst out round it, in front of everything. */
  stamp(x: number, y: number, color: number, power = 1): void {
    this.rays(x, y, color, (1.1 * power) / this.k, 520, 92);
    const ring = this.scene.add.image(x, y, 'p-ring').setTint(color).setBlendMode(ADD).setScale(0.3).setDepth(92);
    this.scene.tweens.add({ targets: ring, scale: 1.5 * power, alpha: 0, duration: 420, ease: 'Cubic.Out', onComplete: () => ring.destroy() });
    const stars = this.scene.add
      .particles(x, y, 'p-star', { lifespan: { min: 420, max: 820 }, speed: { min: 140, max: 520 * power }, scale: { start: 1, end: 0 }, rotate: { start: 0, end: 260 }, gravityY: 500, tint: color, blendMode: ADD, emitting: false })
      .setDepth(93);
    stars.explode(Math.round(14 * power));
    this.scene.time.delayedCall(900, () => stars.destroy());
  }

  /** A quick push in of the camera, for the biggest blasts. */
  punch(amount = 0.02): void {
    const cam = this.scene.cameras.main;
    this.scene.tweens.killTweensOf(cam);
    cam.setZoom(1);
    this.scene.tweens.chain({
      targets: cam,
      tweens: [
        { zoom: 1 + amount, duration: 60, ease: 'Quad.Out' },
        { zoom: 1, duration: 260, ease: 'Sine.Out' },
      ],
    });
  }

  floatText(x: number, y: number, text: string, size = 50, color = '#ffe066'): void {
    const t = this.scene.add.text(x, y, text, textStyle(size, color, { strokeThickness: Math.round(size / 6) })).setOrigin(0.5).setDepth(60).setScale(0.2);
    // Keep wide numbers from running off the side of the screen.
    t.x = Phaser.Math.Clamp(x, t.width / 2 + 12, GAME_W - t.width / 2 - 12);
    this.scene.tweens.chain({
      targets: t,
      tweens: [
        { scale: 1.12, y: y - 22, duration: 170, ease: 'Back.Out' },
        { scale: 1, duration: 120, ease: 'Sine.InOut' },
        { y: y - 96, alpha: 0, duration: 520, delay: 140, ease: 'Quad.In' },
      ],
      onComplete: () => t.destroy(),
    });
  }

  /**
   * Big centred words whose letters bounce in one after another, then fly off (combo words, GOAL!, etc).
   * Persian letters join up, so a Persian text bounces in word by word instead, laid out right to left.
   */
  async banner(text: string, color: string, size = 130, hold = 420, y = DESIGN_H * 0.42 + layout.mid): Promise<void> {
    const { scene } = this;
    const c = scene.add.container(GAME_W / 2, y).setDepth(65);
    const stroke = Math.round(size / 7);
    const rtl = hasRtl(text);
    const letters: Phaser.GameObjects.Text[] = [];
    let x = 0;
    for (const ch of rtl ? text.split(/( )/) : text) {
      if (ch === ' ') {
        x += size * 0.28;
        continue;
      }
      if (!ch) continue;
      const t = scene.add.text(0, 0, ch, textStyle(size, color, { strokeThickness: stroke })).setOrigin(0.5);
      const g = t.context.createLinearGradient(0, 0, 0, t.height);
      g.addColorStop(0.15, lighten(color, 0.75));
      g.addColorStop(0.5, color);
      g.addColorStop(0.85, darken(color, 0.16));
      t.setFill(g);
      const w = t.width - stroke + size * 0.015;
      t.x = x + w / 2;
      x += w;
      letters.push(t);
    }
    // Centred; right to left, the first word goes on the right.
    for (const t of letters) t.x = rtl ? x / 2 - t.x : t.x - x / 2;
    c.add(letters);
    c.setScale(Math.min(1, 1000 / x));
    const tint = hexNum(color);
    const back = scene.add.image(GAME_W / 2, y, 'p-glow').setTint(tint).setBlendMode(ADD).setDepth(64).setAlpha(0);
    back.setDisplaySize(Math.min(1500, x * 1.5 + 200), size * 3);
    scene.tweens.add({ targets: back, alpha: 0.5, duration: 200 });
    if (size >= 128) {
      this.rays(GAME_W / 2, y, tint, (2.4 * size) / 130 / this.k, 620 + hold, 63);
      this.sparkle(GAME_W / 2, y, 14, tint);
    }
    const step = Math.min(26, 240 / letters.length);
    letters.forEach((t, i) => {
      t.setScale(0).setAngle((i % 2 ? 1 : -1) * 16);
      t.y = size * 0.45;
      scene.tweens.add({ targets: t, scale: 1, y: 0, angle: 0, duration: 300, delay: i * step, ease: 'Back.Out', easeParams: [2.4] });
    });
    await delayP(scene, 260 + step * letters.length + hold);
    letters.forEach((t, i) => scene.tweens.add({ targets: t, y: -size * 0.7, scale: 1.2, alpha: 0, duration: 200, delay: i * 10, ease: 'Quad.In' }));
    scene.tweens.add({ targets: back, alpha: 0, duration: 200 });
    await delayP(scene, 210 + letters.length * 10);
    back.destroy();
    c.destroy();
  }

  /** Confetti falling from the top of the screen, in front of the dimmed pitch but behind the results. */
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
      .setDepth(90.5);
    this.scene.time.delayedCall(duration, () => em.stop());
    this.scene.time.delayedCall(duration + 3500, () => em.destroy());
  }
}
