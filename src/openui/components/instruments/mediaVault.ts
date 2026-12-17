import { readLocalWorkspaceMirror } from "@/engine/workspaceStore";
import type { MediaKind } from "./mediaModel";

const DB_NAME = "forma-local-instrument-media-v1";
const ASSETS_STORE = "assets";
const POSTERS_STORE = "posters";

const MAX_IMAGE_BYTES = 12_000_000;
const MAX_VIDEO_BYTES = 80_000_000;
const MAX_IMAGE_DIM = 1600;
const MAX_POSTER_DIM = 480;

export interface IngestedMedia {
  assetId: string;
  posterId: string;
  kind: MediaKind;
  mime: string;
  blob: Blob;
  posterBlob: Blob;
  width: number;
  height: number;
  durationSec?: number;
}

function mediaKey(workspaceId: string, assetId: string): [string, string] {
  return [workspaceId, assetId];
}

function openVault(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(ASSETS_STORE)) db.createObjectStore(ASSETS_STORE);
      if (!db.objectStoreNames.contains(POSTERS_STORE)) db.createObjectStore(POSTERS_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function runTx<T>(
  storeNames: string | string[],
  mode: IDBTransactionMode,
  exec: (tx: IDBTransaction) => IDBRequest<T>,
  guard?: { signal: AbortSignal; allowed: () => boolean },
): Promise<T> {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const cancelled = () => new DOMException("Media action cancelled", "AbortError");
    try {
      if (guard && (guard.signal.aborted || !guard.allowed())) throw cancelled();
      const tx = db.transaction(storeNames, mode);
      const onAbort = () => { try { tx.abort(); } catch { /* settled */ } };
      const close = () => { db.close(); guard?.signal.removeEventListener("abort", onAbort); };
      guard?.signal.addEventListener("abort", onAbort, { once: true });
      const req = exec(tx);
      const fail = () => { close(); reject(guard?.signal.aborted ? cancelled() : tx.error ?? req.error ?? new Error("Local media storage unavailable")); };
      tx.oncomplete = () => { close(); resolve(req.result); };
      tx.onabort = fail;
      tx.onerror = fail;
    } catch (error) {
      db.close();
      reject(error);
    }
  });
}

async function digestParts(parts: BlobPart[]): Promise<string> {
  const bytes = await new Blob(parts).arrayBuffer();
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

async function sniffKind(file: File): Promise<MediaKind | null> {
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (head.length < 4) return null;
  const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
  const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  const isWebp = head.length >= 12 && head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
    head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50;
  if (isPng || isJpeg || isWebp) return "image";
  const isEbml = head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
  const isFtyp = head.length >= 8 && head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70;
  if (isEbml || isFtyp) return "video";
  if (file.type.startsWith("image/") && ["image/png", "image/jpeg", "image/webp"].includes(file.type)) return "image";
  if (file.type.startsWith("video/") && ["video/mp4", "video/webm", "video/quicktime"].includes(file.type)) return "video";
  return null;
}

function renderCanvasBlob(
  source: ImageBitmap | HTMLVideoElement,
  srcW: number,
  srcH: number,
  maxDim: number,
  quality: number,
): Promise<Blob> {
  const scale = Math.min(1, maxDim / Math.max(1, srcW, srcH));
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(source, 0, 0, width, height);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not encode media frame"))),
      "image/webp",
      quality,
    );
  });
}

async function ingestImage(file: File, signal?: AbortSignal): Promise<IngestedMedia> {
  if (file.size > MAX_IMAGE_BYTES) throw new Error("Image exceeds 12 MB limit");
  signal?.throwIfAborted();
  const bmp = await createImageBitmap(file);
  try {
    signal?.throwIfAborted();
    const blob = await renderCanvasBlob(bmp, bmp.width, bmp.height, MAX_IMAGE_DIM, 0.85);
    const posterBlob = await renderCanvasBlob(bmp, bmp.width, bmp.height, MAX_POSTER_DIM, 0.78);
    const hash = await digestParts([blob]);
    const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(1, bmp.width, bmp.height));
    return {
      assetId: `img-${hash}`,
      posterId: `pst-${hash}`,
      kind: "image",
      mime: "image/webp",
      blob,
      posterBlob,
      width: Math.max(1, Math.round(bmp.width * scale)),
      height: Math.max(1, Math.round(bmp.height * scale)),
    };
  } finally {
    bmp.close();
  }
}

