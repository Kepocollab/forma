import { useEffect, useRef } from "react";

interface Props {
  /** Keeps a gentle ambient prism wave running during active loading/streaming. */
  active?: boolean;
  className?: string;
}

interface Pulse { x: number; y: number; born: number }

const PITCH = 16;
const BASE_CELL = 2.5;
const ACTIVATION_RADIUS = 170;
const PULSE_DURATION_MS = 680;
const PULSE_MAX_RADIUS = 290;

const PRISM_RGB: readonly [number, number, number][] = [
  [34, 211, 238],  // Electric Cyan #22D3EE
  [168, 85, 247],  // Luminous Violet #A855F7
  [251, 113, 133], // Magenta / Coral #FB7185
  [52, 211, 153],  // Signal Emerald #34D399
  [251, 191, 36],  // Solar Amber #FBBF24
];

function isDarkTheme(): boolean {
  const root = document.documentElement;
  return root.getAttribute("data-theme") === "dark" || root.classList.contains("dark");
}

function samplePrism(phase: number): [number, number, number] {
  const len = PRISM_RGB.length;
  const wrapped = ((phase % len) + len) % len;
  const idx = Math.floor(wrapped);
  const frac = wrapped - idx;
  const a = PRISM_RGB[idx]!;
  const b = PRISM_RGB[(idx + 1) % len]!;
  return [
    Math.round(a[0] + (b[0] - a[0]) * frac),
    Math.round(a[1] + (b[1] - a[1]) * frac),
    Math.round(a[2] + (b[2] - a[2]) * frac),
  ];
}

function fillPixel(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, radius: number) {
  if (typeof ctx.roundRect === "function") {
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, radius);
    ctx.fill();
  } else {
    ctx.fillRect(x, y, size, size);
  }
}

/**
 * High-DPI cursor-reactive RGB micro-pixel lattice backdrop.
 * Auto-sleeps rAF when pointer trail & pulses fully decay (0% idle CPU).
 */
