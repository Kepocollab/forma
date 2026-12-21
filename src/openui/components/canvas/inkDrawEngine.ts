/**
 * Pre-sampled 120 Hz calligraphic SVG stroke animator for `InkScene`, `ScatterPlot`, and `StepFlow`.
 * - Zero `getPointAtLength` calls inside `requestAnimationFrame` (samples once into a `Float32Array`).
 * - Incremental streaming draw queue: already-drawn strokes stay solid while newly streamed paths draw.
 * - `0%` rAF at rest; instant final state under `prefers-reduced-motion: reduce`.
 */
import { clampNum, prefersReducedMotion } from "./canvasKit";

interface StrokeJob {
  readonly key: string;
  readonly el: SVGPathElement;
  readonly len: number;
  readonly dur: number;
  readonly pts: Float32Array;
  readonly count: number;
}

export interface InkSceneAnimator {
  /** Syncs SVG `[data-ink-draw]` paths and `[data-ink-wash]` fills; animates only unseen paths unless `replay` is true. */
  readonly sync: (svg: SVGSVGElement | null, replay?: boolean) => void;
  /** Cancels any active rAF loop cleanly. */
  readonly cancel: () => void;
}

const easeOutCubic = (t: number): number => 1 - (1 - t) * (1 - t) * (1 - t);

function samplePathPoints(el: SVGPathElement, len: number): { pts: Float32Array; count: number } {
  const count = clampNum(Math.ceil(len / 10), 10, 56);
  const pts = new Float32Array(count * 2);
  const hasPoint = typeof el.getPointAtLength === "function";
  for (let i = 0; i < count; i += 1) {
    const dist = count > 1 ? (i / (count - 1)) * len : 0;
    try {
      const p = hasPoint ? el.getPointAtLength(dist) : { x: 0, y: 0 };
      pts[i * 2] = Number.isFinite(p.x) ? p.x : 0;
      pts[i * 2 + 1] = Number.isFinite(p.y) ? p.y : 0;
    } catch {
      pts[i * 2] = 0;
      pts[i * 2 + 1] = 0;
    }
  }
  return { pts, count };
}

function interpolateNib(pts: Float32Array, count: number, t: number): { x: number; y: number } {
  if (count <= 0) return { x: 0, y: 0 };
  if (count === 1) return { x: pts[0]!, y: pts[1]! };
  const f = clampNum(t, 0, 1) * (count - 1);
  const idx = Math.min(count - 2, Math.floor(f));
  const frac = f - idx;
  const x0 = pts[idx * 2]!, y0 = pts[idx * 2 + 1]!;
  const x1 = pts[(idx + 1) * 2]!, y1 = pts[(idx + 1) * 2 + 1]!;
  return { x: x0 + (x1 - x0) * frac, y: y0 + (y1 - y0) * frac };
}

