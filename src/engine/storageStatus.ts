type WriteState = "pending" | "saved" | "failed";
const byId = new Map<string, WriteState>();
const listeners = new Set<() => void>();

export function watchStorage(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function localStatus(id: string) { return byId.get(id) ?? "saved"; }
export function recordWrite(id: string, value: WriteState | "removed") {
  if (value === "removed") byId.delete(id);
  else {
    if (value === byId.get(id)) return;
    byId.set(id, value);
  }
  listeners.forEach(fn => fn());
}
