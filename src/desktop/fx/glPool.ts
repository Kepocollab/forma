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
  failed: boolean;
}

const entries = new Map<string, Entry>();

export function warmQuad(key: string, spec: QuadSpec): void {
  if (entries.has(key) || typeof document === "undefined") return;
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const pending = GlQuad.begin(canvas, spec.vertex, spec.fragment, spec.extensions, spec.opaque);
  entries.set(key, { canvas, pending, quad: null, failed: pending === null });
  const settle = () => {
    const entry = entries.get(key);
    if (!entry?.pending) return;
    if (!entry.pending.ready()) {
      window.setTimeout(settle, 50);
      return;
    }
    const quad = entry.pending.finish();
    entry.pending = null;
    if (!quad) {
      entry.failed = true;
      return;
    }
    entry.quad = quad;
    // One tiny draw builds the GPU pipeline now rather than on the first real frame.
    quad.draw(1, 1);
  };
  window.setTimeout(settle, 30);
}

/** True once `takeQuad` can hand this program over without waiting on the driver. */
export function quadReady(key: string): boolean {
  const entry = entries.get(key);
  return entry !== undefined && (entry.quad !== null || entry.pending?.ready() === true);
}

/** True when program creation finished without a usable program (GPU fallback trigger). */
export function quadFailed(key: string): boolean {
  return entries.get(key)?.failed === true;
}

export function takeQuad(key: string, spec: QuadSpec): PooledQuad | null {
  warmQuad(key, spec);
  const entry = entries.get(key);
  if (!entry || entry.failed) return null;
  entries.delete(key);
  const quad = entry.quad ?? entry.pending?.finish() ?? null;
  if (!quad || quad.lost()) return null;
  return { canvas: entry.canvas, quad };
}

interface CoverTexture {
  gl: WebGLRenderingContext;
  texture: WebGLTexture;
  image: TexImageSource | null;
}

let coverTexture: CoverTexture | null = null;
const maxTexSizes = new WeakMap<WebGLRenderingContext, number>();

function getMaxTextureSize(gl: WebGLRenderingContext): number {
  let maxSize = maxTexSizes.get(gl);
  if (maxSize === undefined) {
    maxSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
    maxTexSizes.set(gl, maxSize);
  }
  return maxSize;
}

function imageDims(image: TexImageSource): [number, number] {
  const src = image as { naturalWidth?: number; naturalHeight?: number; videoWidth?: number; videoHeight?: number; width?: number; height?: number };
  return [src.naturalWidth || src.videoWidth || src.width || 0, src.naturalHeight || src.videoHeight || src.height || 0];
}

/**
 * Uploads the native app snapshot once per source image to texture unit 0 (flipped so GL y-up
 * coordinates read the snapshot upright) and binds it for the fire shader's sampler. The sampler
 * uniform stays at its default 0; false means the shader falls back to the flat paper color.
 */
export function bindCoverTexture(q: PooledQuad, image: TexImageSource | null): boolean {
  if (!image) return false;
  let gl: WebGLRenderingContext | null = null;
  try {
    gl = q.canvas.getContext("webgl") as WebGLRenderingContext | null;
  } catch {
    gl = null;
  }
  if (!gl || gl.isContextLost()) return false;
  const [sw, sh] = imageDims(image);
  const maxSize = getMaxTextureSize(gl);
  if (sw < 1 || sh < 1 || sw > maxSize || sh > maxSize) return false;
  if (coverTexture && coverTexture.gl !== gl) releaseCoverTexture();
  if (!coverTexture) {
    const texture = gl.createTexture();
    if (!texture) return false;
    coverTexture = { gl, texture, image: null };
  }
  if (coverTexture.image !== image) {
    try {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, coverTexture.texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      coverTexture.image = image;
    } catch {
      try {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      } catch {
        /* Context already gone: fallback handles it. */
      }
      return false;
    }
  }
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, coverTexture.texture);
  return true;
}

/** Drops the decoded snapshot reference and frees its GPU texture while keeping the shader program warm. */
export function releaseCoverTexture(): void {
  if (!coverTexture) return;
  const { gl, texture } = coverTexture;
  coverTexture.image = null;
  coverTexture = null;
  try {
    if (!gl.isContextLost()) {
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.deleteTexture(texture);
    }
  } catch {
    /* Context already gone: VRAM is already released. */
  }
}

export function returnQuad(key: string, item: PooledQuad): void {
  item.canvas.remove();
  if (entries.has(key) || item.quad.lost()) {
    item.quad.release();
    return;
  }
  item.canvas.width = 1;
  item.canvas.height = 1;
  entries.set(key, { canvas: item.canvas, pending: null, quad: item.quad, failed: false });
}
