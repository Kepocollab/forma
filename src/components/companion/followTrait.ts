/**
 * Follows a dragged `.trait-body` at 120 Hz via direct GPU `translate3d`
 * without triggering React re-renders. Active only while a bubble/chat is open.
 */
export function followDesktopTrait(
  selector: string,
  el: HTMLElement | null,
  width: number,
  gap: number,
): () => void {
  if (!el || typeof window === "undefined") return () => {};
  let raf = 0;
  let last = "";
  const step = () => {
    const body = document.querySelector<HTMLElement>(selector);
    if (body) {
      const r = body.getBoundingClientRect();
      if (r.left !== 0 || r.top !== 0) {
        const z = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--trait-zoom")) || 1;
        const g = Math.round(gap * (0.45 + 0.55 * z));
        const vw = window.innerWidth, vh = window.innerHeight;
        const half = Math.min(width, Math.max(0, vw - 24)) / 2;
        const minX = half + 12, maxX = Math.max(minX, vw - half - 12);
        const x = Math.min(Math.max(r.left, minX), maxX);
        const above = r.top > vh / 2;
        const y = above ? r.top - g : r.top + g;
        el.dataset.side = above ? "above" : "below";
        const next = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, ${above ? "-100%" : "0"})`;
        if (next !== last) { last = next; el.style.transform = next; }
      }
    }
    raf = window.requestAnimationFrame(step);
  };
  raf = window.requestAnimationFrame(step);
  return () => { window.cancelAnimationFrame(raf); };
}

export function followHomeTrait(root: HTMLElement | null): () => void {
  if (!root || typeof window === "undefined") return () => {};
  let raf = 0;
  let last = "";
  const step = () => {
    const slot = root.querySelector<HTMLElement>('[data-testid="forma-companion-orb"]');
    const body = slot?.querySelector<HTMLElement>(".trait-body");
    const lq = root.querySelector<HTMLElement>(".forma-lq");
    if (slot && body && lq) {
      const sr = slot.getBoundingClientRect();
      const br = body.getBoundingClientRect();
      const dx = br.left - (sr.left + sr.width / 2);
      const dy = br.top - (sr.top + sr.height / 2);
      const next = Math.hypot(dx, dy) > 0.4 ? `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)` : "";
      if (next !== last) { last = next; lq.style.transform = next; }
    }
    raf = window.requestAnimationFrame(step);
  };
  raf = window.requestAnimationFrame(step);
  return () => {
    window.cancelAnimationFrame(raf);
    const lq = root.querySelector<HTMLElement>(".forma-lq");
    if (lq) lq.style.transform = "";
  };
}
