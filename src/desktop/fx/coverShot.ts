/**
 * Native reveal cover snapshot handshake: prefetch + decode the main-app snapshot ahead of the
 * launch event, paint it in the overlay, and wait for a compositor frame before the shell hides
 * the app window. No-op / null outside Tauri so the web build keeps the flat paper fallback.
 */
import { claimMainCover, notifyCoverPreloaded, type NativeMainCover } from "../native/tauriBridge";
import { warmCoverTexture } from "./burnFire";

export interface CoverRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RetainedCover {
  dataUrl: string;
  rect: CoverRect;
  traitX?: number;
  traitY?: number;
}

export interface PreparedCover extends RetainedCover {
  image: HTMLImageElement;
}

/** Strips the decoded HTMLImageElement so the retained snapshot holds only its data URL and rect. */
export function retainCover(cover: RetainedCover): RetainedCover {
  return {
    dataUrl: cover.dataUrl,
    rect: cover.rect,
    ...(cover.traitX !== undefined && cover.traitY !== undefined ? { traitX: cover.traitX, traitY: cover.traitY } : {}),
  };
}

interface PrefetchEntry {
  key: string;
  promise: Promise<PreparedCover | null>;
}

let prefetched: PrefetchEntry | null = null;
let listening = false;

function seqKey(seq?: number): string {
  return seq === undefined ? "none" : String(seq);
}

export async function prepareCover(raw: NativeMainCover): Promise<PreparedCover | null> {
  if (typeof Image === "undefined" || typeof window === "undefined") return null;
  const mime = raw.mime === "image/jpeg" ? "image/jpeg" : "image/png";
  const dataUrl = `data:${mime};base64,${raw.png}`;
  const image = new Image();
  image.decoding = "async";
  image.src = dataUrl;
  try {
    if (typeof image.decode === "function") await image.decode();
    else {
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error("cover decode failed"));
      });
    }
  } catch {
    return null;
  }
  if (!image.naturalWidth || !image.naturalHeight) return null;
  warmCoverTexture(image);
  return {
    dataUrl,
    rect: { x: raw.x, y: raw.y, w: raw.w, h: raw.h },
    image,
    ...(raw.traitX !== undefined && raw.traitY !== undefined ? { traitX: raw.traitX, traitY: raw.traitY } : {}),
  };
}

/** Fetches + decodes the cover ahead of the launch; always acks so the shell never waits on it. */
export function prefetchCover(seq?: number): Promise<PreparedCover | null> {
  const key = seqKey(seq);
  if (prefetched?.key === key) return prefetched.promise;
  const promise = (async () => {
    const raw = await claimMainCover(seq);
    const prepared = raw ? await prepareCover(raw) : null;
    void notifyCoverPreloaded(seq);
    return prepared;
  })();
  prefetched = { key, promise };
  return promise;
}

/** Returns the prefetched cover for this launch, or fetches it directly on the cold path. */
export async function acquireCover(seq?: number): Promise<PreparedCover | null> {
  const key = seqKey(seq);
  if (prefetched?.key === key) return prefetched.promise;
  const promise = (async () => {
    const raw = await claimMainCover(seq);
    return raw ? prepareCover(raw) : null;
  })();
  prefetched = { key, promise };
  return promise;
}

export function clearCoverCache(): void {
  prefetched = null;
}

/** Listens for the shell's prefetch cue (`forma-cover`); installed at overlay module load. */
export function installCoverPrefetch(): void {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("forma-cover", (event: Event) => {
    const raw = (event as CustomEvent<{ seq?: unknown }>).detail?.seq;
    const seq = typeof raw === "number" && Number.isInteger(raw) && raw > 0 ? raw : undefined;
    void prefetchCover(seq);
  });
}

/** Resolves with `promise` or `fallback` after `ms` so a stalled handshake never hangs the reveal. */
export function within<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  if (typeof window === "undefined") return promise;
  return new Promise<T>((resolve) => {
    let done = false;
    const finish = (value: T) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      resolve(value);
    };
    const timer = window.setTimeout(() => finish(fallback), ms);
    promise.then(finish, () => finish(fallback));
  });
}

/** Resolves after the next real paint (two rAFs), with a small timeout for throttled windows. */
export function nextPaint(timeoutMs = 140): Promise<void> {
  if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    window.requestAnimationFrame(() => window.requestAnimationFrame(finish));
  });
}
