import Phaser from 'phaser';
import { Box, Vec2, World, type Contact, type ContactImpulse, type Fixture } from 'planck';
import { bus, type EndReason, type RunResult, type Toast } from '../../bus';
import { PHYSICS_STEP, PPM, VIEW_MIN_H, VIEW_MIN_W } from '../../config';
import { levelsFor, loadSave, writeSave, type SaveData } from '../../storage';
import { telemetry } from '../../telemetry';
import { sound } from '../audio/sound';
import { Backdrop } from '../art/backdrop';
import { makePropTextures } from '../art/props';
import { makeWorldTextures } from '../art/textures';
import type { Theme } from '../art/theme';
import { Car, type CarPart } from '../car/Car';
import { getCar, type CarBodyDef, type CarClass } from '../car/carData';
import { applyUpgrades } from '../car/upgrades';
import { getLevel, starsFor, type LevelDef } from '../levels';
import { ChunkManager, type LiveCoin, type LivePickup } from '../world/chunks';
import { Track } from '../world/track';

type Mode = 'ready' | 'countdown' | 'playing' | 'paused' | 'over';

const START_X = 2;
const HUD_INTERVAL = 1 / 12;
/** Start lights: each lamp turns red at these times (s), then all go green. */
const LIGHT_TIMES = [0.45, 1.1, 1.75];
const GREEN_TIME = 2.4;
const GATE_X = 6;

function freshRun(cls: CarClass) {
  return {
    coins: 0,
    bonus: 0,
    fuel: cls.fuelCapacity,
    health: cls.health,
    lowHealthWarned: false,
    maxX: START_X,
    airTime: 0,
    airSpin: 0,
    lastAngle: 0,
    flips: 0,
    bestAir: 0,
    flipTimer: 0,
    stallTimer: 0,
    noProgress: 0,
    lowFuelWarned: false,
    beepTimer: 0,
    recordToasted: false,
    overTimer: -1,
    result: null as RunResult | null,
  };
}

export class RaceScene extends Phaser.Scene {
  private mode: Mode = 'ready';
  private resumeMode: Mode = 'playing';
  private level: LevelDef = getLevel('');
  private theme: Theme = this.level.theme;
  private lamps: Phaser.GameObjects.Image[] = [];
  private countdown = 0;
  private lightsShown = -1;
  private world!: World;
  private track!: Track;
  private chunks!: ChunkManager;
  private car!: Car;
  private backdrop!: Backdrop;
  private bgCam!: Phaser.Cameras.Scene2D.Camera;
  private cam!: Phaser.Cameras.Scene2D.Camera;
  private fxBack!: Phaser.GameObjects.Layer;
  private fxFront!: Phaser.GameObjects.Layer;
  private dust!: Phaser.GameObjects.Particles.ParticleEmitter;
  private smoke!: Phaser.GameObjects.Particles.ParticleEmitter;
  private sparks!: Phaser.GameObjects.Particles.ParticleEmitter;
  private twinkles!: Phaser.GameObjects.Particles.ParticleEmitter;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;

  private save: SaveData = loadSave();
  private body: CarBodyDef = getCar(this.save.selected).body;
  private cls: CarClass = getCar(this.save.selected).cls;
  private run = freshRun(this.cls);
  private touch = { gas: false, brake: false };
  private impact = { body: 0, cabin: 0, wheel: 0, x: 0, y: 0 };
  private hitCooldown = 0;
  private landCooldown = 0;
  private fxAcc = { rear: 0, front: 0, smoke: 0 };
  private texScale = 1;
  private baseZoom = 1;
  private zoom = 1;
  private camX = 0;
  private camY = 0;
  private startCamY = 0;
  private acc = 0;
  private hudTimer = 0;
  private timeScale = 1;
  private toastId = 0;
  private offs: (() => void)[] = [];

  constructor() {
    super('race');
  }

