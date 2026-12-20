import { AVATAR_ZOOM_EVENT, readZoom } from "@/components/companion/trait/avatarZoom";
import { computeCompanionSlotPos, type DesktopAvoidBox } from "@/desktop/desktopLayout";

export interface FollowTraitOptions {
  docked?: boolean;
  trackMs?: number;
  avoidRect?: DesktopAvoidBox | null;
}

/**
 * Follows a dragged `.trait-body` via GPU `translate3d` without React re-renders.
 * Sleeps automatically once settled; wakes on `.trait-body` style mutations, zoom, or resize.
 */
export function followDesktopTrait(
  selector: string,
  el: HTMLElement | null,
  width: number,
  gap: number,
  opts?: FollowTraitOptions,
): () => void {
  if (!el || typeof window === "undefined") return () => {};
  const docked = Boolean(opts?.docked);
  const avoidRect = opts?.avoidRect ?? null;
  const managedWidth = docked || Boolean(avoidRect);
  const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const trackUntil = opts?.trackMs && !reduced ? performance.now() + opts.trackMs : 0;
  const clearManagedWidth = () => {
    if (el.dataset.followW && el.style.width === el.dataset.followW) el.style.width = "";
    delete el.dataset.followW;
  };
  if (!managedWidth) clearManagedWidth();
  let raf = 0, last = "", lastTime = 0, ready = false, stopped = false, cx = 0, cy = 0;
  let cachedZoom = readZoom(), cachedH = el.offsetHeight || (window.innerWidth <= 639 ? 54 : 46), watched: HTMLElement | null = null;
  const bodyMo = new MutationObserver(() => wake());
  const observeBody = (body: HTMLElement | null) => {
    if (!body || body === watched) return;
    bodyMo.disconnect(); watched = body;
    bodyMo.observe(body, { attributes: true, attributeFilter: ["style"] });
  };
  const step = (now: number) => {
    raf = 0;
    if (stopped) return;
    const dt = lastTime ? Math.min(0.048, Math.max(0.001, (now - lastTime) / 1000)) : 0.016;
    lastTime = now;
    const body = document.querySelector<HTMLElement>(selector);
    observeBody(body);
    let moving = now < trackUntil;
    if (body) {
      const r = body.getBoundingClientRect();
      if (r.left !== 0 || r.top !== 0) {
        const g = Math.round(gap * (0.45 + 0.55 * cachedZoom));
        const vw = window.innerWidth, vh = window.innerHeight;
        const orbR = Math.round((vw <= 639 ? 26 : 30) * cachedZoom);
        const pos = computeCompanionSlotPos({ x: r.left, y: r.top }, { w: vw, h: vh }, width, cachedH, g, docked, avoidRect, orbR);
        if (managedWidth) {
          const nextW = `${pos.width}px`;
          if (el.style.width !== nextW) { el.style.width = nextW; el.dataset.followW = nextW; }
        }
        const tx = pos.x;
        const rawTy = pos.above ? pos.y - cachedH : pos.y;
        const ty = managedWidth ? rawTy : (pos.above ? Math.max(12, rawTy) : Math.min(vh - cachedH - 56, rawTy));
        const side = pos.side;
        if (!ready || reduced) { cx = tx; cy = ty; ready = true; }
        else {
          const k = 1 - Math.exp(-dt * 16);
          cx += (tx - cx) * k; cy += (ty - cy) * k;
          if (Math.abs(tx - cx) < 0.25 && Math.abs(ty - cy) < 0.25) { cx = tx; cy = ty; }
          else moving = true;
        }
        el.dataset.side = side;
        const next = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0) translate(-50%, 0)`;
        if (next !== last) { last = next; el.style.transform = next; }
      }
    }
    if (moving) raf = window.requestAnimationFrame(step); else lastTime = 0;
  };
  const wake = () => { if (!stopped && !raf) raf = window.requestAnimationFrame(step); };
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => { cachedH = el.offsetHeight || cachedH; wake(); }) : null;
  ro?.observe(el);
  const onZoom = () => { cachedZoom = readZoom(); wake(); };
  window.addEventListener("resize", wake);
  window.addEventListener(AVATAR_ZOOM_EVENT, onZoom);
  window.addEventListener("pointermove", wake, { passive: true });
  wake();
  return () => {
    stopped = true; window.cancelAnimationFrame(raf);
    bodyMo.disconnect(); ro?.disconnect();
    window.removeEventListener("resize", wake);
    window.removeEventListener(AVATAR_ZOOM_EVENT, onZoom);
    window.removeEventListener("pointermove", wake);
    if (managedWidth) clearManagedWidth();
  };
}

export function followHomeTrait(root: HTMLElement | null): () => void {
  if (!root || typeof window === "undefined") return () => {};
  let raf = 0, last = "", lastX = 0, lastY = 0, stopped = false, watched: HTMLElement | null = null, lastLq: HTMLElement | null = null;
  const mo = new MutationObserver(() => wake());
  const step = () => {
    raf = 0;
    if (stopped) return;
    const slot = root.querySelector<HTMLElement>('[data-testid="forma-companion-orb"]');
    const body = slot?.querySelector<HTMLElement>(".trait-body") ?? null;
    if (body && body !== watched) { mo.disconnect(); watched = body; mo.observe(body, { attributes: true, attributeFilter: ["style"] }); }
    const lq = root.querySelector<HTMLElement>(".forma-lq");
    if (slot && body && lq) {
      if (lq !== lastLq) { lastLq = lq; lastX = 0; lastY = 0; last = ""; }
      const sr = slot.getBoundingClientRect(), br = body.getBoundingClientRect(), lr = lq.getBoundingClientRect();
      const dx = br.left - (sr.left + sr.width / 2), dy = br.top - (sr.top + sr.height / 2);
      const minX = 12 - (lr.left - lastX), maxX = window.innerWidth - 12 - (lr.right - lastX);
      const minY = 12 - (lr.top - lastY), maxY = window.innerHeight - 12 - (lr.bottom - lastY);
      let rx = 0, ry = 0;
      if (Math.hypot(dx, dy) > 0.4) {
        const cx = minX <= maxX ? Math.min(maxX, Math.max(minX, dx)) : (minX + maxX) / 2;
        const cy = minY <= maxY ? Math.min(maxY, Math.max(minY, dy)) : (minY + maxY) / 2;
        if (Math.hypot(cx, cy) > 0.4) { rx = Math.round(cx * 10) / 10; ry = Math.round(cy * 10) / 10; }
      }
      const next = rx !== 0 || ry !== 0 ? `translate3d(${rx.toFixed(1)}px, ${ry.toFixed(1)}px, 0)` : "";
      if (next !== last) { last = next; lastX = rx; lastY = ry; lq.style.transform = next; }
    }
  };
  const wake = () => { if (!stopped && !raf) raf = window.requestAnimationFrame(step); };
  window.addEventListener("pointermove", wake, { passive: true });
  window.addEventListener("resize", wake);
  wake();
  return () => {
    stopped = true; window.cancelAnimationFrame(raf); mo.disconnect();
    window.removeEventListener("pointermove", wake);
    window.removeEventListener("resize", wake);
    const lq = root.querySelector<HTMLElement>(".forma-lq");
    if (lq) lq.style.transform = "";
  };
}
