/** Thrown into every pending wait or tween when a run is cancelled. */
export class PhenixAbort extends Error {
  constructor() { super("phenix aborted"); }
}

type Ease = (t: number) => number;
interface Tween { t0: number; dur: number; fn: (eased: number, raw: number) => void; ease: Ease; res: () => void; rej: (e: Error) => void; }
interface Wait { t: number; res: () => void; rej: (e: Error) => void; }

export const ease = {
  inOut: (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  out: (t: number): number => 1 - Math.pow(1 - t, 4),
  in: (t: number): number => t * t * t,
  linear: (t: number): number => t,
  back: (t: number): number => { const c1 = 1.9, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
  burn: (t: number): number => 0.55 * t * t + 0.45 * t,
} as const;

/** One clock for the whole sequence: tweens and waits advance on `step`, so a single rAF drives everything. */
export class PhenixClock {
  t = 0;
  private tweens: Tween[] = [];
  private waits: Wait[] = [];
  private aborted = false;

  wait(sec: number): Promise<void> {
    if (this.aborted) return Promise.reject(new PhenixAbort());
    const p = new Promise<void>((res, rej) => { this.waits.push({ t: this.t + sec, res, rej }); });
    p.catch(() => undefined);
    return p;
  }

  tween(dur: number, fn: (eased: number, raw: number) => void, easing: Ease = ease.inOut): Promise<void> {
    if (this.aborted) return Promise.reject(new PhenixAbort());
    const p = new Promise<void>((res, rej) => { this.tweens.push({ t0: this.t, dur: Math.max(dur, 1e-4), fn, ease: easing, res, rej }); });
    p.catch(() => undefined);
    return p;
  }

  async until(cond: () => boolean, maxSec: number): Promise<void> {
    const end = this.t + maxSec;
    while (!cond() && this.t < end) await this.wait(0.05);
  }

  step(dt: number): void {
    this.t += dt;
    for (const tw of [...this.tweens]) {
      const raw = Math.min(1, (this.t - tw.t0) / tw.dur);
      tw.fn(tw.ease(raw), raw);
      if (raw >= 1) { this.tweens.splice(this.tweens.indexOf(tw), 1); tw.res(); }
    }
    for (const w of [...this.waits]) {
      if (this.t >= w.t) { this.waits.splice(this.waits.indexOf(w), 1); w.res(); }
    }
  }

  abort(): void {
    this.aborted = true;
    for (const w of this.waits.splice(0)) w.rej(new PhenixAbort());
    for (const tw of this.tweens.splice(0)) tw.rej(new PhenixAbort());
  }
}
