import Phaser from 'phaser';
import { Circle, Polygon, Vec2, WheelJoint, type Body, type World } from 'planck';
import { PPM } from '../../config';
import { ORIGINS } from '../art/textures';
import { makeCarTextures } from './carArt';
import type { CarBodyDef, CarClass } from './carData';
import { GEAR_RATIOS, Gearbox } from './gearbox';

export type CarPart = 'body' | 'cabin' | 'rear' | 'front';

interface Pose {
  x: number;
  y: number;
  a: number;
}

/**
 * The car: a chassis and two wheels joined by sprung wheel joints (real
 * suspension), with motors on both wheels (all-wheel drive split).
 */
export class Car {
  readonly chassis: Body;
  readonly wheelRear: Body;
  readonly wheelFront: Body;
  private readonly jointRear: WheelJoint;
  private readonly jointFront: WheelJoint;

  private readonly under: Phaser.GameObjects.Image;
  private readonly body: Phaser.GameObjects.Image;
  private readonly wheels: [Phaser.GameObjects.Image, Phaser.GameObjects.Image];
  private readonly prev: [Pose, Pose, Pose] = [
    { x: 0, y: 0, a: 0 },
    { x: 0, y: 0, a: 0 },
    { x: 0, y: 0, a: 0 },
  ];

  /** Ground contacts per car part, kept up to date by the scene's contact listener. */
  readonly contacts: Record<CarPart, number> = { body: 0, cabin: 0, rear: 0, front: 0 };
  readonly gearbox: Gearbox;
  throttle = 0; // smoothed 0..1, drives the engine sound and fuel use
  gearLabel = 'N';
  forwardSpeed = 0;

  constructor(
    scene: Phaser.Scene,
    private readonly world: World,
    layer: Phaser.GameObjects.Layer,
    readonly cls: CarClass,
    readonly def: CarBodyDef,
    x: number,
    groundY: number,
    texScale: number,
  ) {
    const spawnY = groundY - (def.wheelRear.y + def.wheelRadius) - 0.03;

    this.chassis = world.createBody({ type: 'dynamic', position: new Vec2(x, spawnY), angularDamping: 0.1 });
    for (const part of def.hull) {
      this.chassis.createFixture({
        shape: new Polygon(part.points.map(([px, py]) => new Vec2(px, py))),
        density: 1,
        friction: 0.45,
        restitution: 0.05,
        userData: part.kind,
      });
    }
    // Set mass explicitly so classes can tune weight, balance and how easily they flip.
    const com = new Vec2(0, cls.comY);
    this.chassis.setMassData({ mass: cls.mass, center: com, I: cls.mass * (cls.gyration ** 2 + com.lengthSquared()) });

    const wheel = (p: { x: number; y: number }, tag: CarPart) => {
      const b = world.createBody({ type: 'dynamic', position: new Vec2(x + p.x, spawnY + p.y) });
      b.createFixture({
        shape: new Circle(def.wheelRadius),
        density: cls.wheelDensity,
        friction: cls.grip,
        restitution: 0.06,
        userData: tag,
      });
      return b;
    };
    this.wheelRear = wheel(def.wheelRear, 'rear');
    this.wheelFront = wheel(def.wheelFront, 'front');

    const joint = (w: Body) => {
      const j = world.createJoint(
        new WheelJoint(
          {
            enableMotor: true,
            maxMotorTorque: 0,
            motorSpeed: 0,
            frequencyHz: cls.suspensionHz,
            dampingRatio: cls.suspensionDamping,
          },
          this.chassis,
          w,
          w.getPosition(),
          new Vec2(0, 1),
        ),
      );
      if (!j) throw new Error('Could not create wheel joint');
      return j;
    };
    this.jointRear = joint(this.wheelRear);
    this.jointFront = joint(this.wheelFront);

    this.gearbox = new Gearbox({
      ratios: GEAR_RATIOS,
      idle: cls.idleRpm,
      redline: cls.redline,
      topSpeed: cls.topSpeed,
      wheelRadius: def.wheelRadius,
    });

    const tex = makeCarTextures(scene, def, texScale);
    const s = 1 / texScale;
    const img = (key: string) => {
      const o = ORIGINS[key];
      const im = scene.add.image(0, 0, key).setOrigin(o.x, o.y).setScale(s);
      layer.add(im);
      return im;
    };
    this.under = img(tex.under);
    this.wheels = [img(tex.wheel), img(tex.wheel)];
    this.body = img(tex.body);

    this.savePose();
    this.render(1);
  }

  get position(): Vec2 {
    return this.chassis.getPosition();
  }

  get angle(): number {
    return this.chassis.getAngle();
  }

  /** Speed along the ground direction (m/s). */
  get speed(): number {
    return this.chassis.getLinearVelocity().x;
  }

