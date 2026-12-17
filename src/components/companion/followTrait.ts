import { AVATAR_ZOOM_EVENT, readZoom } from "@/components/companion/trait/avatarZoom";

/**
 * Follows a dragged `.trait-body` via GPU `translate3d` without React re-renders.
 * Sleeps automatically once settled; wakes on `.trait-body` style mutations, zoom, or resize.
 */
export function followDesktopTrait(selector: string, el: HTMLElement | null, width: number, gap: number): () => void {
  if (!el || typeof window === "undefined") return () => {};
  const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let raf = 0, last = "", lastTime = 0, ready = false, stopped = false, cx = 0, cy = 0;
  let sideAbove: boolean | null = null, cachedZoom = readZoom(), cachedH = el.offsetHeight || 56, watched: HTMLElement | null = null;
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
    let moving = false;
    if (body) {
      const r = body.getBoundingClientRect();
      if (r.left !== 0 || r.top !== 0) {
        const g = Math.round(gap * (0.45 + 0.55 * cachedZoom));
        const vw = window.innerWidth, vh = window.innerHeight;
        const half = Math.min(width, Math.max(0, vw - 24)) / 2;
        const minX = half + 12, maxX = Math.max(minX, vw - half - 12);
        const tx = Math.min(Math.max(r.left, minX), maxX);
        if (sideAbove === null) sideAbove = r.top > vh / 2;
        else if (sideAbove && r.top < vh / 2 - 24) sideAbove = false;
        else if (!sideAbove && r.top > vh / 2 + 24) sideAbove = true;
        const ty = sideAbove ? Math.max(12, r.top - g - cachedH) : Math.min(vh - cachedH - 56, r.top + g);
        if (!ready || reduced) { cx = tx; cy = ty; ready = true; }
        else {
          const k = 1 - Math.exp(-dt * 16);
          cx += (tx - cx) * k; cy += (ty - cy) * k;
          if (Math.abs(tx - cx) < 0.25 && Math.abs(ty - cy) < 0.25) { cx = tx; cy = ty; }
          else moving = true;
        }
        el.dataset.side = sideAbove ? "above" : "below";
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
  };
}

export function followHomeTrait(root: HTMLElement | null): () => void {
  if (!root || typeof window === "undefined") return () => {};
  let raf = 0, last = "", stopped = false, watched: HTMLElement | null = null;
  const mo = new MutationObserver(() => wake());
  const step = () => {
    raf = 0;
    if (stopped) return;
    const slot = root.querySelector<HTMLElement>('[data-testid="forma-companion-orb"]');
    const body = slot?.querySelector<HTMLElement>(".trait-body") ?? null;
    if (body && body !== watched) { mo.disconnect(); watched = body; mo.observe(body, { attributes: true, attributeFilter: ["style"] }); }
    const lq = root.querySelector<HTMLElement>(".forma-lq");
    if (slot && body && lq) {
      const sr = slot.getBoundingClientRect(), br = body.getBoundingClientRect();
      const dx = br.left - (sr.left + sr.width / 2), dy = br.top - (sr.top + sr.height / 2);
      const next = Math.hypot(dx, dy) > 0.4 ? `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)` : "";
      if (next !== last) { last = next; lq.style.transform = next; }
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
