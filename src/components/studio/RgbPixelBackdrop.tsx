import { useEffect, useRef } from "react";

interface Props {
  /** Boosts ambient prism wave energy during active loading/streaming. */
  active?: boolean;
  className?: string;
}

interface Pulse { x: number; y: number; born: number }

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
  const idx = wrapped | 0;
  const frac = wrapped - idx;
  const a = PRISM_RGB[idx]!, b = PRISM_RGB[(idx + 1) % len]!;
  return [
    (a[0] + (b[0] - a[0]) * frac + 0.5) | 0,
    (a[1] + (b[1] - a[1]) * frac + 0.5) | 0,
    (a[2] + (b[2] - a[2]) * frac + 0.5) | 0,
  ];
}

function fillPixel(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  if (size > 3.2 && typeof ctx.roundRect === "function") {
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, Math.min(1.8, size * 0.32));
    ctx.fill();
  } else {
    ctx.fillRect(x, y, size, size);
  }
}

/**
 * Adaptive spring-wave RGB pixel lattice backdrop.
 * Blits a cached base dot grid, skips physics when idle, culls sqrt via squared distances,
 * and scales cadence between 60 fps (interactive/active) and 24 fps (calm ambient).
 */
export function RgbPixelBackdrop({ active = false, className = "" }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    const baseCanvas = document.createElement("canvas");
    const baseCtx = baseCanvas.getContext("2d");
    if (!canvas || !ctx || !baseCtx) return;

    const reduceQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let width = 0, height = 0, cols = 0, rows = 0, pitch = 18, dpr = 1;
    let dark = isDarkTheme();
    let waveH = new Float32Array(0), waveV = new Float32Array(0);
    let hasWaveEnergy = false;
    let pointerSeen = false, tx = -9999, ty = -9999, px = -9999, py = -9999;
    let lastPointerMs = -1e9, rafId = 0, lastPaint = performance.now() - 50;
    const pulses: Pulse[] = [];

    const paintBase = () => {
      dark = isDarkTheme();
      baseCtx.clearRect(0, 0, width, height);
      baseCtx.fillStyle = dark ? "rgba(255, 255, 255, 0.11)" : "rgba(15, 23, 42, 0.08)";
      const ox = ((width % pitch) * 0.5) | 0, oy = ((height % pitch) * 0.5) | 0;
      baseCtx.beginPath();
      for (let r = 0; r < rows - 1; r++) {
        const y = oy + r * pitch;
        for (let c = 0; c < cols - 1; c++) baseCtx.rect(ox + c * pitch, y, BASE_CELL, BASE_CELL);
      }
      baseCtx.fill();
    };

    const drawStatic = () => {
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(baseCanvas, 0, 0, width, height);
    };

    const resize = () => {
      dpr = Math.min(1.5, window.devicePixelRatio || 1);
      width = window.innerWidth; height = window.innerHeight;
      pitch = width * height > 2_000_000 ? 22 : 18;
      const bw = Math.max(1, Math.round(width * dpr)), bh = Math.max(1, Math.round(height * dpr));
      canvas.width = bw; canvas.height = bh; baseCanvas.width = bw; baseCanvas.height = bh;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); baseCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.ceil(width / pitch) + 2; rows = Math.ceil(height / pitch) + 2;
      waveH = new Float32Array(cols * rows); waveV = new Float32Array(cols * rows);
      hasWaveEnergy = false; paintBase();
    };

    const injectAt = (cx: number, cy: number, dx: number, dy: number, strength: number, radius: number) => {
      const ox = ((width % pitch) * 0.5) | 0, oy = ((height % pitch) * 0.5) | 0;
      const cMin = Math.max(1, Math.floor((cx - radius - ox) / pitch));
      const cMax = Math.min(cols - 2, Math.ceil((cx + radius - ox) / pitch));
      const rMin = Math.max(1, Math.floor((cy - radius - oy) / pitch));
      const rMax = Math.min(rows - 2, Math.ceil((cy + radius - oy) / pitch));
      const r2 = radius * radius, speed = Math.hypot(dx, dy);
      for (let r = rMin; r <= rMax; r++) {
        const y = oy + r * pitch, row = r * cols;
        for (let c = cMin; c <= cMax; c++) {
          const rx = ox + c * pitch - cx, ry = y - cy, d2 = rx * rx + ry * ry;
          if (d2 >= r2) continue;
          const dist = Math.sqrt(d2), norm = 1 - dist / radius, falloff = norm * norm;
          const along = speed > 0.2 ? (dx * rx + dy * ry) / (dist * speed + 1) : 0;
          const idx = row + c;
          waveV[idx] = clamp(waveV[idx]! + falloff * strength * (1 + 0.42 * along), -16, 16);
          waveH[idx] = clamp(waveH[idx]! + falloff * strength * 0.032, -1.5, 2.0);
        }
      }
      hasWaveEnergy = true;
    };

    const stepPhysics = (dt: number) => {
      if (!hasWaveEnergy) return;
      const subSteps = dt > 0.025 ? 2 : 1, sdt = dt / subSteps;
      let maxEnergy = 0;
      for (let s = 0; s < subSteps; s++) {
        for (let r = 1; r < rows - 1; r++) {
          const row = r * cols;
          for (let c = 1; c < cols - 1; c++) {
            const i = row + c, h = waveH[i]!;
            const lap = (waveH[i - 1]! + waveH[i + 1]! + waveH[i - cols]! + waveH[i + cols]!) * 0.25 - h;
            waveV[i] = clamp(waveV[i]! + (SPREAD * lap - RESTORE * h - DAMP * waveV[i]!) * sdt, -16, 16);
          }
        }
        maxEnergy = 0;
        for (let i = 0; i < waveH.length; i++) {
          let h = clamp(waveH[i]! + waveV[i]! * sdt, -1.5, 2.0);
          const vAbs = Math.abs(waveV[i]!), hAbs = Math.abs(h);
          if (hAbs < 0.0004 && vAbs < 0.002) { h = 0; waveV[i] = 0; }
          else { const e = hAbs + vAbs * 0.2; if (e > maxEnergy) maxEnergy = e; }
          waveH[i] = h;
        }
      }
      hasWaveEnergy = maxEnergy >= 0.001;
    };

    const renderFrame = (now: number) => {
      rafId = 0;
      if (reduceQuery.matches || document.hidden) { drawStatic(); return; }
      const busy = active || hasWaveEnergy || pulses.length > 0 || (pointerSeen && now - lastPointerMs < 1200);
      if (now - lastPaint < (busy ? 15.5 : 41)) { rafId = window.requestAnimationFrame(renderFrame); return; }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastPaint) / 1000));
      lastPaint = now;
      const timeSec = now * 0.001;

      if (pointerSeen && now - lastPointerMs < 1200) {
        const follow = 1 - Math.exp(-dt * 24);
        const nx = px + (tx - px) * follow, ny = py + (ty - py) * follow;
        const dx = nx - px, dy = ny - py, stepDist = Math.hypot(dx, dy);
        if (stepDist > 0.25) injectAt(nx, ny, dx, dy, Math.min(9.5, stepDist * 0.42), INJECT_RADIUS);
        px = nx; py = ny;
      }

      while (pulses.length > 0 && now - pulses[0]!.born > PULSE_DURATION_MS) pulses.shift();
      stepPhysics(dt);
      drawStatic();

      const ox = ((width % pitch) * 0.5) | 0, oy = ((height % pitch) * 0.5) | 0;
      const halfW = width * 0.5, halfH = height * 0.5;
      const minThreshold = active ? 0.055 : 0.09;
      const hoverActive = pointerSeen && now - lastPointerMs < 1200;

      for (let r = 0; r < rows - 1; r++) {
        const y = oy + r * pitch, rowOffset = r * cols;
        for (let c = 0; c < cols - 1; c++) {
          const x = ox + c * pitch, idx = rowOffset + c, h = waveH[idx]!;
          const swell = (Math.sin(c * 0.13 + r * 0.08 - timeSec * 0.48) * 0.55 + Math.cos(c * 0.07 - r * 0.12 + timeSec * 0.34) * 0.45) * 0.5 + 0.5;
          const ambient = swell > 0 ? swell * swell * (active ? 0.34 : 0.15) : 0;

          let pulseWave = 0;
          for (let p = 0; p < pulses.length; p++) {
            const pulse = pulses[p]!, age = (now - pulse.born) / PULSE_DURATION_MS;
            const targetR = age * PULSE_MAX_RADIUS, minR = targetR - 54, maxR = targetR + 54;
            const pdx = x - pulse.x, pdy = y - pulse.y, pd2 = pdx * pdx + pdy * pdy;
            if (pd2 > maxR * maxR || (minR > 0 && pd2 < minR * minR)) continue;
            const band = Math.abs(Math.sqrt(pd2) - targetR);
            if (band < 54) pulseWave = Math.max(pulseWave, (1 - band / 54) * (1 - age) * 0.92);
          }

          let hoverGlow = 0;
          if (hoverActive) {
            const hdx = x - px, hdy = y - py, hd2 = hdx * hdx + hdy * hdy;
            if (hd2 < 12100) { const n = 1 - Math.sqrt(hd2) / 110; hoverGlow = n * n * 0.48; }
          }

          const energy = clamp(Math.max(ambient, Math.max(0, h) * 0.92 + Math.abs(h) * 0.22, pulseWave, hoverGlow), 0, 1.25);
          if (energy < minThreshold) continue;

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
          if (crest > 0.34) {
            ctx.fillStyle = `rgba(${rr},${gg},${bb},${(crest * (dark ? 0.2 : 0.04)).toFixed(3)})`;
            ctx.beginPath(); ctx.arc(drawX + size * 0.5, drawY + size * 0.5, size * 1.85, 0, Math.PI * 2); ctx.fill();
          }
          ctx.fillStyle = `rgba(${rr},${gg},${bb},${clamp(0.14 + crest * (dark ? 0.82 : 0.36), 0, 0.96).toFixed(3)})`;
          fillPixel(ctx, drawX, drawY, size);
        }
      }
      rafId = window.requestAnimationFrame(renderFrame);
    };

    const wake = () => { if (!reduceQuery.matches && !document.hidden && !rafId) { lastPaint = performance.now() - 50; rafId = window.requestAnimationFrame(renderFrame); } };
    const setPointer = (x: number, y: number) => { tx = x; ty = y; lastPointerMs = performance.now(); if (!pointerSeen) { px = tx; py = ty; pointerSeen = true; } };
    const triggerPulse = (cx: number, cy: number, strength: number, radius: number) => {
      injectAt(cx, cy, 0, 0, strength, radius);
      pulses.push({ x: cx, y: cy, born: performance.now() });
      wake();
    };
    const onPointerMove = (e: PointerEvent) => { if (!reduceQuery.matches) { setPointer(e.clientX, e.clientY); wake(); } };
    const onPointerDown = (e: PointerEvent) => {
      if (reduceQuery.matches) return;
      setPointer(e.clientX, e.clientY);
      triggerPulse(e.clientX, e.clientY, 12.5, 118);
    };
    const onPulseEvent = () => {
      if (reduceQuery.matches) return;
      triggerPulse(pointerSeen ? px : width * 0.5, pointerSeen ? py : height * 0.38, 12.5, 130);
    };
    const onResize = () => { resize(); if (reduceQuery.matches || document.hidden) drawStatic(); else wake(); };
    const onVisibility = () => { if (document.hidden) { if (rafId) { window.cancelAnimationFrame(rafId); rafId = 0; } } else wake(); };
    const themeObserver = new MutationObserver(() => { paintBase(); if (rafId === 0) drawStatic(); });

    resize();
    if (!reduceQuery.matches && !document.hidden) triggerPulse(width >= 640 ? width * 0.68 : width * 0.5, height * 0.44, 8.2, 168);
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
    <canvas ref={canvasRef} aria-hidden="true" data-testid="rgb-pixel-backdrop"
      className={`pointer-events-none fixed inset-0 z-0 h-full w-full ${className}`.trim()} />
  );
}
