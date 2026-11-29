import Phaser from 'phaser';
import { sfx } from '../audio/sfx';
import { textStyle } from '../config';

export function tweenP(scene: Phaser.Scene, config: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
  return new Promise((resolve) => {
    scene.tweens.add({ ...config, onComplete: () => resolve() });
  });
}

export function delayP(scene: Phaser.Scene, ms: number): Promise<void> {
  return new Promise((resolve) => {
    if (ms <= 0) resolve();
    else scene.time.delayedCall(ms, () => resolve());
  });
}

/** Seconds as minutes and seconds: 75 -> "1:15". */
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Rounded translucent panel with a soft edge. */
export function panel(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: { color?: number; alpha?: number; radius?: number; border?: number; borderAlpha?: number } = {},
): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics();
  const r = opts.radius ?? 32;
  g.fillStyle(0x000000, 0.35);
  g.fillRoundedRect(x, y + 8, w, h, r);
  g.fillStyle(opts.color ?? 0x0d1b3d, opts.alpha ?? 0.92);
  g.fillRoundedRect(x, y, w, h, r);
  g.lineStyle(4, opts.border ?? 0xffffff, opts.borderAlpha ?? 0.14);
  g.strokeRoundedRect(x + 2, y + 2, w - 4, h - 4, r - 2);
  return g;
}

export interface ButtonOpts {
  texture?: string;
  label?: string;
  icon?: string;
  iconScale?: number;
  fontSize?: number;
  width?: number;
  onClick: () => void;
}

/** A pressable button: image background with a label or icon, bouncy press feedback and a click sound. */
export class Button extends Phaser.GameObjects.Container {
  readonly bg: Phaser.GameObjects.Image;
  label?: Phaser.GameObjects.Text;
  icon?: Phaser.GameObjects.Image;
  private enabled = true;

  constructor(scene: Phaser.Scene, x: number, y: number, opts: ButtonOpts) {
    super(scene, x, y);
    this.bg = scene.add.image(0, 0, opts.texture ?? 'btn-green');
    if (opts.width) this.bg.setDisplaySize(opts.width, (this.bg.height * opts.width) / this.bg.width);
    this.add(this.bg);
    const faceY = -this.bg.displayHeight * 0.04;
    if (opts.icon) {
      this.icon = scene.add.image(0, faceY, opts.icon).setScale(opts.iconScale ?? 1);
      this.add(this.icon);
    }
    if (opts.label) {
      this.label = scene.add.text(opts.icon ? 30 : 0, faceY, opts.label, textStyle(opts.fontSize ?? 56)).setOrigin(0.5);
      this.add(this.label);
      if (this.icon) this.icon.x = -this.label.width / 2 - 10;
    }
    this.setSize(this.bg.displayWidth, this.bg.displayHeight);
    this.setInteractive({ useHandCursor: true });
    this.on('pointerover', () => this.enabled && scene.tweens.add({ targets: this, scale: 1.05, duration: 120, ease: 'Quad.Out' }));
    this.on('pointerout', () => scene.tweens.add({ targets: this, scale: 1, duration: 120, ease: 'Quad.Out' }));
    this.on('pointerdown', () => {
      if (!this.enabled) return;
      sfx.unlock();
      sfx.click();
      scene.tweens.add({ targets: this, scale: 0.92, duration: 70, yoyo: true, ease: 'Quad.Out' });
    });
    this.on('pointerup', () => {
      if (!this.enabled) return;
      opts.onClick();
    });
    scene.add.existing(this);
  }

  setEnabled(on: boolean): this {
    this.enabled = on;
    this.setAlpha(on ? 1 : 0.5);
    return this;
  }
}

/** Fades the camera out, then starts a scene (which fades itself in). */
export function goTo(scene: Phaser.Scene, key: string, data?: object): void {
  scene.input.enabled = false;
  scene.cameras.main.fadeOut(220, 5, 12, 30);
  scene.cameras.main.once('camerafadeoutcomplete', () => scene.scene.start(key, data));
}

export function fadeIn(scene: Phaser.Scene): void {
  scene.cameras.main.fadeIn(260, 5, 12, 30);
}