export function RgbPixelBackdrop({ active = false, className = "" }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const reduceQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let width = 0, height = 0, cols = 0, rows = 0, dpr = 1;
    let energy = new Float32Array(0);
    let pointerSeen = false, tx = -9999, ty = -9999, px = -9999, py = -9999;
    let rafId = 0, lastTime = performance.now();
    const pulses: Pulse[] = [];

    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.ceil(width / PITCH) + 1;
      rows = Math.ceil(height / PITCH) + 1;
      energy = new Float32Array(cols * rows);
    };

    const drawStatic = () => {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = isDarkTheme() ? "rgba(203, 213, 225, 0.14)" : "rgba(15, 23, 42, 0.10)";
      const ox = ((width % PITCH) * 0.5) | 0;
      const oy = ((height % PITCH) * 0.5) | 0;
      for (let r = 0; r < rows; r++) {
        const y = oy + r * PITCH;
        for (let c = 0; c < cols; c++) fillPixel(ctx, ox + c * PITCH, y, BASE_CELL, 0.7);
      }
    };

    const renderFrame = (now: number) => {
      rafId = 0;
      if (reduceQuery.matches || document.hidden) { drawStatic(); return; }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const timeSec = now * 0.001;
      const dark = isDarkTheme();

      if (pointerSeen) {
        const follow = 1 - Math.exp(-dt * 20);
        px += (tx - px) * follow;
        py += (ty - py) * follow;
      }
      while (pulses.length > 0 && now - pulses[0]!.born > PULSE_DURATION_MS) pulses.shift();

      const ox = ((width % PITCH) * 0.5) | 0;
      const oy = ((height % PITCH) * 0.5) | 0;
      const decay = Math.exp(-dt * 4.4);
      const invR = 1 / ACTIVATION_RADIUS;

      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = dark ? "rgba(203, 213, 225, 0.14)" : "rgba(15, 23, 42, 0.10)";
      for (let r = 0; r < rows; r++) {
        const y = oy + r * PITCH;
        for (let c = 0; c < cols; c++) fillPixel(ctx, ox + c * PITCH, y, BASE_CELL, 0.7);
      }

      let hasMotion = active || pulses.length > 0 || (pointerSeen && Math.hypot(tx - px, ty - py) > 0.35);
      for (let r = 0; r < rows; r++) {
        const y = oy + r * PITCH;
        const rowOffset = r * cols;
        for (let c = 0; c < cols; c++) {
          const x = ox + c * PITCH;
          const idx = rowOffset + c;
          let e = energy[idx]! * decay;
          let core = 0;

          if (pointerSeen) {
            const dist = Math.hypot(x - px, y - py);
            if (dist < ACTIVATION_RADIUS) {
              const norm = 1 - dist * invR;
              const target = norm * norm * 0.96;
              if (target > e) e = target;
              if (dist < 46) core = (1 - dist / 46) ** 2;
            }
          }
          for (let p = 0; p < pulses.length; p++) {
            const pulse = pulses[p]!;
            const age = (now - pulse.born) / PULSE_DURATION_MS;
            const band = Math.abs(Math.hypot(x - pulse.x, y - pulse.y) - age * PULSE_MAX_RADIUS);
            if (band < 48) {
              const wave = (1 - band / 48) * (1 - age) * 0.95;
              if (wave > e) e = wave;
            }
          }
          if (active) {
            const sweep = Math.sin(c * 0.19 - timeSec * 1.9 + r * 0.12) * 0.5 + 0.5;
            const ambient = sweep * sweep * 0.34;
            if (ambient > e) e = ambient;
          }

          energy[idx] = e < 0.004 ? 0 : e;
          if (e < 0.015) continue;
          hasMotion = true;

          const [cr, cg, cb] = samplePrism(c * 0.21 + r * 0.16 + timeSec * 0.55);
          const mix = core * (dark ? 0.62 : 0.25);
          const rr = dark ? Math.round(cr + (255 - cr) * mix) : Math.max(0, Math.round(cr * 0.84));
          const gg = dark ? Math.round(cg + (255 - cg) * mix) : Math.max(0, Math.round(cg * 0.84));
          const bb = dark ? Math.round(cb + (255 - cb) * mix) : Math.max(0, Math.round(cb * 0.84));
          const alpha = Math.min(0.95, e * (dark ? 0.88 : 0.72) + core * 0.2);
          const size = BASE_CELL + e * 1.15 + core * 0.7;
          const shift = (size - BASE_CELL) * 0.5;

          ctx.fillStyle = `rgba(${rr},${gg},${bb},${alpha.toFixed(3)})`;
          fillPixel(ctx, x - shift, y - shift, size, 0.9);
        }
      }
      if (hasMotion) rafId = window.requestAnimationFrame(renderFrame);
    };

    const wake = () => {
      if (reduceQuery.matches || document.hidden || rafId) return;
      lastTime = performance.now();
      rafId = window.requestAnimationFrame(renderFrame);
    };
    const setPointer = (x: number, y: number) => {
      tx = x; ty = y;
      if (!pointerSeen) { px = tx; py = ty; pointerSeen = true; }
    };
    const onPointerMove = (e: PointerEvent) => { if (!reduceQuery.matches) { setPointer(e.clientX, e.clientY); wake(); } };
    const onPointerDown = (e: PointerEvent) => {
      if (reduceQuery.matches) return;
      setPointer(e.clientX, e.clientY);
      pulses.push({ x: e.clientX, y: e.clientY, born: performance.now() });
      wake();
    };
    const onPulseEvent = () => {
      if (reduceQuery.matches) return;
      pulses.push({ x: pointerSeen ? px : width * 0.5, y: pointerSeen ? py : height * 0.38, born: performance.now() });
      wake();
    };
    const onResize = () => {
      resize();
      if (reduceQuery.matches || document.hidden || (!active && !pointerSeen)) drawStatic();
      else wake();
    };
    const onVisibility = () => {
      if (document.hidden) { if (rafId) { window.cancelAnimationFrame(rafId); rafId = 0; } }
      else if (active || pulses.length > 0) wake();
      else drawStatic();
    };
    const themeObserver = new MutationObserver(() => { if (rafId === 0) drawStatic(); });

    resize();
    drawStatic();
    if (active && !reduceQuery.matches && !document.hidden) wake();

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("forma:rgb-pulse", onPulseEvent);
    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    reduceQuery.addEventListener("change", onResize);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("forma:rgb-pulse", onPulseEvent);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
      reduceQuery.removeEventListener("change", onResize);
      themeObserver.disconnect();
    };
  }, [active]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="rgb-pixel-backdrop"
      className={`pointer-events-none fixed inset-0 z-0 h-full w-full ${className}`.trim()}
    />
  );
}