  get airborne(): boolean {
    const c = this.contacts;
    return c.rear + c.front + c.body + c.cabin === 0;
  }

  get wheelsDown(): number {
    return (this.contacts.rear > 0 ? 1 : 0) + (this.contacts.front > 0 ? 1 : 0);
  }

  get rpm(): number {
    return this.gearbox.rpm;
  }

  /**
   * Applies driver input for one physics step.
   * `held` = waiting at the start lights: the engine revs but the wheels stay braked.
   */
  drive(gas: boolean, brake: boolean, canDrive: boolean, dt: number, held = false): void {
    const { cls, gearbox } = this;
    const r = this.def.wheelRadius;
    const v = this.chassis.getLinearVelocity();
    const a = this.chassis.getAngle();
    const forward = v.x * Math.cos(a) + v.y * Math.sin(a);
    this.forwardSpeed = forward;
    const airborne = this.airborne;
    const stopped = Math.abs(forward) < 0.4;
    const reversing = !held && brake && canDrive && forward <= 1.2;

    let throttleIn = 0;
    if (held) throttleIn = gas ? 1 : 0;
    else if (gas && canDrive) throttleIn = 1;
    else if (reversing) throttleIn = 0.6;
    this.throttle += (throttleIn - this.throttle) * (1 - Math.exp(-dt * 8));

    const driven = cls.rearShare >= 0.5 ? this.wheelRear : this.wheelFront;
    gearbox.update(dt, {
      wheelOmega: driven.getAngularVelocity(),
      throttle: this.throttle,
      airborne,
      uphill: !airborne && a < -0.2,
      stopped,
      reverse: reversing,
      freeRev: held,
    });
    this.gearLabel = held ? 'N' : gearbox.label(stopped, throttleIn);

    let speed = 0;
    let torque = cls.rollResist * 2;
    let split = 0.5;
    if (held) {
      torque = cls.brakeTorque; // wait at the lights
    } else if (gas && canDrive) {
      speed = gearbox.maxWheelSpeed();
      torque = cls.torque * gearbox.torqueFactor();
      split = cls.rearShare;
    } else if (brake) {
      if (forward > 1.2) {
        torque = cls.brakeTorque; // motor speed 0 = brakes
      } else if (canDrive) {
        speed = -cls.reverseSpeed / r;
        torque = cls.torque * 0.6;
      } else {
        torque = cls.brakeTorque * 0.5;
      }
    }
    this.jointRear.setMotorSpeed(speed);
    this.jointFront.setMotorSpeed(speed);
    this.jointRear.setMaxMotorTorque(torque * split);
    this.jointFront.setMaxMotorTorque(torque * (1 - split));

    // Tilt control in the air: gas leans back, brake leans forward.
    if (airborne && canDrive && !held) {
      const dir = gas ? -1 : brake ? 1 : 0;
      if (dir !== 0) this.chassis.applyTorque(dir * cls.airTorque, true);
    }
  }

  /** Remembers the current pose, before the next physics step. */
  savePose(): void {
    const bodies = [this.chassis, this.wheelRear, this.wheelFront];
    for (let i = 0; i < 3; i++) {
      const p = bodies[i].getPosition();
      this.prev[i].x = p.x;
      this.prev[i].y = p.y;
      this.prev[i].a = bodies[i].getAngle();
    }
  }

  /** Draws the car between the previous and current physics pose. */
  render(alpha: number): void {
    const bodies = [this.chassis, this.wheelRear, this.wheelFront];
    const sprites = [this.body, this.wheels[0], this.wheels[1]];
    for (let i = 0; i < 3; i++) {
      const p = bodies[i].getPosition();
      const q = this.prev[i];
      const x = (q.x + (p.x - q.x) * alpha) * PPM;
      const y = (q.y + (p.y - q.y) * alpha) * PPM;
      const a = q.a + (bodies[i].getAngle() - q.a) * alpha;
      sprites[i].setPosition(x, y).setRotation(a);
      if (i === 0) this.under.setPosition(x, y).setRotation(a);
    }
  }

  /** World position (meters) of a point given in chassis coordinates. */
  worldPoint(x: number, y: number): Vec2 {
    return this.chassis.getWorldPoint(new Vec2(x, y));
  }

  /** Chassis-local coordinates of a world point. */
  localPoint(x: number, y: number): Vec2 {
    return this.chassis.getLocalPoint(new Vec2(x, y));
  }

  setVisible(v: boolean): void {
    for (const s of [this.under, this.body, ...this.wheels]) s.setVisible(v);
  }

  destroy(): void {
    this.world.destroyBody(this.wheelRear);
    this.world.destroyBody(this.wheelFront);
    this.world.destroyBody(this.chassis);
    for (const s of [this.under, this.body, ...this.wheels]) s.destroy();
  }
}
