import Phaser from 'phaser';

/**
 * Scrolls a scene's camera up and down: drag with a finger (it glides on after a flick) or turn the mouse wheel.
 * Things on screen that should stay put use setScrollFactor(0). Buttons check `dragged` so a drag that starts on
 * one doesn't press it.
 */
export class Scroller {
  /** The pointer has moved far enough since it went down to count as a drag. */
  dragged = false;
  private drag: { y: number; scroll: number } | null = null;
  /** How fast the camera is gliding after the player lets go, in units a ms. */
  private glide = 0;
  private lastMove = { y: 0, t: 0 };

  /** `min` and `max` are the camera's scrollY limits. */
  constructor(
    private readonly scene: Phaser.Scene,
    public min: number,
    public max: number,
  ) {
    const cam = (): Phaser.Cameras.Scene2D.Camera => scene.cameras.main;
    scene.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.drag = { y: p.y, scroll: cam().scrollY };
      this.dragged = false;
      this.glide = 0;
      this.lastMove = { y: p.y, t: scene.time.now };
    });
    scene.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!this.drag || !p.isDown || this.min === this.max) return;
      const dy = p.y - this.drag.y;
      if (Math.abs(dy) > 18) this.dragged = true;
      if (this.dragged) this.scrollTo(this.drag.scroll - dy);
      const dt = scene.time.now - this.lastMove.t;
      if (dt > 0) {
        this.glide = Phaser.Math.Linear(this.glide, (this.lastMove.y - p.y) / dt, 0.6);
        this.lastMove = { y: p.y, t: scene.time.now };
      }
    });
    scene.input.on('pointerup', () => {
      this.drag = null;
      // It keeps gliding only when it was still moving as the player let go.
      if (!this.dragged || scene.time.now - this.lastMove.t > 80) this.glide = 0;
    });
    scene.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => this.scrollTo(cam().scrollY + dy));
    scene.events.on('update', this.update, this);
    scene.events.once('shutdown', () => scene.events.off('update', this.update, this));
  }

  scrollTo(y: number): void {
    this.scene.cameras.main.setScroll(0, Phaser.Math.Clamp(y, this.min, this.max));
  }

  private update(_time: number, delta: number): void {
    if (this.drag || Math.abs(this.glide) < 0.02) return;
    const cam = this.scene.cameras.main;
    const to = Phaser.Math.Clamp(cam.scrollY + this.glide * Math.min(50, delta), this.min, this.max);
    if (to === cam.scrollY) this.glide = 0;
    cam.setScroll(0, to);
    this.glide *= Math.pow(0.9955, delta);
  }
}
