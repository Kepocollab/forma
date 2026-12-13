type Finish = (result: "release" | "cancel") => void;

/**
 * Capture one physical pointer for unified slider dragging.
 * Pointer release, lostpointercapture, pointercancel, blur, or resize all COMMIT
 * cleanly; only explicit Escape during active drag reverts to startValue.
 */
export function watchRangePointer(
  input: HTMLInputElement,
  start: PointerEvent,
  move: (event: PointerEvent) => void,
  finish: Finish,
): () => void {
  const win = input.ownerDocument.defaultView;
  if (!win) return () => undefined;
  const id = start.pointerId;
  const moved = (event: PointerEvent) => { if (event.pointerId === id) move(event); };
  const commit = (event: PointerEvent) => { if (event.pointerId === id) finish("release"); };
  const commitAny = () => finish("release");
  const escape = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    finish("cancel");
  };

  win.addEventListener("pointermove", moved, true);
  win.addEventListener("pointerup", commit, true);
  win.addEventListener("pointercancel", commit, true);
  win.addEventListener("keydown", escape, true);
  win.addEventListener("blur", commitAny);
  win.addEventListener("resize", commitAny);
  input.addEventListener("lostpointercapture", commit);
  try { input.setPointerCapture(id); } catch { /* Untrusted events and older browsers use window listeners. */ }

  return () => {
    win.removeEventListener("pointermove", moved, true);
    win.removeEventListener("pointerup", commit, true);
    win.removeEventListener("pointercancel", commit, true);
    win.removeEventListener("keydown", escape, true);
    win.removeEventListener("blur", commitAny);
    win.removeEventListener("resize", commitAny);
    input.removeEventListener("lostpointercapture", commit);
    if (input.hasPointerCapture?.(id)) input.releasePointerCapture(id);
  };
}

/** Direct-DOM velocity stretch for the held liquid-glass slider capsule (0 React re-renders). */
export function createThumbStretch() {
  let prevX: number | null = null;
  let prevT = 0;
  let timer: number | null = null;
  const reset = (el: HTMLElement | null) => {
    if (timer !== null) { window.clearTimeout(timer); timer = null; }
    prevX = null;
    if (!el) return;
    el.style.setProperty("--thumb-sx", "1");
    el.style.setProperty("--thumb-sy", "1");
  };
  const sample = (el: HTMLElement | null, clientX: number) => {
    if (!el) return;
    const now = performance.now();
    if (prevX !== null) {
      const dt = Math.max(4, now - prevT);
      const speed = Math.min(1, Math.abs(clientX - prevX) / dt / 1.8);
      el.style.setProperty("--thumb-sx", (1 + speed * 0.16).toFixed(3));
      el.style.setProperty("--thumb-sy", (1 - speed * 0.08).toFixed(3));
    }
    prevX = clientX;
    prevT = now;
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(() => reset(el), 90);
  };
  return { sample, reset };
}
