/**
 * Marching squares over a sampled burn field: returns the closed outlines of
 * the burnt region (field below the front) as one SVG path, in CSS pixels.
 * The grid's outer ring never burns, so every outline closes off-screen.
 */
import type { FieldGrid } from "./burnField";

interface Scratch {
  size: number;
  linkA: Int32Array;
  linkB: Int32Array;
  seen: Uint8Array;
  touched: Int32Array;
}

let scratch: Scratch | null = null;

function scratchFor(size: number): Scratch {
  if (scratch?.size === size) return scratch;
  scratch = {
    size,
    linkA: new Int32Array(size).fill(-1),
    linkB: new Int32Array(size).fill(-1),
    seen: new Uint8Array(size),
    touched: new Int32Array(size),
  };
  return scratch;
}

export const HIDDEN_CLIP = "inset(0 0 100% 0)";

/** Reveal clips the target (desktop stage) to the burnt hole. */
export function revealClip(loops: string): string {
  return loops ? `path(evenodd, "${loops}")` : HIDDEN_CLIP;
}

/** Consume clips to the paper still standing; also the cover-curtain fallback when GPU paper is unavailable. */
export function coverClip(width: number, height: number, loops: string): string {
  return `path(evenodd, "M-40 -40H${width + 40}V${height + 40}H-40Z${loops}")`;
}

/** Edge keys: 2·index for the edge going right from a grid point, 2·index+1 for the edge going down. */
export function burntOutline(grid: FieldGrid, front: number): string {
  const { nx, ny, cell, values } = grid;
  const s = scratchFor(2 * nx * ny);
  let count = 0;
  const link = (a: number, b: number) => {
    if (s.linkA[a] === -1) {
      s.linkA[a] = b;
      s.touched[count] = a;
      count += 1;
    } else s.linkB[a] = b;
  };
  const join = (a: number, b: number) => {
    link(a, b);
    link(b, a);
  };
  const at = (i: number, j: number) => values[j * nx + i] ?? Infinity;

  for (let j = 0; j < ny - 1; j += 1) {
    for (let i = 0; i < nx - 1; i += 1) {
      const tl = at(i, j);
      const tr = at(i + 1, j);
      const br = at(i + 1, j + 1);
      const bl = at(i, j + 1);
      const code = (tl < front ? 8 : 0) | (tr < front ? 4 : 0) | (br < front ? 2 : 0) | (bl < front ? 1 : 0);
      if (code === 0 || code === 15) continue;
      const top = 2 * (j * nx + i);
      const bottom = 2 * ((j + 1) * nx + i);
      const left = top + 1;
      const right = 2 * (j * nx + i + 1) + 1;
      const centreIn = (tl + tr + br + bl) * 0.25 < front;
      switch (code) {
        case 1: case 14: join(left, bottom); break;
        case 2: case 13: join(bottom, right); break;
        case 3: case 12: join(left, right); break;
        case 4: case 11: join(top, right); break;
        case 6: case 9: join(top, bottom); break;
        case 7: case 8: join(top, left); break;
        case 5:
          if (centreIn) { join(top, left); join(bottom, right); } else { join(left, bottom); join(top, right); }
          break;
        case 10:
          if (centreIn) { join(top, right); join(left, bottom); } else { join(top, left); join(bottom, right); }
          break;
        default: break;
      }
    }
  }

  const point = (key: number): string => {
    const index = key >> 1;
    const i = index % nx;
    const j = (index - i) / nx;
    const down = (key & 1) === 1;
    const a = at(i, j);
    const b = down ? at(i, j + 1) : at(i + 1, j);
    const t = Math.min(1, Math.max(0, (front - a) / (b - a || 1)));
    const x = (i - 2 + (down ? 0 : t)) * cell;
    const y = (j - 2 + (down ? t : 0)) * cell;
    return `${x.toFixed(1)} ${y.toFixed(1)}`;
  };

  let path = "";
  for (let n = 0; n < count; n += 1) {
    const start = s.touched[n] ?? -1;
    if (start < 0 || s.seen[start]) continue;
    let prev = -1;
    let key = start;
    let first = true;
    while (key !== -1 && !s.seen[key]) {
      s.seen[key] = 1;
      path += `${first ? "M" : "L"}${point(key)}`;
      first = false;
      const a = s.linkA[key] ?? -1;
      const next = a !== prev ? a : (s.linkB[key] ?? -1);
      prev = key;
      key = next;
    }
    path += "Z";
  }

  for (let n = 0; n < count; n += 1) {
    const key = s.touched[n] ?? -1;
    if (key < 0) continue;
    s.linkA[key] = -1;
    s.linkB[key] = -1;
    s.seen[key] = 0;
  }
  return path;
}
