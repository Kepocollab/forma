import { AVATAR_ZOOM_EVENT, bubbleScaleForZoom, readZoom } from "@/components/companion/trait/avatarZoom";
import { isNativeShell } from "@/components/companion/trait/traitBounds";
import { readActiveToastRects } from "@/desktop/companionOrigin";
import { computeCompanionSlotPos, type DesktopAvoidBox } from "@/desktop/desktopLayout";

const SIDE_HYSTERESIS_PX = 36;
const MICRO_DELTA_PX = 0.75;
const GLIDE_TRACK_MS = 620;

export interface FollowTraitOptions {
  docked?: boolean;
  trackMs?: number;
  avoidRect?: DesktopAvoidBox | null;
}

/**
 * Follows a dragged `.trait-body` via GPU `translate3d` without React re-renders.
 * Sleeps automatically once settled; wakes on `.trait-body`/glide style mutations, zoom, or resize.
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
  let trackUntil = opts?.trackMs && !reduced ? performance.now() + opts.trackMs : 0;
  const clearManagedWidth = () => {
    if (el.dataset.followW && el.style.width === el.dataset.followW) el.style.width = "";
    delete el.dataset.followW;
  };
  if (!managedWidth) clearManagedWidth();
  let raf = 0, last = "", lastTime = 0, ready = false, settling = false, stopped = false;
  let cx = 0, cy = 0, lastTx = 0, lastTy = 0, lastAnchorX = Number.NaN, lastAnchorY = Number.NaN;
  let lockedAbove: boolean | null = null;
  let cachedZoom = readZoom(), cachedH = el.offsetHeight || (window.innerWidth <= 639 ? 54 : 46), lastUsedH = cachedH;
  let watched: HTMLElement | null = null, watchedGlide: HTMLElement | null = null;
  const wake = () => { if (!stopped && !raf) raf = window.requestAnimationFrame(step); };
  const trackGlide = () => { if (!reduced) trackUntil = Math.max(trackUntil, performance.now() + GLIDE_TRACK_MS); wake(); };
  const onGlideTransition = (e: Event) => {
    if (e.target !== watchedGlide || (e as TransitionEvent).propertyName !== "transform") return;
    if (e.type === "transitionstart") trackGlide(); else wake();
  };
  const bodyMo = new MutationObserver((records) => {
    if (watchedGlide && records.some((rec) => rec.target === watchedGlide)) trackGlide(); else wake();
  });
  const detachGlide = () => {
    if (!watchedGlide) return;
    watchedGlide.removeEventListener("transitionstart", onGlideTransition);
    watchedGlide.removeEventListener("transitionend", onGlideTransition);
    watchedGlide = null;
  };
  const observeBody = (body: HTMLElement | null) => {
    if (!body) return;
    const glide = body.closest<HTMLElement>("[data-companion-glide]");
    if (body === watched && glide === watchedGlide) return;
    bodyMo.disconnect(); detachGlide();
    watched = body; watchedGlide = glide;
    bodyMo.observe(body, { attributes: true, attributeFilter: ["style"] });
    if (glide) {
      bodyMo.observe(glide, { attributes: true, attributeFilter: ["style"] });
      glide.addEventListener("transitionstart", onGlideTransition);
      glide.addEventListener("transitionend", onGlideTransition);
    }
  };
  const step = (now: number) => {
    raf = 0;
    if (stopped) return;
    const dt = lastTime ? Math.min(0.048, Math.max(0.001, (now - lastTime) / 1000)) : 0.016;
    lastTime = now;
    const body = watched && watched.isConnected ? watched : document.querySelector<HTMLElement>(selector);
    observeBody(body);
    let moving = now < trackUntil;
    if (body) {
      const r = body.getBoundingClientRect();
      if (r.left !== 0 || r.top !== 0) {
        const g = Math.round(gap * (0.45 + 0.55 * cachedZoom));
        const vw = window.innerWidth, vh = window.innerHeight;
        const orbR = Math.round((vw <= 639 ? 26 : 30) * cachedZoom);
        const sc = vw <= 639 ? 1 : bubbleScaleForZoom(cachedZoom);
        const visH = cachedH * sc, extraH = Math.max(0, visH - cachedH);
        const pos = computeCompanionSlotPos({ x: r.left, y: r.top }, { w: vw, h: vh }, width, cachedH, g, docked, avoidRect, orbR, sc);
        if (managedWidth || pos.width < width) {
          const nextW = `${pos.width}px`;
          if (el.style.width !== nextW) { el.style.width = nextW; el.dataset.followW = nextW; }
        } else if (el.dataset.followW) clearManagedWidth();
        const bottomPad = isNativeShell() ? 12 : 56;
        let above = pos.above, side = pos.side, slotY = pos.y;
        if (!managedWidth && (pos.side === "above" || pos.side === "below") && readActiveToastRects().length === 0) {
          if (lockedAbove === null) lockedAbove = pos.above;
          else if (lockedAbove !== pos.above) {
            const withinBand = lockedAbove ? r.top >= vh / 2 - SIDE_HYSTERESIS_PX : r.top <= vh / 2 + SIDE_HYSTERESIS_PX;
            const lockedFits = lockedAbove ? r.top - g - visH >= 12 : r.top + g + visH <= vh - bottomPad;
            if (withinBand && lockedFits) { above = lockedAbove; side = above ? "above" : "below"; slotY = above ? r.top - g : r.top + g; }
            else lockedAbove = pos.above;
          }
        } else if (pos.side === "above" || pos.side === "below") {
          lockedAbove = pos.above;
        }
        const tx = pos.x;
        const rawTy = above ? slotY - cachedH : slotY;
        const ty = managedWidth ? rawTy : (above ? Math.max(12 + extraH, rawTy) : Math.min(vh - visH - bottomPad, rawTy));
        const anchorDelta = Number.isFinite(lastAnchorX) ? Math.hypot(r.left - lastAnchorX, r.top - lastAnchorY) : 99;
        const heightOnly = ready && Math.abs(cachedH - lastUsedH) >= 0.5 && anchorDelta < 0.5;
        lastAnchorX = r.left; lastAnchorY = r.top; lastUsedH = cachedH;
        if (!ready || reduced) { cx = tx; cy = ty; lastTx = tx; lastTy = ty; ready = true; settling = false; }
        else if (heightOnly) { cy = ty; lastTy = ty; }
        else if (settling || Math.abs(tx - lastTx) >= MICRO_DELTA_PX || Math.abs(ty - lastTy) >= MICRO_DELTA_PX) {
          lastTx = tx; lastTy = ty; settling = true;
          const k = 1 - Math.exp(-dt * 16);
          cx += (tx - cx) * k; cy += (ty - cy) * k;
          if (Math.abs(tx - cx) < 0.25 && Math.abs(ty - cy) < 0.25) { cx = tx; cy = ty; settling = false; }
          else moving = true;
        }
        el.dataset.side = side;
        const next = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0) translate(-50%, 0)`;
        if (next !== last) { last = next; el.style.transform = next; }
      }
    }
    if (moving) raf = window.requestAnimationFrame(step); else lastTime = 0;
  };
  const ro = typeof ResizeObserver !== "undefined"
    ? new ResizeObserver((entries) => {
      const box = entries[0]?.borderBoxSize?.[0]?.blockSize ?? entries[0]?.contentRect.height ?? 0;
      cachedH = box > 0 ? Math.round(box) : (el.offsetHeight || cachedH);
      wake();
    })
    : null;
  ro?.observe(el);
  const onZoom = () => { cachedZoom = readZoom(); wake(); };
  window.addEventListener("resize", wake);
  window.addEventListener(AVATAR_ZOOM_EVENT, onZoom);
  wake();
  return () => {
    stopped = true; window.cancelAnimationFrame(raf);
    bodyMo.disconnect(); detachGlide(); ro?.disconnect();
    window.removeEventListener("resize", wake);
    window.removeEventListener(AVATAR_ZOOM_EVENT, onZoom);
    clearManagedWidth();
  };
}

export function followHomeTrait(root: HTMLElement | null): () => void {
  if (!root || typeof window === "undefined") return () => {};
  let raf = 0, last = "", lastX = 0, lastY = 0, stopped = false;
  let watched: HTMLElement | null = null, lastLq: HTMLElement | null = null, observedRo: HTMLElement | null = null;
  const wake = () => { if (!stopped && !raf) raf = window.requestAnimationFrame(step); };
  const mo = new MutationObserver(() => wake());
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => wake()) : null;
  const step = () => {
    raf = 0;
    if (stopped) return;
    const slot = root.querySelector<HTMLElement>('[data-testid="forma-companion-orb"]');
    const body = slot?.querySelector<HTMLElement>(".trait-body") ?? null;
    if (body && body !== watched) { mo.disconnect(); watched = body; mo.observe(body, { attributes: true, attributeFilter: ["style"] }); }
    const lq = root.querySelector<HTMLElement>(".forma-lq");
    if (lq && lq !== observedRo) { ro?.disconnect(); observedRo = lq; ro?.observe(lq); if (slot) ro?.observe(slot); }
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
  window.addEventListener("resize", wake);
  window.addEventListener(AVATAR_ZOOM_EVENT, wake);
  wake();
  return () => {
    stopped = true; window.cancelAnimationFrame(raf); mo.disconnect(); ro?.disconnect();
    window.removeEventListener("resize", wake);
    window.removeEventListener(AVATAR_ZOOM_EVENT, wake);
    const lq = root.querySelector<HTMLElement>(".forma-lq");
    if (lq) lq.style.transform = "";
  };
}