  create(data: { autostart?: boolean }): void {
    // Phaser reuses this object on restart, so reset all state here.
    this.mode = 'ready';
    this.save = loadSave();
    this.level = getLevel(this.save.level);
    this.theme = this.level.theme;
    this.countdown = 0;
    this.lightsShown = -1;
    const model = getCar(this.save.selected);
    this.body = model.body;
    this.cls = applyUpgrades(model.cls, levelsFor(this.save, model.cls.id));
    this.run = freshRun(this.cls);
    this.touch = { gas: false, brake: false };
    this.impact = { body: 0, cabin: 0, wheel: 0, x: 0, y: 0 };
    this.hitCooldown = 0;
    this.landCooldown = 0;
    this.fxAcc = { rear: 0, front: 0, smoke: 0 };
    this.acc = 0;
    this.hudTimer = 0;
    this.timeScale = 1;
    this.offs = [];

    const W = this.scale.width;
    const H = this.scale.height;
    this.baseZoom = this.fitZoom(W, H);
    this.texScale = Phaser.Math.Clamp(Math.ceil(this.baseZoom * 4) / 4, 1, 2.5);
    if (this.registry.get('texScale') !== this.texScale) {
      makeWorldTextures(this, this.texScale);
      makePropTextures(this, this.texScale);
      this.registry.set('texScale', this.texScale);
    }

    // Two cameras: an unzoomed one for the sky and mountains, and the world camera on top.
    for (const c of [...this.cameras.cameras]) if (c !== this.cameras.main) this.cameras.remove(c);
    this.bgCam = this.cameras.main;
    this.bgCam.setBackgroundColor(this.theme.sky[this.theme.sky.length - 1]);
    this.cam = this.cameras.add(0, 0, W, H, false, 'world');

    const bg = this.add.layer();
    const props = this.add.layer();
    const ground = this.add.layer();
    const items = this.add.layer();
    this.fxBack = this.add.layer();
    const carLayer = this.add.layer();
    this.fxFront = this.add.layer();
    this.bgCam.ignore([props, ground, items, this.fxBack, carLayer, this.fxFront]);
    this.cam.ignore(bg);

    this.backdrop = new Backdrop(this, bg, this.theme);
    this.backdrop.build(W, H);

    this.world = new World({ gravity: new Vec2(0, this.theme.gravity) });
    this.world.on('begin-contact', (c) => this.onContact(c, 1));
    this.world.on('end-contact', (c) => this.onContact(c, -1));
    this.world.on('post-solve', (c, imp) => this.onImpact(c, imp));

    this.track = new Track(this.level.track);
    const best = this.levelBest;
    this.chunks = new ChunkManager(
      this,
      this.world,
      this.track,
      this.theme,
      { props, ground, items },
      this.texScale,
      new Set(),
      new Set(),
      best > 0 ? START_X + best : 0,
    );

    // The three start lights hang under the gate's banner (drawn above the gate art).
    const lampY = -2.34; // meters: gate base (0.05) minus the lamp height in the gate drawing (2.39)
    this.lamps = [-0.36, 0, 0.36].map((dx) => {
      const lamp = this.add.image((GATE_X + dx) * PPM, lampY * PPM, 'light-off').setScale((0.14 * PPM) / 15);
      items.add(lamp);
      return lamp;
    });

    // A fence behind the start so you can't reverse off the map.
    this.world
      .createBody({ type: 'static', position: new Vec2(-12.9, -3) })
      .createFixture({ shape: new Box(0.3, 3.2), userData: 'ground' });

    this.car = new Car(this, this.world, carLayer, this.cls, this.body, START_X, this.track.groundY(START_X), this.texScale);
    this.run.lastAngle = this.car.angle;
    this.car.gearbox.onShift = (dir) => {
      if (this.mode === 'playing') sound.play(dir > 0 ? 'shiftUp' : 'shiftDown');
    };
    telemetry.redline = this.cls.redline;

    this.makeEmitters();

    this.keys = this.input.keyboard!.addKeys('RIGHT,LEFT,UP,DOWN,W,A,S,D') as Record<string, Phaser.Input.Keyboard.Key>;

    this.offs.push(
      bus.on('ui:start', () => {
        if (this.mode === 'ready') this.startCountdown();
      }),
      bus.on('ui:pause', () => {
        if (this.mode !== 'playing' && this.mode !== 'countdown') return;
        this.resumeMode = this.mode;
        this.mode = 'paused';
        sound.setEngine(false, this.car.rpm, 0);
      }),
      bus.on('ui:resume', () => {
        if (this.mode === 'paused') this.mode = this.resumeMode;
      }),
      bus.on('ui:restart', () => this.scene.restart({ autostart: true })),
      bus.on('ui:title', () => this.scene.restart({ autostart: false })),
      bus.on('ui:input', (inp) => Object.assign(this.touch, inp)),
    );
    this.scale.on('resize', this.onResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.offs.forEach((off) => off());
      this.scale.off('resize', this.onResize, this);
      sound.setEngine(false, 900, 0);
    });

