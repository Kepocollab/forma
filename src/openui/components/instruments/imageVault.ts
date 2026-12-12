const DB = "forma-local-instrument-images-v1";
const STORE = "local-images";

/** The browser, not the model or the workspace API, owns these bytes. */
async function access<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve,reject) => {
    const request = indexedDB.open(DB,1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return new Promise((resolve,reject) => {
    try {
      const tx = db.transaction(STORE,mode);
      const request = action(tx.objectStore(STORE));
      const fail = () => { db.close(); reject(tx.error ?? request.error ?? new Error("Local image storage unavailable")); };
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onabort = fail; tx.onerror = fail;
    } catch (error) { db.close(); reject(error); }
  });
}
export const readInstrumentImage = (key: string) => access<Blob | undefined>("readonly", store => store.get(key));
export const storeInstrumentImage = (key: string, blob: Blob) => access("readwrite", store => store.put(blob,key));
export const deleteInstrumentImage = (key: string) => access("readwrite", store => store.delete(key));

export async function boundedImage(file: File): Promise<Blob> {
  if (!["image/png","image/jpeg","image/webp"].includes(file.type) || file.size > 6_000_000) throw Error("Image outside accepted size");
  const bmp = await createImageBitmap(file);
  try {
    const scale = Math.min(1,1500 / Math.max(bmp.width,bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1,Math.round(bmp.width*scale));
    canvas.height = Math.max(1,Math.round(bmp.height*scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Cannot read image");
    ctx.drawImage(bmp,0,0,canvas.width,canvas.height);
    return await new Promise<Blob>((resolve,reject) => canvas.toBlob(blob => blob && blob.size <= 2_500_000 ? resolve(blob) : reject(Error("Cannot store image")), "image/webp", .85));
  } finally { bmp.close(); }
}
