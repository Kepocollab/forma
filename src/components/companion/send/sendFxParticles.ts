/** Canvas particles of the send effects: suction streaks, embers, ash flakes and snap ticks. */

type Kind = "dot" | "streak" | "ash" | "ember" | "tick";
interface Particle {
  kind: Kind; x: number; y: number; vx: number; vy: number; ax: number; ay: number; damp: number;
  life: number; max: number; size: number; alpha: number; color: string;
  tx: number; ty: number; dx: number; dy: number; len: number; rot: number; spin: number; sway: number;
}

const TAU = Math.PI * 2;
const EMBERS = ["#FFD28A", "#F97316", "#E9A84C", "#FF8A3D"];
const SUCTION = 2600;
const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
const pick = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)] as T;

export class FxParticles {
  private readonly list: Particle[] = [];

  get count(): number { return this.list.length; }

  private add(p: Partial<Particle> & Pick<Particle, "kind" | "x" | "y">): void {
    this.list.push({
      vx: 0, vy: 0, ax: 0, ay: 0, damp: 1, life: 0, max: 400, size: 2, alpha: 1, color: "#181613",
      tx: 0, ty: 0, dx: 0, dy: 0, len: 0, rot: 0, spin: 0, sway: 0, ...p,
    });
  }

  /** A short ink stroke born near the text that races, accelerating, into the mouth. */
  streak(x: number, y: number, tx: number, ty: number, color: string): void {
    this.add({ kind: "streak", x, y, tx, ty, max: 900, vx: (tx - x) * 0.25, vy: (ty - y) * 0.25, color });
  }

  ash(x: number, y: number, color: string): void {
    this.add({ kind: "ash", x, y, size: rnd(1.1, 2.4), max: rnd(900, 1500), vx: rnd(-14, 14), vy: rnd(-42, -14), ay: -6,
      damp: 0.985, color, alpha: 0.5, rot: rnd(0, TAU), spin: rnd(-6, 6), sway: rnd(0, TAU) });
  }

  ember(x: number, y: number, scale = 1): void {
    this.add({ kind: "ember", x, y, size: rnd(1, 2.2) * scale, max: rnd(360, 620), vx: rnd(-16, 16), vy: rnd(-60, -24), damp: 0.97, color: pick(EMBERS) });
  }

  tick(x: number, y: number, angle: number, len: number, color: string): void {
    const dx = Math.cos(angle), dy = Math.sin(angle);
    this.add({ kind: "tick", x, y, dx, dy, len, max: 260, vx: dx * 60, vy: dy * 60, damp: 0.86, color });
  }

  /** Streaks follow the mouth as Trait squashes and moves. */
  retarget(tx: number, ty: number): void {
    for (const p of this.list) if (p.kind === "streak") { p.tx = tx; p.ty = ty; }
  }

  step(dt: number): void {
    const k = dt / 1000, f = dt / 16.7;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i] as Particle;
      p.life += dt;
      if (p.kind === "streak") {
        const dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy) || 1;
        p.vx = (p.vx + (dx / d) * SUCTION * k) * Math.pow(0.94, f);
        p.vy = (p.vy + (dy / d) * SUCTION * k) * Math.pow(0.94, f);
        if (d < 10) p.life = p.max;
      }
      if (p.kind === "ash") { p.rot += p.spin * k; p.ax = Math.sin(p.life / 180 + p.sway) * 30; }
      if (p.life >= p.max) { this.list.splice(i, 1); continue; }
      const damp = Math.pow(p.damp, f);
      p.vx = (p.vx + p.ax * k) * damp;
      p.vy = (p.vy + p.ay * k) * damp;
      p.x += p.vx * k;
      p.y += p.vy * k;
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.lineCap = "round";
    for (const p of this.list) {
      const a = 1 - p.life / p.max;
      if (p.kind === "streak") {
        const sp = Math.hypot(p.vx, p.vy) || 1, len = Math.min(30, 4 + sp * 0.03);
        const near = Math.min(1, Math.hypot(p.tx - p.x, p.ty - p.y) / 50);
        ctx.globalAlpha = Math.min(1, p.life / 90) * near * 0.75;
        ctx.strokeStyle = p.color; ctx.lineWidth = 1.7;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - (p.vx / sp) * len, p.y - (p.vy / sp) * len); ctx.stroke();
      } else if (p.kind === "tick") {
        const L = p.len * (0.4 + 0.6 * a);
        ctx.globalAlpha = a; ctx.strokeStyle = p.color; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + p.dx * L, p.y + p.dy * L); ctx.stroke();
      } else if (p.kind === "ash") {
        ctx.globalAlpha = a * p.alpha; ctx.fillStyle = p.color;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillRect(-p.size, -p.size * 0.45, p.size * 2, p.size * 0.9); ctx.restore();
      } else {
        const r = Math.max(0.3, p.size * (0.4 + 0.6 * a));
        if (p.kind === "ember") { ctx.globalAlpha = a * 0.25; ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.6, 0, TAU); ctx.fill(); }
        ctx.globalAlpha = a * p.alpha; ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
}
