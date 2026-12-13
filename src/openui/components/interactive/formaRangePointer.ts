type Finish = (result: "release" | "cancel") => void;

/** Capture one physical pointer. A second contact cancels; it never takes over the value. */
export function watchRangePointer(input: HTMLInputElement, start: PointerEvent, move: (event: PointerEvent) => void, finish: Finish): () => void {
  const win = input.ownerDocument.defaultView;
  if (!win) return () => undefined;
  const id = start.pointerId;
  const moved = (event: PointerEvent) => { if (event.pointerId === id) move(event); };
  const released = (event: PointerEvent) => { if (event.pointerId === id) finish("release"); };
  const canceled = (event: PointerEvent) => {
    if (event.pointerId !== id) return;
    // Native pinch can retire the primary pointer before the second pointerdown reaches the input.
    if (start.pointerType === "touch" && event.type === "pointercancel") blockTouchGroup(win, [id]);
    finish("cancel");
  };
  const second = (event: PointerEvent) => {
    if (start.pointerType !== "touch" || event.pointerType !== "touch" || event.pointerId === id) return;
    blockTouchGroup(win, [id, event.pointerId]);
    event.preventDefault();
    finish("cancel");
  };
  const grouped = (event: TouchEvent) => {
    if (start.pointerType !== "touch" || event.touches.length < 2) return;
    blockTouchGroup(win, [id]);
    finish("cancel");
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    finish("cancel");
  };
  const invalid = () => finish("cancel");

  win.addEventListener("pointermove", moved, true);
  win.addEventListener("pointerup", released, true);
  win.addEventListener("pointercancel", canceled, true);
  win.addEventListener("pointerdown", second, true);
  win.addEventListener("touchstart", grouped, { capture: true, passive: true });
  win.addEventListener("keydown", escape, true);
  win.addEventListener("blur", invalid);
  win.addEventListener("resize", invalid);
  input.addEventListener("lostpointercapture", canceled);
  try { input.setPointerCapture(start.pointerId); } catch { /* Untrusted events and older browsers use window listeners. */ }
  return () => {
    win.removeEventListener("pointermove", moved, true);
    win.removeEventListener("pointerup", released, true);
    win.removeEventListener("pointercancel", canceled, true);
    win.removeEventListener("pointerdown", second, true);
    win.removeEventListener("touchstart", grouped, true);
    win.removeEventListener("keydown", escape, true);
    win.removeEventListener("blur", invalid);
    win.removeEventListener("resize", invalid);
    input.removeEventListener("lostpointercapture", canceled);
    if (input.hasPointerCapture?.(id)) input.releasePointerCapture(id);
  };
}


const touchBlocks = new WeakMap<Window, { collect: (id: number) => void }>();

export function rangeTouchBlocked(input: HTMLInputElement): boolean {
  const owner = input.ownerDocument.defaultView;
  return Boolean(owner && touchBlocks.has(owner));
}

/** A canceled two-finger group must not bounce back into the native input on its final release. */
function blockTouchGroup(win: Window, ids: number[]) {
  const existing = touchBlocks.get(win);
  if (existing) { ids.forEach(id => existing.collect(id)); return; }
  const down = new Set(ids);
  let sawTouchEvent = false;
  let timer: number | undefined;
  const clearTimer = () => {
    if (timer !== undefined) win.clearTimeout(timer);
    timer = undefined;
  };
  const collect = (id: number) => { down.add(id); clearTimer(); };
  const allowAfterDispatch = () => {
    clearTimer();
    timer = win.setTimeout(clear, 0);
  };
  const added = (event: PointerEvent) => { if (event.pointerType === "touch") collect(event.pointerId); };
  const removed = (event: PointerEvent) => {
    if (event.pointerType !== "touch") return;
    down.delete(event.pointerId);
    if (down.size === 0 && !sawTouchEvent) allowAfterDispatch();
  };
  const contacts = (event: TouchEvent) => {
    sawTouchEvent = true;
    if (event.touches.length) clearTimer();
    else allowAfterDispatch();
  };
  const clear = () => {
    touchBlocks.delete(win);
    clearTimer();
    win.removeEventListener("pointerdown", added, true);
    win.removeEventListener("pointerup", removed, true);
    win.removeEventListener("pointercancel", removed, true);
    win.removeEventListener("touchstart", contacts, true);
    win.removeEventListener("touchend", contacts, true);
    win.removeEventListener("touchcancel", contacts, true);
    win.removeEventListener("blur", clear);
  };
  touchBlocks.set(win, { collect });
  win.addEventListener("pointerdown", added, true);
  win.addEventListener("pointerup", removed, true);
  win.addEventListener("pointercancel", removed, true);
  win.addEventListener("touchstart", contacts, { capture: true, passive: true });
  win.addEventListener("touchend", contacts, { capture: true, passive: true });
  win.addEventListener("touchcancel", contacts, { capture: true, passive: true });
  win.addEventListener("blur", clear);
}

