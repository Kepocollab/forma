import { readLocalWorkspaceMirror } from "@/engine/workspaceStore";

const DB = "forma-local-instrument-images-v1";
const STORE = "local-images";

export interface Photo { blob: Blob; id: string }
export type ImageSlot = readonly [workspace: string, tool: string];

export function photoKey([workspace, tool]: ImageSlot, photo: string): [string, string, string] {
  return [workspace, tool, photo];
}

let cachedIdbApi: IDBFactory | undefined;
let cachedVaultPromise: Promise<IDBDatabase> | null = null;

async function openVault(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") throw new Error("Local image storage unavailable");
  if (cachedVaultPromise && cachedIdbApi === indexedDB) return cachedVaultPromise;
  cachedIdbApi = indexedDB;
  const promise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        if (cachedVaultPromise === promise) cachedVaultPromise = null;
        db.close();
      };
      db.onclose = () => {
        if (cachedVaultPromise === promise) cachedVaultPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      if (cachedVaultPromise === promise) cachedVaultPromise = null;
      reject(request.error);
    };
  });
  cachedVaultPromise = promise;
  return promise;
}

async function access<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>,
  guard?: { signal: AbortSignal; allowed: () => boolean }): Promise<T> {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const stopped = () => new DOMException("Image selection cancelled", "AbortError");
    try {
      if (guard && (guard.signal.aborted || !guard.allowed())) throw stopped();
      const tx = db.transaction(STORE, mode);
      const abort = () => { try { tx.abort(); } catch { /* Already settled. */ } };
      const detach = () => { guard?.signal.removeEventListener("abort", abort); };
      const request = action(tx.objectStore(STORE));
      guard?.signal.addEventListener("abort", abort, { once: true });
      const fail = () => { detach(); reject(guard?.signal.aborted ? stopped() : tx.error ?? request.error ?? new Error("Local image storage unavailable")); };
      tx.oncomplete = () => { detach(); resolve(request.result); };
      tx.onabort = fail; tx.onerror = fail;
    } catch (error) { reject(error); }
  });
}

export async function photoId(blob: Blob, legacy = false): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  const hash = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
  return (legacy ? "legacy-" : "file-") + hash;
}

export async function readInstrumentImage(slot: ImageSlot, expected?: string): Promise<Photo | undefined> {
  if (expected) {
    const blob = await access<Blob | undefined>("readonly", store => store.get(photoKey(slot, expected)));
    if (blob instanceof Blob) return { blob, id: expected };
    if (!expected.startsWith("legacy-")) return;
  }
  // The v1 slot had no tool identity. Only a one-photo original workspace
  // can see it; never apply it indiscriminately to two unrelated instruments.
  const ordinary = readLocalWorkspaceMirror().find(item => item.id === slot[0]);
  if (!ordinary || (ordinary.code.match(/\bMarkupBoard\s*\(/g)?.length ?? 0) !== 1) return;
  const blob = await access<Blob | undefined>("readonly", store => store.get(slot[0]));
  if (!(blob instanceof Blob)) return;
  const id = await photoId(blob, true);
  if (!expected || expected === id) return { blob, id };
}

export function storeInstrumentImage(slot: ImageSlot, photo: Photo, signal: AbortSignal, allowed: () => boolean) {
  return access("readwrite", store => store.put(photo.blob, photoKey(slot, photo.id)), {
    signal, allowed: () => allowed() && readLocalWorkspaceMirror().some(item => item.id === slot[0] && item.status !== "locked"),
  });
}

export const deleteInstrumentImage = (workspace: string) => access("readwrite", store => {
  store.delete(workspace);
  // Array keys keep the legacy string key intact until the user deletes.
  return store.delete(IDBKeyRange.bound([workspace], [workspace, []], false, true));
});

export function acceptImage(file: Blob): void {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 6_000_000) throw Error("Image outside accepted size");
}

export async function boundedImage(file: File, signal?: AbortSignal): Promise<Blob> {
  acceptImage(file);
  signal?.throwIfAborted();
  const bmp = await createImageBitmap(file);
  try {
    signal?.throwIfAborted();
    const scale = Math.min(1, 1500 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Cannot read image");
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(blob => blob && blob.size <= 2_500_000 ? resolve(blob) : reject(Error("Cannot store image")), "image/webp", .85));
  } finally { bmp.close(); }
}
