/**
 * Compiled WebGL canvases kept between launches. Warming one on intent
 * (hover, focus) moves context creation and shader compilation off the
 * click, so the first burning frame never waits on the GPU driver.
 */
import { GlQuad, type PendingQuad } from "./glQuad";

export interface PooledQuad {
  canvas: HTMLCanvasElement;
  quad: GlQuad;
}

export interface QuadSpec {
  vertex: string;
  fragment: string;
  extensions?: readonly string[];
  /** An opaque canvas lets the compositor skip whatever it covers. */
  opaque?: boolean;
}

interface Entry {
  canvas: HTMLCanvasElement;
  pending: PendingQuad | null;
  quad: GlQuad | null;
}

const entries = new Map<string, Entry>();

export function warmQuad(key: string, spec: QuadSpec): void {
  if (entries.has(key) || typeof document === "undefined") return;
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const pending = GlQuad.begin(canvas, spec.vertex, spec.fragment, spec.extensions, spec.opaque);
  entries.set(key, { canvas, pending, quad: null });
  const settle = () => {
    const entry = entries.get(key);
    if (!entry?.pending) return;
    if (!entry.pending.ready()) {
      window.setTimeout(settle, 50);
      return;
    }
    entry.quad = entry.pending.finish();
    entry.pending = null;
    // One tiny draw builds the GPU pipeline now rather than on the first real frame.
    entry.quad?.draw(1, 1);
  };
  window.setTimeout(settle, 30);
}

/** True once `takeQuad` can hand this program over without waiting on the driver. */
export function quadReady(key: string): boolean {
  const entry = entries.get(key);
  return entry !== undefined && (entry.quad !== null || entry.pending?.ready() === true);
}

export function takeQuad(key: string, spec: QuadSpec): PooledQuad | null {
  warmQuad(key, spec);
  const entry = entries.get(key);
  entries.delete(key);
  if (!entry) return null;
  const quad = entry.quad ?? entry.pending?.finish() ?? null;
  if (!quad || quad.lost()) return null;
  return { canvas: entry.canvas, quad };
}

export function returnQuad(key: string, item: PooledQuad): void {
  item.canvas.remove();
  if (entries.has(key) || item.quad.lost()) {
    item.quad.release();
    return;
  }
  item.canvas.width = 1;
  item.canvas.height = 1;
  entries.set(key, { canvas: item.canvas, pending: null, quad: item.quad });
}
