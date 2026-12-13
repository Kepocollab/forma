/** A pin stores one OpenUI statement name per workspace, never prompt contents. */
const prefix = "forma-pin-v1:";
const change = "forma:pin";
let request: { workspaceId: string; id: string; time: number; next: boolean } | undefined;

export function pinnedInstrument(workspaceId: string): string {
  if (!workspaceId || typeof window === "undefined") return "";
  try { return window.localStorage.getItem(prefix + workspaceId) ?? ""; }
  catch { return ""; }
}

export function togglePinnedInstrument(workspaceId: string, id: string): boolean {
  if (!workspaceId || !id || typeof window === "undefined") return false;
  try {
    if (pinnedInstrument(workspaceId) === id) window.localStorage.removeItem(prefix + workspaceId);
    else window.localStorage.setItem(prefix + workspaceId, id);
    window.dispatchEvent(new Event(change));
    return true;
  } catch { return false; }
}

export function observePins(notify: () => void) {
  function storage(event: StorageEvent) {
    if (event.key === null || event.key.startsWith(prefix)) notify();
  }
  window.addEventListener(change, notify);
  window.addEventListener("storage", storage);
  return () => {
    window.removeEventListener(change, notify);
    window.removeEventListener("storage", storage);
  };
}

// A single-use intent, not a permanent jump on every update of the renderer.
export function requestPinnedInstrument(workspaceId: string, id?: string, next=false) {
  request = id ? { workspaceId, id, next, time: Date.now() } : undefined;
}

export function takePinRequest(workspaceId: string, id: string) {
  return !!takePinFocus(workspaceId,id);
}

export function takePinFocus(workspaceId:string,id:string) {
  if (!request || request.workspaceId!==workspaceId || request.id!==id) return;
  const {time,next}=request;
  request=undefined;
  return Date.now()-time<3000 ? next?"next":"pin" : undefined;
}
