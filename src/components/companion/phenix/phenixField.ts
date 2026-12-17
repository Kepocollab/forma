/**
 * Shared burn field for the Phénix easter egg. The same fbm noise texture feeds
 * the WebGL shader and the CPU emitters, so embers and ashes leave exactly where
 * the shader shows the paper burning.
 */
export const NOISE_SIZE = 256;
/** The amber nib of the Trait, in 0..1 coordinates of its 240-unit viewBox. */
export const ORIGIN: readonly [number, number] = [120 / 240, 77 / 240];
/** Width of the glowing band, in field units. */
export const W_EDGE = 0.065;

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Deterministic mulberry32 generator. */
export function rng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeNoise(): Float32Array {
  const out = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  const random = rng(7);
  const octaves: ReadonlyArray<readonly [number, number]> = [[5, 1], [10, 0.5], [20, 0.25], [40, 0.125], [80, 0.0625]];
  for (const [f, amp] of octaves) {
    const grid = new Float32Array(f * f).map(() => random());
    const at = (i: number, j: number): number => grid[(j % f) * f + (i % f)] ?? 0;
    for (let y = 0; y < NOISE_SIZE; y++) {
      for (let x = 0; x < NOISE_SIZE; x++) {
        const gx = (x / NOISE_SIZE) * f, gy = (y / NOISE_SIZE) * f;
        const x0 = Math.floor(gx), y0 = Math.floor(gy);
        let fx = gx - x0, fy = gy - y0;
        fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
        const v = lerp(lerp(at(x0, y0), at(x0 + 1, y0), fx), lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), fx), fy);
        out[y * NOISE_SIZE + x] = (out[y * NOISE_SIZE + x] ?? 0) + amp * v;
      }
    }
  }
  let lo = Infinity, hi = -Infinity;
  for (const v of out) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  for (let i = 0; i < out.length; i++) out[i] = ((out[i] ?? 0) - lo) / (hi - lo);
  return out;
}

let cached: Float32Array | null = null;
/** Lazily built so the home screen pays nothing until the egg is found. */
export function noiseTexture(): Float32Array {
  cached ??= makeNoise();
  return cached;
}

/** Bilinear sample with GL REPEAT + LINEAR semantics. */
export function noiseAt(u: number, v: number): number {
  const n = noiseTexture();
  const x = u * NOISE_SIZE - 0.5, y = v * NOISE_SIZE - 0.5;
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const wrap = (i: number): number => ((i % NOISE_SIZE) + NOISE_SIZE) % NOISE_SIZE;
  const at = (i: number, j: number): number => n[wrap(j) * NOISE_SIZE + wrap(i)] ?? 0;
  return lerp(lerp(at(x0, y0), at(x0 + 1, y0), fx), lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), fx), fy);
}

/** Burn order: distance from the nib, broken up by two octaves of noise. Mirrors `field()` in the shader. */
export function burnField(u: number, v: number): number {
  return Math.hypot(u - ORIGIN[0], v - ORIGIN[1]) * 1.55 + (noiseAt(u, v) - 0.5) * 0.5 + (noiseAt(u * 3, v * 3) - 0.5) * 0.12;
}

/** Scalloped cloud outline for Shiro's fluffy head, starting at the top so the pencil begins there. */
export function cloudPath(rx: number, ry: number, bumps: number, seed: number): string {
  const random = rng(seed);
  const at = (a: number, k = 1): string => `${(Math.cos(a) * rx * k).toFixed(2)} ${(Math.sin(a) * ry * k).toFixed(2)}`;
  const start = -Math.PI / 2;
  let d = `M${at(start)}`;
  for (let i = 0; i < bumps; i++) {
    const end = start + ((i + 1) / bumps) * Math.PI * 2, mid = start + ((i + 0.5) / bumps) * Math.PI * 2;
    const bump = 1.2 + (random() - 0.5) * 0.12 - Math.max(0, Math.sin(mid)) * 0.06;
    d += ` Q${at(mid, bump)} ${at(end)}`;
  }
  return d;
}

export const SHIRO_HEAD = cloudPath(33, 26, 14, 11);