async function fallbackPosterBlob(width: number, height: number): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.min(320, width || 320));
  canvas.height = Math.max(1, Math.min(200, height || 200));
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#0b0c10";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  return new Promise<Blob>((resolve) => {
    canvas.toBlob((blob) => resolve(blob ?? new Blob([], { type: "image/webp" })), "image/webp", 0.72);
  });
}

async function ingestVideo(file: File, signal?: AbortSignal): Promise<IngestedMedia> {
  if (file.size > MAX_VIDEO_BYTES) throw new Error("Video exceeds 80 MB limit");
  signal?.throwIfAborted();
  const head = file.slice(0, 65_536);
  const tail = file.slice(Math.max(0, file.size - 65_536));
  const hash = await digestParts([String(file.size), file.type || "video/mp4", head, tail]);
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.preload = "metadata";
  video.muted = true;
  video.playsInline = true;
  try {
    await new Promise<void>((resolve, reject) => {
      const clean = () => {
        video.onloadedmetadata = null;
        video.onerror = null;
      };
      video.onloadedmetadata = () => { clean(); resolve(); };
      video.onerror = () => { clean(); reject(new Error("Unsupported video format")); };
      video.src = url;
    });
    signal?.throwIfAborted();
    const width = video.videoWidth || 640;
    const height = video.videoHeight || 360;
    const durationSec = Number.isFinite(video.duration) ? video.duration : 0;
    let posterBlob: Blob;
    try {
      const seekTarget = durationSec > 0 ? Math.min(0.4, durationSec * 0.1) : 0;
      if (seekTarget > 0) {
        await new Promise<void>((resolve) => {
          const done = () => { video.onseeked = null; resolve(); };
          const timer = window.setTimeout(done, 450);
          video.onseeked = () => { window.clearTimeout(timer); done(); };
          try { video.currentTime = seekTarget; } catch { window.clearTimeout(timer); done(); }
        });
      }
      posterBlob = await renderCanvasBlob(video, width, height, MAX_POSTER_DIM, 0.78);
    } catch {
      posterBlob = await fallbackPosterBlob(width, height);
    }
    return {
      assetId: `vid-${hash}`,
      posterId: `vpst-${hash}`,
      kind: "video",
      mime: file.type || "video/mp4",
      blob: file,
      posterBlob,
      width,
      height,
      durationSec,
    };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

export async function ingestLocalMedia(file: File, signal?: AbortSignal): Promise<IngestedMedia> {
  const kind = await sniffKind(file);
  if (kind === "image") return ingestImage(file, signal);
  if (kind === "video") return ingestVideo(file, signal);
  throw new Error("Unsupported media type");
}

export async function storeMediaAsset(
  workspaceId: string,
  item: IngestedMedia,
  signal: AbortSignal,
  allowed: () => boolean,
): Promise<void> {
  await runTx(
    [ASSETS_STORE, POSTERS_STORE],
    "readwrite",
    (tx) => {
      tx.objectStore(POSTERS_STORE).put(item.posterBlob, mediaKey(workspaceId, item.posterId));
      return tx.objectStore(ASSETS_STORE).put(item.blob, mediaKey(workspaceId, item.assetId));
    },
    {
      signal,
      allowed: () => allowed() && readLocalWorkspaceMirror().some((ws) => ws.id === workspaceId && ws.status !== "locked"),
    },
  );
}

export async function readMediaAsset(workspaceId: string, assetId: string): Promise<Blob | undefined> {
  const res = await runTx<Blob | undefined>(ASSETS_STORE, "readonly", (tx) => tx.objectStore(ASSETS_STORE).get(mediaKey(workspaceId, assetId)));
  return res instanceof Blob ? res : undefined;
}

export async function readMediaPoster(workspaceId: string, posterId: string): Promise<Blob | undefined> {
  const res = await runTx<Blob | undefined>(POSTERS_STORE, "readonly", (tx) => tx.objectStore(POSTERS_STORE).get(mediaKey(workspaceId, posterId)));
  return res instanceof Blob ? res : undefined;
}

export async function deleteWorkspaceMedia(workspaceId: string): Promise<void> {
  await runTx([ASSETS_STORE, POSTERS_STORE], "readwrite", (tx) => {
    const range = IDBKeyRange.bound([workspaceId, ""], [workspaceId, "\uffff"]);
    tx.objectStore(POSTERS_STORE).delete(range);
    return tx.objectStore(ASSETS_STORE).delete(range);
  });
}