/** Creates an isolated streaming stroke animator instance with zero global leaks. */
export function createInkSceneAnimator(): InkSceneAnimator {
  let completedByEl = new WeakMap<SVGPathElement, string>();
  let revealedWashes = new WeakSet<SVGElement>();
  const queue: StrokeJob[] = [];
  let activeJob: StrokeJob | null = null;
  let activeNib: SVGCircleElement | null = null;
  let rafId = 0;
  let running = false;
  let currentSvg: SVGSVGElement | null = null;

  const moveNib = (nib: SVGCircleElement | null, visible: boolean, x = 0, y = 0) => {
    if (!nib) return;
    nib.style.opacity = visible ? "1" : "0";
    if (visible) nib.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
  };

  const hideAllNibs = (svg: SVGSVGElement | null) => {
    moveNib(activeNib, false);
    activeNib = null;
    if (!svg) return;
    const all = typeof svg.querySelectorAll === "function" ? svg.querySelectorAll<SVGCircleElement>(".tc-ink-nib") : [];
    if (all.length > 0) {
      for (const n of all) moveNib(n, false);
    } else {
      moveNib(svg.querySelector<SVGCircleElement>(".tc-ink-nib"), false);
    }
  };

  const cancel = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    running = false;
    activeJob = null;
    queue.length = 0;
    hideAllNibs(currentSvg);
  };

  const hideUnrevealedWashes = (svg: SVGSVGElement | null, forceAll = false) => {
    if (!svg) return;
    const washes = svg.querySelectorAll<SVGElement>("[data-ink-wash]");
    for (const w of washes) {
      if (forceAll || !revealedWashes.has(w)) w.style.opacity = "0";
    }
  };

  const revealWashes = (svg: SVGSVGElement | null) => {
    if (!svg) return;
    const washes = svg.querySelectorAll<SVGElement>("[data-ink-wash]");
    for (const w of washes) {
      w.style.opacity = "1";
      revealedWashes.add(w);
    }
  };

  const runNext = () => {
    const svg = currentSvg;
    if (!svg || !svg.isConnected) {
      cancel();
      return;
    }
    const pending = queue.length;
    const job = queue.shift();
    if (!job) {
      activeJob = null;
      running = false;
      hideAllNibs(svg);
      revealWashes(svg);
      return;
    }
    if (!job.el.isConnected) {
      runNext();
      return;
    }
    activeJob = job;
    running = true;
    // Re-apply full hidden dash synchronously before frame 1 so replaced/resumed paths never flash solid.
    const dash = job.len.toFixed(1);
    job.el.style.strokeDasharray = dash;
    job.el.style.strokeDashoffset = dash;
    const dur = pending >= 3 ? Math.max(60, job.dur / (1 + Math.min(1.8, pending * 0.35))) : job.dur;
    const host = typeof job.el.closest === "function" ? job.el.closest("[data-ink-nib-host]") : null;
    const nibEl = host?.querySelector<SVGCircleElement>(".tc-ink-nib") ?? svg.querySelector<SVGCircleElement>(".tc-ink-nib");
    if (activeNib && activeNib !== nibEl) moveNib(activeNib, false);
    activeNib = nibEl;
    const t0 = performance.now();
    const first = interpolateNib(job.pts, job.count, 0);
    moveNib(nibEl, true, first.x, first.y);

    const tick = (now: number) => {
      rafId = 0;
      if (activeJob !== job) return;
      if (!svg.isConnected || !job.el.isConnected) {
        activeJob = null;
        runNext();
        return;
      }
      const raw = clampNum((now - t0) / dur, 0, 1);
      const eased = easeOutCubic(raw);
      job.el.style.strokeDashoffset = `${(job.len * (1 - eased)).toFixed(2)}`;
      const pt = interpolateNib(job.pts, job.count, eased);
      moveNib(nibEl, true, pt.x, pt.y);

      if (raw < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        job.el.style.strokeDasharray = "";
        job.el.style.strokeDashoffset = "";
        completedByEl.set(job.el, job.key);
        activeJob = null;
        runNext();
      }
    };
    rafId = requestAnimationFrame(tick);
  };

  const sync = (svg: SVGSVGElement | null, replay = false) => {
    currentSvg = svg;
    if (!svg) { cancel(); return; }
    const paths = Array.from(svg.querySelectorAll<SVGPathElement>("[data-ink-draw]"));

    if (prefersReducedMotion()) {
      cancel();
      for (let i = 0; i < paths.length; i += 1) {
        const el = paths[i]!;
        el.style.strokeDasharray = "";
        el.style.strokeDashoffset = "";
        completedByEl.set(el, el.dataset.inkKey || `p-${i}`);
      }
      hideAllNibs(svg);
      revealWashes(svg);
      return;
    }

    if (replay) {
      cancel();
      completedByEl = new WeakMap<SVGPathElement, string>();
      revealedWashes = new WeakSet<SVGElement>();
      hideUnrevealedWashes(svg, true);
    }

    for (let i = 0; i < paths.length; i += 1) {
      const el = paths[i]!;
      const key = el.dataset.inkKey || `p-${i}`;
      if (completedByEl.get(el) === key) continue;
      if (activeJob?.el === el && activeJob.key === key) continue;
      if (queue.some((q) => q.el === el && q.key === key)) continue;

      // Deduplicate/replace any stale queued or active job bound to this exact SVGPathElement.
      for (let q = queue.length - 1; q >= 0; q -= 1) {
        if (queue[q]!.el === el) queue.splice(q, 1);
      }
      let replacedActive = false;
      if (activeJob?.el === el) {
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        activeJob = null;
        running = false;
        replacedActive = true;
      }
      completedByEl.delete(el);

      let len = 120;
      try {
        len = typeof el.getTotalLength === "function" ? Math.max(18, el.getTotalLength()) : 120;
      } catch {
        len = 120;
      }
      const dash = len.toFixed(1);
      el.style.strokeDasharray = dash;
      el.style.strokeDashoffset = dash;
      const { pts, count } = samplePathPoints(el, len);
      const dur = clampNum(110 + len * 0.72, 130, 380);
      const nextJob: StrokeJob = { key, el, len, dur, pts, count };
      if (replacedActive) queue.unshift(nextJob);
      else queue.push(nextJob);
    }

    if (queue.length > 0 && !running) {
      hideUnrevealedWashes(svg);
      runNext();
    } else if (running) {
      hideUnrevealedWashes(svg);
    } else if (!running && queue.length === 0) {
      revealWashes(svg);
    }
  };

  return { sync, cancel };
}
