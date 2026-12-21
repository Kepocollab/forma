/**
 * Typed bridge for native Tauri v2 Lasso commands (`set_lasso_armed`, `capture_lasso_region`).
 * RAM-only contract: never logs image payloads, omits any image whenever `privateHit` is true,
 * rejects regions smaller than 24×24 px before IPC, and degrades cleanly outside Tauri.
 */

export const MIN_LASSO_REGION_PX = 24;
export const MAX_LASSO_IMAGE_BYTES = 350 * 1024;
const MAX_BASE64_CHARS = Math.ceil(MAX_LASSO_IMAGE_BYTES / 3) * 4;
const MAX_BLOCKS = 60;
const JPEG_DATA_URL_PREFIX = "data:image/jpeg;base64,";
const BASE64_BODY_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export interface NativeLassoRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface NativeLassoBlock {
  readonly id: string;
  readonly text: string;
  readonly rect: NativeLassoRect;
  readonly role?: string;
}

export interface NativeLassoWindowMeta {
  readonly app?: string;
  readonly title?: string;
  readonly pid?: number;
  readonly windowId?: number;
}

export interface NativeLassoCaptureResult {
  readonly ok: boolean;
  readonly imageDataUrl: string | null;
  readonly mime: "image/jpeg" | null;
  readonly width: number;
  readonly height: number;
  readonly blocks: readonly NativeLassoBlock[];
  readonly window: NativeLassoWindowMeta | null;
  readonly privateHit: boolean;
  readonly reason: string | null;
}

interface TauriInternals {
  invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
}

type TauriWindow = Window & { __TAURI_INTERNALS__?: TauriInternals };

function getInternals(): TauriInternals | null {
  if (typeof window === "undefined") return null;
  return (window as TauriWindow).__TAURI_INTERNALS__ ?? null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isFinitePositive(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function sanitizeRect(raw: unknown): NativeLassoRect | null {
  if (!isRecord(raw)) return null;
  const { x, y, w, h } = raw;
  if (
    typeof x !== "number" || typeof y !== "number" || typeof w !== "number" || typeof h !== "number"
    || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h)
    || w <= 0 || h <= 0
  ) {
    return null;
  }
  return { x, y, w, h };
}

function sanitizeBlock(raw: unknown): NativeLassoBlock | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== "string" || !raw.id.trim() || typeof raw.text !== "string") return null;
  const rect = sanitizeRect(raw.rect);
  if (!rect) return null;
  const role = typeof raw.role === "string" && raw.role.trim() ? raw.role.trim() : undefined;
  return role ? { id: raw.id.trim(), text: raw.text, rect, role } : { id: raw.id.trim(), text: raw.text, rect };
}

function sanitizeWindow(raw: unknown): NativeLassoWindowMeta | null {
  if (!isRecord(raw)) return null;
  const app = typeof raw.app === "string" && raw.app.trim() ? raw.app.trim() : undefined;
  const title = typeof raw.title === "string" ? raw.title : undefined;
  const pid = typeof raw.pid === "number" && Number.isFinite(raw.pid) ? raw.pid : undefined;
  const windowId = typeof raw.windowId === "number" && Number.isFinite(raw.windowId) ? raw.windowId : undefined;
  if (app === undefined && title === undefined && pid === undefined && windowId === undefined) return null;
  return {
    ...(app !== undefined ? { app } : {}),
    ...(title !== undefined ? { title } : {}),
    ...(pid !== undefined ? { pid } : {}),
    ...(windowId !== undefined ? { windowId } : {}),
  };
}

function sanitizeImageDataUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.startsWith(JPEG_DATA_URL_PREFIX)) return null;
  const b64 = raw.slice(JPEG_DATA_URL_PREFIX.length);
  if (b64.length < 4 || b64.length > MAX_BASE64_CHARS || b64.length % 4 !== 0 || !BASE64_BODY_RE.test(b64)) {
    return null;
  }
  const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  const decodedBytes = (b64.length / 4) * 3 - pad;
  if (decodedBytes <= 0 || decodedBytes > MAX_LASSO_IMAGE_BYTES) return null;
  return raw;
}

function failResult(reason: string): NativeLassoCaptureResult {
  return {
    ok: false,
    imageDataUrl: null,
    mime: null,
    width: 0,
    height: 0,
    blocks: [],
    window: null,
    privateHit: false,
    reason,
  };
}

function sanitizeCaptureResult(raw: unknown): NativeLassoCaptureResult {
  if (!isRecord(raw)) return failResult("invalid_response");
  const ok = raw.ok === true;
  const privateHit = raw.privateHit === true;
  const blocks: NativeLassoBlock[] = [];
  if (Array.isArray(raw.blocks)) {
    for (const item of raw.blocks) {
      if (blocks.length >= MAX_BLOCKS) break;
      const parsed = sanitizeBlock(item);
      if (parsed) blocks.push(parsed);
    }
  }
  const win = sanitizeWindow(raw.window);
  const reason = typeof raw.reason === "string" && raw.reason.trim() ? raw.reason.trim().slice(0, 64) : null;
  if (privateHit) {
    return {
      ok,
      imageDataUrl: null,
      mime: null,
      width: 0,
      height: 0,
      blocks,
      window: win,
      privateHit: true,
      reason: reason ?? "private_region",
    };
  }
  const imageDataUrl = sanitizeImageDataUrl(raw.imageDataUrl);
  const width = imageDataUrl && isFinitePositive(raw.width) ? Math.round(raw.width) : 0;
  const height = imageDataUrl && isFinitePositive(raw.height) ? Math.round(raw.height) : 0;
  const hasImage = Boolean(imageDataUrl) && width > 0 && height > 0;
  return {
    ok,
    imageDataUrl: hasImage ? imageDataUrl : null,
    mime: hasImage ? "image/jpeg" : null,
    width: hasImage ? width : 0,
    height: hasImage ? height : 0,
    blocks,
    window: win,
    privateHit: false,
    reason,
  };
}

let armedSeq = 0;
let armedQueue: Promise<unknown> = Promise.resolve();

/**
 * Arms or disarms full-screen pointer capture on the native transparent overlay.
 * Serialized with a monotonic sequence counter so a stale in-flight `true` can never overwrite a newer `false`.
 */
export async function setNativeLassoArmed(armed: boolean): Promise<boolean> {
  const seq = (armedSeq += 1);
  const api = getInternals();
  if (!api) return false;
  const next = Boolean(armed);
  const run = armedQueue.then(async () => {
    if (seq !== armedSeq) return true;
    try {
      await api.invoke<void>("set_lasso_armed", { armed: next });
      return true;
    } catch {
      return false;
    }
  });
  armedQueue = run.then(() => undefined, () => undefined);
  return run;
}

/** Captures pixels below the overlay (RAM-only JPEG <= 350 KiB) + intersecting OS text blocks. */
export async function captureNativeLassoRegion(rect: NativeLassoRect): Promise<NativeLassoCaptureResult> {
  if (
    !Number.isFinite(rect.x) || !Number.isFinite(rect.y)
    || !Number.isFinite(rect.w) || !Number.isFinite(rect.h)
    || rect.w < MIN_LASSO_REGION_PX || rect.h < MIN_LASSO_REGION_PX
  ) {
    return failResult("invalid_region");
  }
  const api = getInternals();
  if (!api) return failResult("not_native");
  try {
    const raw: unknown = await api.invoke<unknown>("capture_lasso_region", {
      x: rect.x,
      y: rect.y,
      w: rect.w,
      h: rect.h,
    });
    return sanitizeCaptureResult(raw);
  } catch {
    return failResult("invoke_failed");
  }
}
