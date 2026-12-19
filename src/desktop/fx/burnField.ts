/**
 * The burn's shape, shared by the GPU and the CPU. The fire shader draws the
 * flames from this field; the CPU samples the same field on a grid so the
 * real desktop (icons, taskbar, windows) can be clipped to the burnt hole.
 * Keep NOISE_GLSL / FIELD_GLSL and the TypeScript twins below identical.
 */
import type { BurnPlan } from "./burnPlan";

export const NOISE_GLSL = `
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm3(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 3; i++) { v += a * noise(p); p = m * p; a *= 0.5; }
  return v;
}`;

/** uv in [0,1] with y up; asp = width / height. */
export const FIELD_GLSL = `
float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
float field(vec2 uv) {
  vec2 asp = vec2(uRes.x / uRes.y, 1.0);
  float d0 = length((uv - uIg0) * asp);
  float f = smin(d0, length((uv - uIg1) * asp) + uIgDelay.x, 0.14);
  f = smin(f, length((uv - uIg2) * asp) + uIgDelay.y, 0.14);
  vec2 s = uv * asp;
  float amp = smoothstep(0.0, 0.22, d0);
  return f + amp * ((fbm3(s * 2.3 + uSeed) - 0.5) * 0.5 + (noise(s * 7.0 - uSeed) - 0.5) * 0.09);
}`;

const fract = (x: number) => x - Math.floor(x);

export function hash(x: number, y: number): number {
  const a = fract(x * 0.1031);
  const b = fract(y * 0.1031);
  const d = a * (b + 33.33) + b * (a + 33.33) + a * (a + 33.33);
  return fract((a + d + b + d) * (a + d));
}

export function noise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const top = hash(ix, iy) + (hash(ix + 1, iy) - hash(ix, iy)) * ux;
  const bottom = hash(ix, iy + 1) + (hash(ix + 1, iy + 1) - hash(ix, iy + 1)) * ux;
  return top + (bottom - top) * uy;
}

export function fbm3(x: number, y: number): number {
  let v = 0;
  let a = 0.5;
  let px = x;
  let py = y;
  for (let i = 0; i < 3; i += 1) {
    v += a * noise(px, py);
    const nx = 1.6 * px - 1.2 * py;
    py = 1.2 * px + 1.6 * py;
    px = nx;
    a *= 0.5;
  }
  return v;
}

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

const smin = (a: number, b: number, k: number): number => {
  const h = Math.min(1, Math.max(0, 0.5 + (0.5 * (b - a)) / k));
  return b * (1 - h) + a * h - k * h * (1 - h);
};

export function fieldAt(plan: BurnPlan, u: number, v: number, asp: number): number {
  const d0 = Math.hypot((u - plan.ig0[0]) * asp, v - plan.ig0[1]);
  let f = smin(d0, Math.hypot((u - plan.ig1[0]) * asp, v - plan.ig1[1]) + plan.delays[0], 0.14);
  f = smin(f, Math.hypot((u - plan.ig2[0]) * asp, v - plan.ig2[1]) + plan.delays[1], 0.14);
  const sx = u * asp;
  const amp = smooth(0, 0.22, d0);
  const grain = (fbm3(sx * 2.3 + plan.seed, v * 2.3 + plan.seed) - 0.5) * 0.5
    + (noise(sx * 7 - plan.seed, v * 7 - plan.seed) - 0.5) * 0.09;
  return f + amp * grain;
}

/** Field values on a CSS-pixel grid with two cells of margin; the outer ring never burns. */
export interface FieldGrid {
  nx: number;
  ny: number;
  cell: number;
  values: Float32Array;
  /** Largest value on screen: once the front passes it, everything has burnt. */
  max: number;
}

export const NEVER = 1e6;

export function sampleFieldMax(plan: BurnPlan, width: number, height: number): number {
  const asp = width / Math.max(1, height);
  let max = -Infinity;
  for (let j = 0; j <= 12; j += 1) {
    for (let i = 0; i <= 16; i += 1) {
      max = Math.max(max, fieldAt(plan, i / 16, 1 - j / 12, asp));
    }
  }
  return max;
}

export function sampleField(plan: BurnPlan, width: number, height: number, cell: number): FieldGrid {
  const nx = Math.ceil(width / cell) + 5;
  const ny = Math.ceil(height / cell) + 5;
  const values = new Float32Array(nx * ny);
  const asp = width / height;
  let max = -Infinity;
  for (let j = 0; j < ny; j += 1) {
    for (let i = 0; i < nx; i += 1) {
      if (i === 0 || j === 0 || i === nx - 1 || j === ny - 1) {
        values[j * nx + i] = NEVER;
        continue;
      }
      const x = (i - 2) * cell;
      const y = (j - 2) * cell;
      const f = fieldAt(plan, x / width, 1 - y / height, asp);
      values[j * nx + i] = f;
      if (x >= 0 && y >= 0 && x <= width + cell && y <= height + cell) max = Math.max(max, f);
    }
  }
  return { nx, ny, cell, values, max };
}