    this.updateCamera(0, true);
    this.startCamY = this.camY;
    this.chunks.update(this.cam.worldView.left / PPM, this.cam.worldView.right / PPM);
    this.emitHud();
    bus.emit('game:lights', { lit: 0, green: false, show: false });
    if (data?.autostart) this.startCountdown();

    if (import.meta.env.DEV) {
      (window as unknown as Record<string, unknown>).__race = {
        setInput: (gas: boolean, brake: boolean) => Object.assign(this.touch, { gas, brake }),
        setRun: (patch: Partial<ReturnType<typeof freshRun>>) => Object.assign(this.run, patch),
        loop: () => ({ time: this.game.loop.time, raw: this.game.loop.rawDelta, frame: this.game.loop.frame }),
        /** Returns a texture as a data URL, to eyeball generated art. */
        texture: (key: string) => (this.textures.get(key).getSourceImage() as HTMLCanvasElement).toDataURL(),
        state: () => ({
          mode: this.mode,
          x: +this.car.position.x.toFixed(2),
          y: +this.car.position.y.toFixed(2),
          angle: +this.car.angle.toFixed(2),
          speed: +this.car.speed.toFixed(2),
          fuel: +this.run.fuel.toFixed(1),
          health: +this.run.health.toFixed(1),
          coins: this.run.coins,
          bonus: this.run.bonus,
          contacts: { ...this.car.contacts },
          overTimer: +this.run.overTimer.toFixed(2),
          hasResult: this.run.result !== null,
          fps: Math.round(this.game.loop.actualFps),
        }),
      };
    }
  }

  update(time: number): void {
    // Use the raw frame time: Phaser's smoothed delta is capped at 1/60 s
    // whenever the window loses focus, which would slow the physics down.
    const real = Math.min(this.game.loop.rawDelta / 1000, 0.1);
    this.timeScale += (1 - this.timeScale) * (1 - Math.exp(-real * 1.1));
    const dt = this.mode === 'over' ? real * this.timeScale : real;

    if (this.mode !== 'paused') {
      this.acc += dt;
      let steps = 0;
      while (this.acc >= PHYSICS_STEP && steps < 4) {
        this.step();
        this.acc -= PHYSICS_STEP;
        steps++;
      }
      if (steps === 4) this.acc = 0;
    }
    this.car.render(this.mode === 'paused' ? 1 : this.acc / PHYSICS_STEP);
    // The lights follow the wall clock (not the capped physics time), so a slow
    // frame on a weak device doesn't stretch the countdown.
    const clock = Math.min(this.game.loop.rawDelta / 1000, 2);
    if (this.mode === 'countdown') this.updateCountdown(clock);
    else if (this.lightsShown === 4 && this.mode === 'playing') this.fadeLights(clock);

    this.updateCamera(real);
    const view = this.cam.worldView;
    this.chunks.update(view.left / PPM, view.right / PPM);
    if (this.mode === 'playing') this.checkPickups();
    this.chunks.animate(time);
    if (this.mode !== 'paused') this.emitFx(dt);
    this.backdrop.update(this.camX, this.camY - this.startCamY, this.baseZoom, this.mode === 'paused' ? 0 : real);

    // Engine voice and dashboard.
    const car = this.car;
    const gearNum = car.gearLabel === 'R' || car.gearLabel === 'N' ? 0 : Number(car.gearLabel);
    const engineOn = this.mode === 'playing' || this.mode === 'countdown';
    sound.setEngine(engineOn, car.rpm, car.throttle, this.cls.enginePitch, gearNum, car.gearbox.shifting);
    telemetry.rpm = engineOn || this.mode === 'paused' ? car.rpm : 0;
    telemetry.speedKmh = Math.abs(car.forwardSpeed) * 3.6;
    telemetry.gear = car.gearLabel;
    telemetry.shifting = car.gearbox.shifting;
    if (this.mode === 'playing') this.fuelWarnings(real);

    this.hudTimer -= real;
    if (this.hudTimer <= 0 && this.mode === 'playing') {
      this.hudTimer = HUD_INTERVAL;
      this.emitHud();
    }

    if (this.mode === 'over' && this.run.overTimer > 0) {
      this.run.overTimer -= real;
      if (this.run.overTimer <= 0 && this.run.result) bus.emit('game:over', this.run.result);
    }
  }

  // ---------------------------------------------------------------- physics

  private step(): void {
    const playing = this.mode === 'playing';
    const waiting = this.mode === 'countdown';
    const k = this.keys;
    const gasDown = this.touch.gas || k.RIGHT.isDown || k.D.isDown || k.UP.isDown || k.W.isDown;
    const brakeDown = this.touch.brake || k.LEFT.isDown || k.A.isDown || k.DOWN.isDown || k.S.isDown;

    this.car.savePose();
    // At the lights you can rev the engine, but the car stays put until green.
    this.car.drive((playing || waiting) && gasDown, playing && brakeDown, playing && this.run.fuel > 0, PHYSICS_STEP, waiting);
    this.world.step(PHYSICS_STEP, 8, 3);
    this.afterStep(PHYSICS_STEP);
  }

  // ---------------------------------------------------------------- start lights

  private startCountdown(): void {
    this.mode = 'countdown';
    this.countdown = 0;
    this.lightsShown = 0;
    this.setLamps(0, false);
    bus.emit('game:lights', { lit: 0, green: false, show: true });
    bus.emit('game:runstart', { levelId: this.level.id, carId: this.cls.id });
  }

  private updateCountdown(dt: number): void {
    this.countdown += dt;
    const lit = LIGHT_TIMES.filter((t) => this.countdown >= t).length;
    if (this.countdown >= GREEN_TIME) {
      this.mode = 'playing';
      this.lightsShown = 4;
      this.countdown = 0;
      this.setLamps(3, true);
      sound.play('go');
      bus.emit('game:lights', { lit: 3, green: true, show: true });
      return;
    }
    if (lit !== this.lightsShown) {
      this.lightsShown = lit;
      this.setLamps(lit, false);
      if (lit > 0) sound.play('light');
      bus.emit('game:lights', { lit, green: false, show: true });
    }
  }

  /** Keeps the green lights on for a moment after the start, then hides them. */
  private fadeLights(dt: number): void {
    this.countdown += dt;
    if (this.countdown > 1.4) {
      this.lightsShown = 5;
      this.setLamps(0, false);
      bus.emit('game:lights', { lit: 0, green: false, show: false });
    }
  }

  private setLamps(lit: number, green: boolean): void {
    this.lamps.forEach((lamp, i) => lamp.setTexture(green ? 'light-green' : i < lit ? 'light-red' : 'light-off'));
  }

  private partOf(f: Fixture): CarPart | null {
    const u = f.getUserData();
    return u === 'body' || u === 'cabin' || u === 'rear' || u === 'front' ? u : null;
  }

  private carGround(c: Contact): CarPart | null {
    const a = c.getFixtureA();
    const b = c.getFixtureB();
    if (a.getUserData() === 'ground') return this.partOf(b);
    if (b.getUserData() === 'ground') return this.partOf(a);
    return null;
  }

  private onContact(c: Contact, delta: 1 | -1): void {
    const part = this.carGround(c);
    if (!part || !this.car) return;
    this.car.contacts[part] = Math.max(0, this.car.contacts[part] + delta);
  }

  private onImpact(c: Contact, imp: ContactImpulse): void {
    const part = this.carGround(c);
    if (!part || !this.car) return;
    const n = c.getManifold().pointCount;
    let sum = 0;
    for (let i = 0; i < n; i++) sum += imp.normalImpulses[i] ?? 0;
    const dv = sum / this.car.cls.mass;
    if (part === 'rear' || part === 'front') {
      this.impact.wheel = Math.max(this.impact.wheel, dv);
      return;
    }
    if (dv > this.impact[part]) {
      this.impact[part] = dv;
      const wm = c.getWorldManifold(null);
      const p = wm?.points[0];
      if (p) {
        this.impact.x = p.x;
        this.impact.y = p.y;
      }
    }
  }

  private afterStep(dt: number): void {
    const run = this.run;
    const car = this.car;
    const cls = car.cls;
    const playing = this.mode === 'playing';

    // Damage from hits on the body (worse on the roof/cabin).
    this.hitCooldown -= dt;
    this.landCooldown -= dt;
    const imp = this.impact;
    if (playing) {
      let damage = 0;
      if (imp.cabin > 2.2) damage += 6 + (imp.cabin - 2.2) * 13;
      if (imp.body > 4.5) damage += (imp.body - 4.5) * 6 * cls.bodyHitScale;
      if (damage > 0 && this.hitCooldown <= 0) {
        this.hitCooldown = 0.25;
        run.health = Math.max(0, run.health - damage);
        const power = Phaser.Math.Clamp(damage / 25, 0.3, 1);
        this.sparks.emitParticleAt(imp.x * PPM, imp.y * PPM, Math.round(6 + power * 14));
        sound.play('crash', power);
        this.cam.shake(160, 0.004 + power * 0.008);
        if (run.health <= 0) this.endRun('wreck');
        else if (run.health < cls.health * 0.3 && !run.lowHealthWarned) {
          run.lowHealthWarned = true;
          this.toast('Heavy damage! Find a toolbox', 'warn');
        }
      }
    }
    if (imp.wheel > 7 && this.landCooldown <= 0) {
      this.landCooldown = 0.3;
      const power = Phaser.Math.Clamp((imp.wheel - 7) / 10, 0.25, 1);
      sound.play('thud', power);
      this.cam.shake(120, 0.002 + power * 0.005);
      for (const w of [car.wheelRear, car.wheelFront]) {
        const p = w.getPosition();
        this.dust.emitParticleAt(p.x * PPM, (p.y + car.def.wheelRadius) * PPM, Math.round(4 + power * 8));
      }
    }
    imp.body = imp.cabin = imp.wheel = 0;

    if (playing) run.fuel = Math.max(0, run.fuel - (cls.fuelIdle + car.throttle * cls.fuelUse) * dt);

    // Air time and flips.
    const angle = car.angle;
    if (car.airborne) {
      run.airTime += dt;
      run.airSpin += angle - run.lastAngle;
    } else {
      if (run.airTime > 0 && playing) this.landed();
      run.airTime = 0;
      run.airSpin = 0;
    }
    run.lastAngle = angle;

    if (playing) {
      const upsideDown = Math.cos(angle) < -0.15;
      const resting = car.contacts.cabin + car.contacts.body > 0 && Math.abs(car.speed) < 2.5;
      run.flipTimer = upsideDown && resting ? run.flipTimer + dt : Math.max(0, run.flipTimer - dt * 2);
      if (run.flipTimer > 1.6) this.endRun('flip');

      const stopped = run.fuel <= 0 && Math.abs(car.speed) < 0.35 && !car.airborne;
      run.stallTimer = stopped ? run.stallTimer + dt : 0;
      // Out of fuel and not getting any further (e.g. rolling back down a hill) also ends the run.
      run.noProgress = run.fuel <= 0 && car.position.x < run.maxX - 0.5 ? run.noProgress + dt : 0;
      if (run.stallTimer > 1.4 || run.noProgress > 3) this.endRun('fuel');

      run.maxX = Math.max(run.maxX, car.position.x);
      if (!run.recordToasted && this.levelBest > 20 && run.maxX - START_X > this.levelBest) {
        run.recordToasted = true;
        this.toast('New record!', 'bonus');
        sound.play('bonus');
      }
    }
  }

  private landed(): void {
    const run = this.run;
    if (Math.cos(this.car.angle) < 0.5) return; // landed on the roof: no bonus
    const flips = Math.floor(Math.abs(run.airSpin) / (Math.PI * 2) + 0.15);
    if (flips > 0) {
      const bonus = 50 * flips;
      run.bonus += bonus;
      run.flips += flips;
      const name = run.airSpin < 0 ? 'Backflip' : 'Frontflip';
      this.toast(`${name}${flips > 1 ? ` x${flips}` : ''} +${bonus}`, 'bonus');
      sound.play('bonus');
    }
    if (run.airTime > 1.0) {
      const bonus = Math.round(run.airTime * 10);
      run.bonus += bonus;
      run.bestAir = Math.max(run.bestAir, run.airTime);
      this.toast(`Air time ${run.airTime.toFixed(1)}s +${bonus}`, 'bonus');
      if (flips === 0) sound.play('bonus');
    }
  }

  private endRun(reason: EndReason): void {
    if (this.mode !== 'playing') return;
    this.mode = 'over';
    const run = this.run;
    const distance = Math.max(0, Math.floor(run.maxX - START_X));
    // Read the save again: a sync may have brought in progress from another device during the run.
    const saved = loadSave();
    const prevBest = saved.levelBest[this.level.id] ?? 0;
    const newBest = distance > prevBest;
    const earned = run.coins + run.bonus;
    this.save = writeSave({
      bank: saved.bank + earned,
      levelBest: { ...saved.levelBest, [this.level.id]: Math.max(prevBest, distance) },
    });
    run.result = {
      reason,
      levelId: this.level.id,
      carId: this.cls.id,
      level: this.level.name,
      stars: starsFor(this.level, distance),
      goals: this.level.goals,
      distance,
      best: this.levelBest,
      newBest,
      coins: run.coins,
      bonus: run.bonus,
      bank: this.save.bank,
      flips: run.flips,
      bestAir: +run.bestAir.toFixed(1),
    };
    run.overTimer = reason === 'wreck' ? 1.3 : 0.9;
    if (reason === 'wreck') {
      this.timeScale = 0.3;
      const p = this.car.position;
      this.sparks.emitParticleAt(p.x * PPM, p.y * PPM, 30);
      this.smoke.emitParticleAt(p.x * PPM, p.y * PPM, 14);
    }
    sound.play('over');
    this.emitHud();
  }

  // ---------------------------------------------------------------- pickups

  private checkPickups(): void {
    const car = this.car;
    const p = car.position;
    const rw = car.wheelRear.getPosition();
    const fw = car.wheelFront.getPosition();
    const near = (x: number, y: number, w: Vec2, r: number) => (x - w.x) ** 2 + (y - w.y) ** 2 < r * r;
    const art = car.def.art;
    const reach = car.def.wheelRadius + 0.35;
    this.chunks.forPickupsNear(
      p.x - 6,
      p.x + 6,
      (coin) => {
        const { x, y } = coin.spot;
        const l = car.localPoint(x, y);
        const inBody = l.x > art.left - 0.05 && l.x < art.right + 0.05 && l.y > art.top - 0.15 && l.y < car.def.wheelRear.y;
        if (inBody || near(x, y, rw, reach) || near(x, y, fw, reach)) this.takeCoin(coin);
      },
      (pickup) => {
        const l = car.localPoint(pickup.spot.x, pickup.spot.y);
        if (l.x > art.left - 0.3 && l.x < art.right + 0.3 && l.y > art.top - 0.45 && l.y < art.bottom + 0.1) {
          this.takePickup(pickup);
        }
      },
    );
  }

  private takeCoin(coin: LiveCoin): void {
    this.chunks.removeCoin(coin);
    this.run.coins += coin.spot.value;
    sound.play('coin');
    const x = coin.spot.x * PPM;
    const y = coin.spot.y * PPM;
    this.twinkles.emitParticleAt(x, y, coin.spot.value > 5 ? 12 : 5);
    this.tweens.add({
      targets: coin.img,
      y: y - 0.9 * PPM,
      scaleY: coin.img.scaleY * 1.3,
      alpha: 0,
      duration: 260,
      ease: 'Cubic.easeOut',
      onComplete: () => coin.img.setVisible(false),
    });
    if (coin.spot.value > 5) this.popup(x, y - 0.5 * PPM, `+${coin.spot.value}`, '#ffe066');
  }

  private takePickup(pickup: LivePickup): void {
    this.chunks.removePickup(pickup);
    const run = this.run;
    if (pickup.spot.kind === 'fuel') {
      run.fuel = this.cls.fuelCapacity;
      run.lowFuelWarned = false;
      sound.play('fuel');
    } else {
      run.health = this.cls.health;
      run.lowHealthWarned = false;
      sound.play('repair');
      this.toast('Car repaired!', 'repair');
    }
    const x = pickup.spot.x * PPM;
    const y = pickup.spot.y * PPM;
    this.twinkles.emitParticleAt(x, y, 14);
    for (const target of [pickup.img, pickup.halo]) {
      this.tweens.add({
        targets: target,
        y: y - 1.2 * PPM,
        alpha: 0,
        duration: 380,
        ease: 'Cubic.easeOut',
        onComplete: () => target.setVisible(false),
      });
    }
    if (pickup.spot.kind === 'fuel') this.popup(x, y - 0.6 * PPM, 'FUEL', '#9dff8a');
    else this.popup(x, y - 0.6 * PPM, 'REPAIR', '#9fd8ff');
    this.emitHud();
  }

  private fuelWarnings(dt: number): void {
    const run = this.run;
    const frac = run.fuel / this.car.cls.fuelCapacity;
    if (frac < 0.22 && !run.lowFuelWarned) {
      run.lowFuelWarned = true;
      this.toast('Low fuel!', 'warn');
    }
    if (frac < 0.12 && frac > 0) {
      run.beepTimer -= dt;
      if (run.beepTimer <= 0) {
        run.beepTimer = 0.9;
        sound.play('beep');
      }
    }
  }

  // ---------------------------------------------------------------- effects

  private makeEmitters(): void {
    this.dust = this.add.particles(0, 0, this.theme.dust, {
      emitting: false,
      lifespan: { min: 380, max: 820 },
      speedX: { min: -150, max: -30 },
      speedY: { min: -150, max: -40 },
      scale: { start: 0.3, end: 0.95 },
      alpha: { start: 0.55, end: 0 },
      gravityY: 160,
    });
    this.smoke = this.add.particles(0, 0, 'smoke', {
      emitting: false,
      lifespan: { min: 600, max: 1000 },
      speedX: { min: -50, max: -15 },
      speedY: { min: -70, max: -30 },
      scale: { start: 0.14, end: 0.55 },
      alpha: { start: 0.32, end: 0 },
    });
    this.sparks = this.add.particles(0, 0, 'spark', {
      emitting: false,
      lifespan: { min: 250, max: 550 },
      speed: { min: 120, max: 420 },
      angle: { min: 200, max: 340 },
      scale: { start: 0.7, end: 0 },
      gravityY: 700,
    });
    this.twinkles = this.add.particles(0, 0, 'twinkle', {
      emitting: false,
      lifespan: { min: 300, max: 650 },
      speed: { min: 60, max: 240 },
      angle: { min: 0, max: 360 },
      rotate: { min: 0, max: 360 },
      scale: { start: 0.45, end: 0 },
    });
    this.fxBack.add([this.dust, this.smoke]);
    this.fxFront.add([this.sparks, this.twinkles]);
  }

  private emitFx(dt: number): void {
    const car = this.car;
    const r = car.def.wheelRadius;
    const speed = car.speed;
    for (const [w, tag] of [
      [car.wheelRear, 'rear'],
      [car.wheelFront, 'front'],
    ] as const) {
      if (car.contacts[tag] === 0) {
        this.fxAcc[tag] = 0;
        continue;
      }
      const slip = Math.abs(w.getAngularVelocity() * r - speed);
      const rate = Math.min(70, Math.abs(speed) * 2 + slip * 7 + (car.throttle > 0.5 ? 5 : 0));
      this.fxAcc[tag] += rate * dt;
      if (this.fxAcc[tag] >= 1) {
        const n = Math.floor(this.fxAcc[tag]);
        this.fxAcc[tag] -= n;
        const p = w.getPosition();
        this.dust.emitParticleAt(p.x * PPM, (p.y + r * 0.85) * PPM, n);
      }
    }
    if (this.mode !== 'over' || this.run.result?.reason !== 'fuel') {
      this.fxAcc.smoke += (2.5 + car.throttle * 15) * dt;
      if (this.fxAcc.smoke >= 1) {
        const n = Math.floor(this.fxAcc.smoke);
        this.fxAcc.smoke -= n;
        const t = car.def.tailpipe;
        const p = car.worldPoint(t.x, t.y);
        this.smoke.emitParticleAt(p.x * PPM, p.y * PPM, n);
      }
    }
  }

  private popup(x: number, y: number, text: string, color: string): void {
    const t = this.add
      .text(x, y, text, {
        fontFamily: 'Fredoka, sans-serif',
        fontStyle: '700',
        fontSize: `${Math.round(0.5 * PPM)}px`,
        color,
        stroke: '#3a2a10',
        strokeThickness: 6,
      })
      .setOrigin(0.5)
      .setResolution(this.texScale);
    this.fxFront.add(t);
    this.tweens.add({
      targets: t,
      y: y - 1.4 * PPM,
      alpha: { from: 1, to: 0 },
      scale: { from: 0.7, to: 1.1 },
      duration: 900,
      ease: 'Cubic.easeOut',
      onComplete: () => t.destroy(),
    });
  }

  // ---------------------------------------------------------------- camera & UI

  private updateCamera(dt: number, snap = false): void {
    const car = this.car;
    const p = car.position;
    const speed = Math.abs(car.speed);
    const target = this.baseZoom * Phaser.Math.Linear(1, 0.7, Phaser.Math.Clamp((speed - 5) / 18, 0, 1));
    this.zoom = snap ? target : this.zoom + (target - this.zoom) * (1 - Math.exp(-dt * 1.4));
    this.cam.setZoom(this.zoom);
    const vw = this.cam.width / this.zoom;
    const vh = this.cam.height / this.zoom;
    const ahead = Phaser.Math.Clamp(car.chassis.getLinearVelocity().x * 0.25, -2, 3.5) * PPM;
    const tx = p.x * PPM + vw * 0.16 + ahead;
    const ty = p.y * PPM - vh * 0.06;
    this.camX = snap ? tx : this.camX + (tx - this.camX) * (1 - Math.exp(-dt * 5));
    this.camY = snap ? ty : this.camY + (ty - this.camY) * (1 - Math.exp(-dt * 4));
    this.cam.centerOn(this.camX, this.camY);
  }

  private onResize(size: Phaser.Structs.Size): void {
    const W = size.width;
    const H = size.height;
    this.bgCam.setSize(W, H);
    this.cam.setSize(W, H);
    this.baseZoom = this.fitZoom(W, H);
    this.backdrop.build(W, H);
  }

  private fitZoom(W: number, H: number): number {
    return Math.min(H / (VIEW_MIN_H * PPM), W / (VIEW_MIN_W * PPM));
  }

  /** Best distance on this level. */
  private get levelBest(): number {
    return this.save.levelBest[this.level.id] ?? 0;
  }

  private emitHud(): void {
    const run = this.run;
    const cls = this.car.cls;
    bus.emit('game:hud', {
      distance: Math.max(0, Math.floor(run.maxX - START_X)),
      best: this.levelBest,
      coins: run.coins + run.bonus,
      fuel: run.fuel / cls.fuelCapacity,
      health: run.health / cls.health,
      speedKmh: Math.round(Math.abs(this.car.speed) * 3.6),
    });
  }

  private toast(text: string, kind: Toast['kind']): void {
    bus.emit('game:toast', { id: ++this.toastId, text, kind });
  }
}
