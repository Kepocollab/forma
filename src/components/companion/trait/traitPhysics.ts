/** Damped springs and the hanging pendulum that drive the Trait companion. Pure, DOM-free. */

export const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

export class Spring {
  v: number;
  t: number;
  vel = 0;
  k: number;
  d: number;
  private readonly k0: number;
  private readonly d0: number;

  constructor(value: number, k: number, d: number) {
    this.v = value; this.t = value; this.k = k; this.d = d; this.k0 = k; this.d0 = d;
  }

  /** Acceleration the spring applies right now (used to swing the pendulum). */
  accel(): number { return -this.k * (this.v - this.t) - this.d * this.vel; }

  step(h: number): void { this.vel += this.accel() * h; this.v += this.vel * h; }

  tune(k: number, d: number): void { this.k = k; this.d = d; }

  reset(): void { this.k = this.k0; this.d = this.d0; }

  snap(value: number): void { this.v = value; this.t = value; this.vel = 0; }
}

export type SpringName = "px" | "py" | "ox" | "oy" | "rot" | "sx" | "sy" | "sz" | "gx" | "gy" | "an" | "bob";

/** stiffness, damping, rest value. */
export const SPRING_DEFAULTS: Readonly<Record<SpringName, readonly [number, number, number]>> = {
  px: [220, 26, 0], py: [220, 26, 0], ox: [200, 18, 0], oy: [200, 18, 0], rot: [170, 16, 0],
  sx: [260, 13, 1], sy: [260, 13, 1], sz: [180, 14, 1], gx: [120, 15, 0], gy: [120, 15, 0],
  an: [200, 22, 1], bob: [30, 11, 1],
};

export type SpringSet = Record<SpringName, Spring>;

export function createSprings(): SpringSet {
  const entries = (Object.keys(SPRING_DEFAULTS) as SpringName[]).map((name) => {
    const [k, d, v] = SPRING_DEFAULTS[name];
    return [name, new Spring(v, k, d)] as const;
  });
  return Object.fromEntries(entries) as SpringSet;
}

/**
 * Held by the top of its head: the angle obeys gravity and the pivot's own
 * acceleration, so quick hand moves swing it and stillness lets it settle.
 */
export interface Pendulum { theta: number; omega: number; }

export const PENDULUM_GRAVITY = 2600;
const PENDULUM_DAMPING = 5.2;
const PENDULUM_LIMIT = 1.15;

export function stepPendulum(p: Pendulum, length: number, ax: number, ay: number, h: number): void {
  const L = Math.max(8, length);
  const acc = -((PENDULUM_GRAVITY - ay) * Math.sin(p.theta) + ax * Math.cos(p.theta)) / L - PENDULUM_DAMPING * p.omega;
  p.omega += acc * h;
  p.theta += p.omega * h;
  if (Math.abs(p.theta) > PENDULUM_LIMIT) {
    p.theta = Math.sign(p.theta) * PENDULUM_LIMIT;
    p.omega *= -0.35;
  }
}

/** Soft elastic limit: free near the slot, increasingly resistant toward `radius`. */
export function rubberBand(dx: number, dy: number, radius: number): [number, number] {
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return [0, 0];
  const scaled = radius * Math.tanh(len / radius);
  return [(dx / len) * scaled, (dy / len) * scaled];
}

export function areSpringsSettled(springs: readonly Spring[]): boolean {
  for (const sp of springs) {
    if (Math.abs(sp.v - sp.t) > 0.005 || Math.abs(sp.vel) > 0.03) return false;
  }
  return true;
}

export function snapSpringsToTargets(springs: readonly Spring[]): void {
  for (const sp of springs) sp.snap(sp.t);
}
