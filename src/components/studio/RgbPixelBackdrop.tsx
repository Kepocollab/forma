import { useEffect, useRef } from "react";

interface Props {
  /** Boosts ambient prism wave energy during active loading/streaming. */
  active?: boolean;
  className?: string;
}

interface Pulse { x: number; y: number; born: number }

const PITCH = 16;
const BASE_CELL = 2.0;
const CREST_ADD = 3.2; // 2.0px resting -> 5.2px at wave crest
const INJECT_RADIUS = 96;
const PULSE_DURATION_MS = 760;
const PULSE_MAX_RADIUS = 320;
const SPREAD = 210;
const RESTORE = 2.8;
const DAMP = 2.85;

const PRISM_RGB: readonly [number, number, number][] = [
  [34, 211, 238],  // Electric Cyan #22D3EE
  [168, 85, 247],  // Luminous Violet #A855F7
  [251, 113, 133], // Vivid Coral #FB7185
  [52, 211, 153],  // Signal Emerald #34D399
  [251, 191, 36],  // Solar Amber #FBBF24
];

function isDarkTheme(): boolean {
  const root = document.documentElement;
  return root.getAttribute("data-theme") === "dark" || root.classList.contains("dark");
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function samplePrism(phase: number): [number, number, number] {
  const len = PRISM_RGB.length;
  const wrapped = ((phase % len) + len) % len;
  const idx = Math.floor(wrapped);
  const frac = wrapped - idx;
  const a = PRISM_RGB[idx]!, b = PRISM_RGB[(idx + 1) % len]!;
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
 * High-DPI 2D spring-wave RGB pixel lattice backdrop.
 * Pointer movement injects directional momentum into a propagating height/velocity
 * field with depth parallax and layered crest glow; pauses cleanly when hidden.
 */
export function RgbPixelBackdrop({ active = false, className = "" }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const reduceQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let width = 0, height = 0, cols = 0, rows = 0, dpr = 1;
    let waveH = new Float32Array(0), waveV = new Float32Array(0);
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
      cols = Math.ceil(width / PITCH) + 2;
      rows = Math.ceil(height / PITCH) + 2;
      waveH = new Float32Array(cols * rows);
      waveV = new Float32Array(cols * rows);
    };

    const drawStatic = () => {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = isDarkTheme() ? "rgba(255, 255, 255, 0.11)" : "rgba(15, 23, 42, 0.08)";
      const ox = ((width % PITCH) * 0.5) | 0, oy = ((height % PITCH) * 0.5) | 0;
      for (let r = 0; r < rows - 1; r++) {
        const y = oy + r * PITCH;
        for (let c = 0; c < cols - 1; c++) fillPixel(ctx, ox + c * PITCH, y, BASE_CELL, 0.7);
      }
    };

    const injectAt = (cx: number, cy: number, dx: number, dy: number, strength: number, radius: number) => {
      const ox = ((width % PITCH) * 0.5) | 0, oy = ((height % PITCH) * 0.5) | 0;
      const cMin = Math.max(1, Math.floor((cx - radius - ox) / PITCH));
      const cMax = Math.min(cols - 2, Math.ceil((cx + radius - ox) / PITCH));
      const rMin = Math.max(1, Math.floor((cy - radius - oy) / PITCH));
      const rMax = Math.min(rows - 2, Math.ceil((cy + radius - oy) / PITCH));
      const speed = Math.hypot(dx, dy);
      for (let r = rMin; r <= rMax; r++) {
        const y = oy + r * PITCH, row = r * cols;
        for (let c = cMin; c <= cMax; c++) {
          const rx = ox + c * PITCH - cx, ry = y - cy, dist = Math.hypot(rx, ry);
          if (dist >= radius) continue;
          const norm = 1 - dist / radius, falloff = norm * norm;
          const along = speed > 0.2 ? (dx * rx + dy * ry) / (dist * speed + 1) : 0;
          const idx = row + c;
          waveV[idx] = clamp(waveV[idx]! + falloff * strength * (1 + 0.42 * along), -16, 16);
          waveH[idx] = clamp(waveH[idx]! + falloff * strength * 0.032, -1.5, 2.0);
        }
      }
    };

    const stepPhysics = (dt: number) => {
      const subSteps = dt > 0.018 ? 2 : 1, sdt = dt / subSteps;
      for (let s = 0; s < subSteps; s++) {
        for (let r = 1; r < rows - 1; r++) {
          const row = r * cols;
          for (let c = 1; c < cols - 1; c++) {
            const i = row + c, h = waveH[i]!;
            const lap = (waveH[i - 1]! + waveH[i + 1]! + waveH[i - cols]! + waveH[i + cols]!) * 0.25 - h;
            waveV[i] = clamp(waveV[i]! + (SPREAD * lap - RESTORE * h - DAMP * waveV[i]!) * sdt, -16, 16);
          }
        }
        for (let i = 0; i < waveH.length; i++) {
          let h = clamp(waveH[i]! + waveV[i]! * sdt, -1.5, 2.0);
          if (Math.abs(h) < 0.0004 && Math.abs(waveV[i]!) < 0.002) { h = 0; waveV[i] = 0; }
          waveH[i] = h;
        }
      }
    };

    const renderFrame = (now: number) => {
      rafId = 0;
      if (reduceQuery.matches || document.hidden) { drawStatic(); return; }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const timeSec = now * 0.001, dark = isDarkTheme();

      if (pointerSeen) {
        const follow = 1 - Math.exp(-dt * 24);
        const nx = px + (tx - px) * follow, ny = py + (ty - py) * follow;
        const dx = nx - px, dy = ny - py, stepDist = Math.hypot(dx, dy);
        if (stepDist > 0.25) injectAt(nx, ny, dx, dy, Math.min(9.5, stepDist * 0.42), INJECT_RADIUS);
        px = nx; py = ny;
      }

      while (pulses.length > 0 && now - pulses[0]!.born > PULSE_DURATION_MS) pulses.shift();
      stepPhysics(dt);

      const ox = ((width % PITCH) * 0.5) | 0, oy = ((height % PITCH) * 0.5) | 0;
      const halfW = width * 0.5, halfH = height * 0.5;
      const baseFill = dark ? "rgba(255, 255, 255, 0.11)" : "rgba(15, 23, 42, 0.08)";
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = baseFill;

      for (let r = 0; r < rows - 1; r++) {
        const y = oy + r * PITCH, rowOffset = r * cols;
        for (let c = 0; c < cols - 1; c++) {
          const x = ox + c * PITCH, idx = rowOffset + c, h = waveH[idx]!;
          const swellA = Math.sin(c * 0.13 + r * 0.08 - timeSec * 0.48);
          const swellB = Math.cos(c * 0.07 - r * 0.12 + timeSec * 0.34);
          const ambient = Math.pow(Math.max(0, (swellA * 0.55 + swellB * 0.45) * 0.5 + 0.5), 2.3) * (active ? 0.34 : 0.15);

          let pulseWave = 0;
          for (let p = 0; p < pulses.length; p++) {
            const pulse = pulses[p]!, age = (now - pulse.born) / PULSE_DURATION_MS;
            const band = Math.abs(Math.hypot(x - pulse.x, y - pulse.y) - age * PULSE_MAX_RADIUS);
            if (band < 54) pulseWave = Math.max(pulseWave, (1 - band / 54) * (1 - age) * 0.92);
          }

          let hoverGlow = 0;
          if (pointerSeen) {
            const dist = Math.hypot(x - px, y - py);
            if (dist < 110) hoverGlow = Math.pow(1 - dist / 110, 2.2) * 0.48;
          }

          const energy = clamp(Math.max(ambient, Math.max(0, h) * 0.92 + Math.abs(h) * 0.22, pulseWave, hoverGlow), 0, 1.25);
          if (energy < 0.045) { fillPixel(ctx, x, y, BASE_CELL, 0.7); continue; }

          const gx = c > 0 && c < cols - 1 ? waveH[idx + 1]! - waveH[idx - 1]! : 0;
          const gy = r > 0 && r < rows - 1 ? waveH[idx + cols]! - waveH[idx - cols]! : 0;
          const crest = clamp(energy, 0, 1), lift = Math.max(0, h) * 2.8 + crest * 1.1;
          const size = BASE_CELL + crest * CREST_ADD, shift = (size - BASE_CELL) * 0.5;
          const drawX = x - shift - gx * 3.4 + (x - halfW) * lift * 0.0045;
          const drawY = y - shift - gy * 3.4 - lift + (y - halfH) * lift * 0.0045;

          const [cr, cg, cb] = samplePrism(c * 0.16 + r * 0.12 + h * 0.85 + timeSec * 0.42);
          const mix = clamp((energy - 0.55) * 1.4, 0, 1) * (dark ? 0.55 : 0.22);
          const rr = dark ? Math.round(cr + (255 - cr) * mix) : Math.max(0, Math.round(cr * 0.72));
          const gg = dark ? Math.round(cg + (255 - cg) * mix) : Math.max(0, Math.round(cg * 0.72));
          const bb = dark ? Math.round(cb + (255 - cb) * mix) : Math.max(0, Math.round(cb * 0.72));
          const alpha = clamp(0.14 + crest * (dark ? 0.82 : 0.36), 0, 0.96);

          if (crest > 0.26) {
            ctx.fillStyle = `rgba(${rr},${gg},${bb},${(crest * (dark ? 0.2 : 0.04)).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(drawX + size * 0.5, drawY + size * 0.5, size * 1.85, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.fillStyle = `rgba(${rr},${gg},${bb},${alpha.toFixed(3)})`;
          fillPixel(ctx, drawX, drawY, size, Math.min(1.8, size * 0.32));
          ctx.fillStyle = baseFill;
        }
      }
      rafId = window.requestAnimationFrame(renderFrame);
    };

    const wake = () => { if (!reduceQuery.matches && !document.hidden && !rafId) { lastTime = performance.now(); rafId = window.requestAnimationFrame(renderFrame); } };
    const setPointer = (x: number, y: number) => { tx = x; ty = y; if (!pointerSeen) { px = tx; py = ty; pointerSeen = true; } };
    const onPointerMove = (e: PointerEvent) => { if (!reduceQuery.matches) { setPointer(e.clientX, e.clientY); wake(); } };
    const onPointerDown = (e: PointerEvent) => {
      if (reduceQuery.matches) return;
      setPointer(e.clientX, e.clientY);
      injectAt(e.clientX, e.clientY, 0, 0, 12.5, 118);
      pulses.push({ x: e.clientX, y: e.clientY, born: performance.now() });
      wake();
    };
    const onPulseEvent = () => {
      if (reduceQuery.matches) return;
      const cx = pointerSeen ? px : width * 0.5, cy = pointerSeen ? py : height * 0.38;
      injectAt(cx, cy, 0, 0, 12.5, 130);
      pulses.push({ x: cx, y: cy, born: performance.now() });
      wake();
    };
    const onResize = () => { resize(); if (reduceQuery.matches || document.hidden) drawStatic(); else wake(); };
    const onVisibility = () => { if (document.hidden) { if (rafId) { window.cancelAnimationFrame(rafId); rafId = 0; } } else wake(); };
    const themeObserver = new MutationObserver(() => { if (rafId === 0) drawStatic(); });

    resize();
    if (!reduceQuery.matches && !document.hidden) {
      const originX = width >= 640 ? width * 0.68 : width * 0.5;
      const originY = height * 0.44;
      injectAt(originX, originY, 0, 0, 8.2, 168);
      pulses.push({ x: originX, y: originY, born: performance.now() });
    }
    if (reduceQuery.matches || document.hidden) drawStatic(); else wake();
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
