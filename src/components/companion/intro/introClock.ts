/**
 * The intro's own time. Normally it follows the wall clock; on the snap it
 * nearly stops (everything hangs for a beat), then the wave is released and
 * time eases back to full speed. Every intro tween and wait reads this clock.
 */
export const FREEZE_IN_MS = 90;
/** How long the world hangs before the wave leaves the fingers. */
export const RELEASE_MS = 460;
const RECOVER_MS = 760;
const SLOWEST = 0.05;

const smooth = (u: number) => { const c = Math.min(1, Math.max(0, u)); return c * c * (3 - 2 * c); };

export class IntroClock {
  /** Virtual milliseconds. */
  v = 0;
  private last = -1;
  private warpAt = -1;

  /** Advance once per frame (several loops may call it with the same timestamp). */
  tick(now: number): number {
    if (now === this.last) return this.v;
    if (this.last >= 0) this.v += Math.min(50, Math.max(0, now - this.last)) * this.rate(now);
    this.last = now;
    return this.v;
  }

  warp(now: number): void { this.warpAt = now; }

  /** Ms since the snap, or -1 before it. */
  since(now: number): number { return this.warpAt < 0 ? -1 : now - this.warpAt; }

  rate(now: number): number {
    const t = this.since(now);
    if (t < 0) return 1;
    if (t < FREEZE_IN_MS) return 1 - (1 - SLOWEST) * smooth(t / FREEZE_IN_MS);
    if (t < RELEASE_MS) return SLOWEST;
    return SLOWEST + (1 - SLOWEST) * smooth((t - RELEASE_MS) / RECOVER_MS);
  }

  /** How strongly space is bent (0…1): builds on the snap, lets go as time recovers. */
  bend(now: number): number {
    const t = this.since(now);
    if (t < 0) return 0;
    if (t < RELEASE_MS) return smooth(t / (FREEZE_IN_MS * 1.6));
    return 1 - smooth((t - RELEASE_MS) / (RECOVER_MS * 0.8));
  }
}

/** The shockwave: bursts out of the fingers and slows as it crosses the screen. */
export const WAVE_MS = 1250;

/** Radius of the wave `t` ms after the snap (negative while time still hangs). */
export function waveRadius(t: number, reach: number): number {
  const u = (t - RELEASE_MS) / WAVE_MS;
  if (u < 0) return -1;
  return reach * (1 - (1 - Math.min(1, u)) ** 2);
}

/** Ms after the snap at which the wave reaches `dist`. */
export function waveArrival(dist: number, reach: number): number {
  const k = Math.min(1, Math.max(0, dist / reach));
  return RELEASE_MS + (1 - Math.sqrt(1 - k)) * WAVE_MS;
}
