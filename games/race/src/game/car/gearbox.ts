// An automatic gearbox. It works out engine rpm from wheel speed and the
// current gear, shifts up and down based on rpm, throttle, hills and whether
// the car is in the air, and briefly cuts power while the clutch is open.

export interface GearboxSpec {
  ratios: number[]; // forward gear ratios, 1st gear first
  idle: number; // rpm
  redline: number; // rpm
  topSpeed: number; // m/s at the redline in top gear
  wheelRadius: number; // m
}

export interface GearboxInput {
  wheelOmega: number; // driven wheel angular speed (rad/s)
  throttle: number; // 0..1
  airborne: boolean;
  uphill: boolean;
  stopped: boolean;
  reverse: boolean;
  freeRev: boolean; // waiting at the start lights: engine revs, wheels don't turn
}

export const GEAR_RATIOS = [3.3, 2.15, 1.55, 1.18, 0.95];
const SHIFT_TIME = 0.22; // seconds with the clutch open
const SHIFT_COOLDOWN = 0.5; // seconds before the next shift

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export class Gearbox {
  gear = 1;
  reverse = false;
  rpm: number;
  shiftTimer = 0;
  private cooldown = 0;
  onShift: ((dir: 1 | -1, gear: number) => void) | null = null;

  constructor(private readonly spec: GearboxSpec) {
    this.rpm = spec.idle;
  }

  get count(): number {
    return this.spec.ratios.length;
  }

  get redline(): number {
    return this.spec.redline;
  }

  get shifting(): boolean {
    return this.shiftTimer > 0;
  }

  /** Wheel angular speed (rad/s) that puts the engine at the redline in a gear. */
  maxWheelSpeed(gear = this.gear): number {
    const { ratios, topSpeed, wheelRadius } = this.spec;
    return (topSpeed / wheelRadius) * (ratios[ratios.length - 1] / ratios[gear - 1]);
  }

  /** Engine rpm for a wheel speed in a gear. */
  rpmFor(wheelOmega: number, gear = this.gear): number {
    return this.spec.redline * (Math.abs(wheelOmega) / this.maxWheelSpeed(gear));
  }

  /** Wheel torque multiplier: gear ratio (relative to 2nd), engine torque curve, and the clutch. */
  torqueFactor(): number {
    const { ratios } = this.spec;
    const clutch = this.shiftTimer > 0 ? 0.25 : 1;
    return (ratios[this.gear - 1] / ratios[1]) * this.curve(this.rpm) * clutch;
  }

  private curve(rpm: number): number {
    const { idle, redline } = this.spec;
    const peak = redline * 0.62;
    if (rpm <= peak) return 0.78 + 0.22 * Math.max(0, (rpm - idle) / (peak - idle));
    return 1 - 0.2 * Math.min(1, (rpm - peak) / (redline - peak));
  }

  update(dt: number, s: GearboxInput): void {
    const { idle, redline } = this.spec;
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.reverse = s.reverse;

    let target: number;
    if (s.freeRev) {
      this.gear = 1;
      target = idle + s.throttle * (redline - idle) * 0.8;
    } else if (s.reverse) {
      this.gear = 1;
      target = Math.min(redline * 0.9, Math.max(idle + 500, this.rpmFor(s.wheelOmega, 1) * 0.8));
    } else {
      if (s.stopped && s.throttle < 0.05) this.gear = 1;
      // Shift points move with the throttle: gentle driving shifts early, flat out shifts late.
      // Climbing holds lower gears longer. No shifting in the air.
      if (!s.airborne && this.cooldown === 0 && this.shiftTimer === 0) {
        const wheelRpm = this.rpmFor(s.wheelOmega);
        const up = Math.min(redline - 150, lerp(3300, redline - 250, s.throttle) + (s.uphill ? 450 : 0));
        const down = lerp(1300, 2600, s.throttle) + (s.uphill ? 600 : 0);
        if (wheelRpm > up && this.gear < this.count) this.shift(1);
        else if (wheelRpm < down && this.gear > 1) this.shift(-1);
      }
      target = Math.max(idle + s.throttle * 400, this.rpmFor(s.wheelOmega));
      if (this.shiftTimer > 0) target *= 0.92; // small dip while the clutch is open
    }
    const rate = s.freeRev ? 6 : 14;
    this.rpm += (Math.min(redline, target) - this.rpm) * (1 - Math.exp(-dt * rate));
  }

  /** What the gear display shows: R, N or the gear number. */
  label(stopped: boolean, throttle: number): string {
    if (this.reverse) return 'R';
    if (stopped && throttle < 0.05) return 'N';
    return String(this.gear);
  }

  private shift(dir: 1 | -1): void {
    this.gear += dir;
    this.shiftTimer = SHIFT_TIME;
    this.cooldown = SHIFT_COOLDOWN;
    this.onShift?.(dir, this.gear);
  }
}
