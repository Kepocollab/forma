import { useEffect, useRef } from "react";
import {
  GLOW_CELL, DARK_LATTICE_PALETTE, buildGlowAtlas, buildPrismLut, clamp, injectWaveAt, isDarkTheme,
  readLatticePalette, stepWaveGrid, type LatticeGrid, type PrismLut, type RgbPulseDetail,
} from "./rgbBackdropPalette";
import { AURORA_SKY_EVENT, getActiveSky } from "./aurora/auroraCurve";
import { beginCurtainClip, drawAuroraSky, endCurtainOverlay } from "./aurora/auroraSky";

interface Props { active?: boolean; hidden?: boolean; className?: string; }
interface Pulse { x: number; y: number; born: number; durationMs: number; maxRadius: number; bandWidth: number; gain: number; }

const BASE_CELL = 2.0;
const CREST_ADD = 3.2; // 2.0px resting -> 5.2px at wave crest
const INJECT_RADIUS = 96;
const PULSE_DURATION_MS = 760;
const PULSE_MAX_RADIUS = 320;

/**
 * Adaptive spring-wave RGB pixel lattice backdrop.
 * Blits a cached base dot grid, settles to 0 rAF ticks when idle, precomputes
 * prism LUT strings and separable trig tables for zero per-frame allocations.
 */
export function RgbPixelBackdrop({ active = false, hidden = false, className = "" }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    const baseCanvas = document.createElement("canvas");
    const baseCtx = baseCanvas.getContext("2d");
    if (!canvas || !ctx || !baseCtx) return;

    const reduceQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let dpr = 1, dark = true, darkBasePainted = isDarkTheme();
    let palette = darkBasePainted ? readLatticePalette() : { prism: [...DARK_LATTICE_PALETTE.prism], dotFill: DARK_LATTICE_PALETTE.dotFill };
    let lut: PrismLut = buildPrismLut(palette.prism, dark);
    let glowAtlas: HTMLCanvasElement | null = buildGlowAtlas(lut);
    const isHidden = () => canvas.dataset?.hidden === "true";
    const grid: LatticeGrid = { width: 0, height: 0, cols: 0, rows: 0, pitch: 18, waveH: new Float32Array(0), waveV: new Float32Array(0) };
    let cSin1 = new Float32Array(0), cCos1 = new Float32Array(0), cSin2 = new Float32Array(0), cCos2 = new Float32Array(0);
    let rSin1 = new Float32Array(0), rCos1 = new Float32Array(0), rSin2 = new Float32Array(0), rCos2 = new Float32Array(0);
    let hasWaveEnergy = false;
    let pointerSeen = false, tx = -9999, ty = -9999, px = -9999, py = -9999;
    let lastPointerMs = -1e9, lastExciteMs = -1e9, rafId = 0, lastPaint = performance.now() - 50;
    const pulses: Pulse[] = [];

    const paintBase = () => {
      dark = true;
      darkBasePainted = isDarkTheme();
      palette = darkBasePainted ? readLatticePalette() : { prism: [...DARK_LATTICE_PALETTE.prism], dotFill: DARK_LATTICE_PALETTE.dotFill };
      lut = buildPrismLut(palette.prism, true);
      glowAtlas = buildGlowAtlas(lut);
      baseCtx.clearRect(0, 0, grid.width, grid.height);
      baseCtx.fillStyle = palette.dotFill;
      const ox = ((grid.width % grid.pitch) * 0.5) | 0, oy = ((grid.height % grid.pitch) * 0.5) | 0;
      baseCtx.beginPath();
      for (let r = 0; r < grid.rows - 1; r++) {
        const y = oy + r * grid.pitch;
        for (let c = 0; c < grid.cols - 1; c++) baseCtx.rect(ox + c * grid.pitch, y, BASE_CELL, BASE_CELL);
      }
      baseCtx.fill();
    };

    const drawStatic = () => {
      ctx.globalAlpha = 1; ctx.clearRect(0, 0, grid.width, grid.height);
      ctx.drawImage(baseCanvas, 0, 0, grid.width, grid.height);
    };

    const resize = () => {
      grid.width = window.innerWidth; grid.height = window.innerHeight;
      const area = grid.width * grid.height;
      dpr = Math.min(1.25, window.devicePixelRatio || 1);
      grid.pitch = area > 2_000_000 ? 22 : 18;
      const bw = Math.max(1, Math.round(grid.width * dpr)), bh = Math.max(1, Math.round(grid.height * dpr));
      canvas.width = bw; canvas.height = bh; baseCanvas.width = bw; baseCanvas.height = bh;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); baseCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      grid.cols = Math.ceil(grid.width / grid.pitch) + 2; grid.rows = Math.ceil(grid.height / grid.pitch) + 2;
      grid.waveH = new Float32Array(grid.cols * grid.rows); grid.waveV = new Float32Array(grid.cols * grid.rows);
      cSin1 = new Float32Array(grid.cols); cCos1 = new Float32Array(grid.cols);
      cSin2 = new Float32Array(grid.cols); cCos2 = new Float32Array(grid.cols);
      rSin1 = new Float32Array(grid.rows); rCos1 = new Float32Array(grid.rows);
      rSin2 = new Float32Array(grid.rows); rCos2 = new Float32Array(grid.rows);
      hasWaveEnergy = false; paintBase();
    };

    const renderFrame = (now: number) => {
      rafId = 0;
      if (reduceQuery.matches || document.hidden || isHidden()) {
        if (isHidden()) ctx.clearRect(0, 0, grid.width, grid.height); else drawStatic();
        return;
      }
      while (pulses.length > 0 && now - pulses[0]!.born > pulses[0]!.durationMs) pulses.shift();
      const pointerHot = pointerSeen && now - lastPointerMs < 1200;
      if (!active && !pointerHot && pulses.length === 0 && hasWaveEnergy && now - lastExciteMs >= 1400) {
        grid.waveH.fill(0); grid.waveV.fill(0); hasWaveEnergy = false;
      }
      const sky = getActiveSky(now);
      const busy = active || hasWaveEnergy || pulses.length > 0 || pointerHot || sky !== null;
      if (!busy) { drawStatic(); return; }
      const interactive = hasWaveEnergy || pulses.length > 0 || pointerHot || sky !== null;
      if (!interactive && now - lastPaint < 30) { rafId = window.requestAnimationFrame(renderFrame); return; }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastPaint) / 1000));
      lastPaint = now;
      const timeSec = now * 0.001;

      if (pointerHot) {
        const follow = 1 - Math.exp(-dt * 24);
        const nx = px + (tx - px) * follow, ny = py + (ty - py) * follow;
        const dx = nx - px, dy = ny - py, stepDist = Math.hypot(dx, dy);
        if (stepDist > 0.25) { injectWaveAt(grid, nx, ny, dx, dy, Math.min(9.5, stepDist * 0.42), INJECT_RADIUS); hasWaveEnergy = true; }
        px = nx; py = ny;
      }

      if (hasWaveEnergy) hasWaveEnergy = stepWaveGrid(grid, dt);
      const clipped = sky ? beginCurtainClip(ctx, sky, now) : false;
      if (sky && !sky.toDark && !sky.ring && !clipped) { ctx.clearRect(0, 0, grid.width, grid.height); return; }
      if (clipped) { ctx.globalAlpha = 1; ctx.drawImage(baseCanvas, 0, 0, grid.width, grid.height); }
      else drawStatic();

      const { width, height, cols, rows, pitch, waveH } = grid;
      const ox = ((width % pitch) * 0.5) | 0, oy = ((height % pitch) * 0.5) | 0;
      const halfW = width * 0.5, halfH = height * 0.5;
      const minThreshold = active ? 0.055 : 0.09;
      const ambientScale = active ? 0.34 : 0.15;
      const pulseCount = pulses.length;
      const lutScale = lut.size / Math.max(1, palette.prism.length), lutMask = lut.size - 1;
      const glowAlphaScale = dark ? 0.2 : 0.045, crestAlphaScale = dark ? 0.84 : 0.36;

      const t1 = timeSec * 0.48, t2 = timeSec * 0.34;
      for (let c = 0; c < cols - 1; c++) {
        const a1 = c * 0.13 - t1, a2 = c * 0.07 + t2;
        cSin1[c] = Math.sin(a1); cCos1[c] = Math.cos(a1); cSin2[c] = Math.sin(a2); cCos2[c] = Math.cos(a2);
      }
      for (let r = 0; r < rows - 1; r++) {
        const b1 = r * 0.08, b2 = -r * 0.12;
        rSin1[r] = Math.sin(b1); rCos1[r] = Math.cos(b1); rSin2[r] = Math.sin(b2); rCos2[r] = Math.cos(b2);
      }

      let lastStyle = "";
      for (let r = 0; r < rows - 1; r++) {
        const y = oy + r * pitch, rowOffset = r * cols;
        const rs1 = rSin1[r]!, rc1 = rCos1[r]!, rs2 = rSin2[r]!, rc2 = rCos2[r]!;
        for (let c = 0; c < cols - 1; c++) {
          const x = ox + c * pitch, idx = rowOffset + c, h = waveH[idx]!;
          const swell = ((cSin1[c]! * rc1 + cCos1[c]! * rs1) * 0.55 + (cCos2[c]! * rc2 - cSin2[c]! * rs2) * 0.45) * 0.5 + 0.5;
          const ambient = swell > 0 ? swell * swell * ambientScale : 0;

          let pulseWave = 0;
          for (let p = 0; p < pulseCount; p++) {
            const pulse = pulses[p]!, age = (now - pulse.born) / pulse.durationMs;
            const targetR = (1 - (1 - age) * (1 - age)) * pulse.maxRadius;
            const bw = pulse.bandWidth, minR = targetR - bw, maxR = targetR + bw;
            const pdx = x - pulse.x, pdy = y - pulse.y, pd2 = pdx * pdx + pdy * pdy;
            if (pd2 > maxR * maxR || (minR > 0 && pd2 < minR * minR)) continue;
            const band = Math.abs(Math.sqrt(pd2) - targetR);
            if (band < bw) {
              const env = (1 - band / bw) * (1 - age * 0.85) * pulse.gain;
              if (env > pulseWave) pulseWave = env;
            }
          }

          let hoverGlow = 0;
          if (pointerHot) {
            const hdx = x - px, hdy = y - py, hd2 = hdx * hdx + hdy * hdy;
            if (hd2 < 12100) { const n = 1 - Math.sqrt(hd2) / 110; hoverGlow = n * n * 0.48; }
          }

          const hPos = h > 0 ? h : 0, phys = hPos * 0.92 + (h < 0 ? -h : h) * 0.22;
          let energy = ambient > phys ? ambient : phys;
          if (pulseWave > energy) energy = pulseWave;
          if (hoverGlow > energy) energy = hoverGlow;
          if (energy > 1.25) energy = 1.25;
          if (energy < minThreshold) continue;

          const gx = hasWaveEnergy && c > 0 && c < cols - 1 ? waveH[idx + 1]! - waveH[idx - 1]! : 0;
          const gy = hasWaveEnergy && r > 0 && r < rows - 1 ? waveH[idx + cols]! - waveH[idx - cols]! : 0;
          const crest = energy > 1 ? 1 : energy, lift = hPos * 2.8 + crest * 1.1;
          const size = BASE_CELL + crest * CREST_ADD, shift = (size - BASE_CELL) * 0.5;
          const drawX = x - shift - gx * 3.4 + (x - halfW) * lift * 0.0045;
          const drawY = y - shift - gy * 3.4 - lift + (y - halfH) * lift * 0.0045;

          const lutIdx = (((c * 0.16 + r * 0.12 + h * 0.85 + pulseWave * 1.35 + timeSec * 0.42) * lutScale) | 0) & lutMask;
          const isHot = energy > 0.72;
          const style = isHot ? lut.hot[lutIdx]! : lut.base[lutIdx]!;

          if (crest > (pulseWave > 0.2 ? 0.26 : 0.38)) {
            ctx.globalAlpha = crest * glowAlphaScale;
            if (glowAtlas) {
              const gRad = size * 2.25;
              ctx.drawImage(glowAtlas, lutIdx * GLOW_CELL, isHot ? GLOW_CELL : 0, GLOW_CELL, GLOW_CELL, drawX + size * 0.5 - gRad, drawY + size * 0.5 - gRad, gRad * 2, gRad * 2);
            } else {
              if (style !== lastStyle) { ctx.fillStyle = style; lastStyle = style; }
              ctx.beginPath(); ctx.arc(drawX + size * 0.5, drawY + size * 0.5, size * 1.95, 0, Math.PI * 2); ctx.fill();
            }
          }
          if (style !== lastStyle) { ctx.fillStyle = style; lastStyle = style; }
          ctx.globalAlpha = clamp(0.14 + crest * crestAlphaScale, 0, 0.98);
          ctx.fillRect(drawX, drawY, size, size);
        }
      }
      ctx.globalAlpha = 1;
      if (sky && sky.toDark) drawAuroraSky(ctx, grid, sky, now);
      if (sky) endCurtainOverlay(ctx, sky, now, clipped);
      if (sky && !sky.toDark) drawAuroraSky(ctx, grid, sky, now);
      rafId = window.requestAnimationFrame(renderFrame);
    };

    const wake = () => { if (!reduceQuery.matches && !document.hidden && !isHidden() && !rafId && !document.documentElement.hasAttribute?.("data-forma-desktop")) { lastPaint = performance.now() - 50; rafId = window.requestAnimationFrame(renderFrame); } };
    const setPointer = (x: number, y: number) => { tx = x; ty = y; lastPointerMs = performance.now(); lastExciteMs = lastPointerMs; if (!pointerSeen) { px = tx; py = ty; pointerSeen = true; } };
    const triggerPulse = (cx: number, cy: number, strengthMul = 1, radiusMul = 1) => {
      const now = performance.now();
      lastExciteMs = now;
      const isShockwave = radiusMul > 1.05 || strengthMul > 1.25;
      injectWaveAt(grid, cx, cy, 0, 0, 12.5 * Math.min(2.4, strengthMul), 130 * Math.min(2.0, radiusMul));
      hasWaveEnergy = true;
      const edgeDist = Math.hypot(Math.max(cx, grid.width - cx), Math.max(cy, grid.height - cy)) * 1.04;
      pulses.push({
        x: cx, y: cy, born: now,
        durationMs: isShockwave ? 1200 : PULSE_DURATION_MS,
        maxRadius: isShockwave ? Math.max(PULSE_MAX_RADIUS * radiusMul, edgeDist) : PULSE_MAX_RADIUS * radiusMul,
        bandWidth: isShockwave ? 78 : 54 * (0.65 + 0.35 * radiusMul),
        gain: isShockwave ? 1.25 : Math.min(1.25, 0.92 * (0.65 + 0.35 * strengthMul)),
      });
      wake();
    };
    const onPointerMove = (e: PointerEvent) => { if (!reduceQuery.matches) { setPointer(e.clientX, e.clientY); wake(); } };
    const onPointerDown = (e: PointerEvent) => { if (!reduceQuery.matches) { setPointer(e.clientX, e.clientY); triggerPulse(e.clientX, e.clientY, 1, 118 / 130); } };
    const onPulseEvent = (event: Event) => {
      if (reduceQuery.matches) return;
      const d = event instanceof CustomEvent ? (event.detail as RgbPulseDetail | null) : null;
      const cx = typeof d?.x === "number" && Number.isFinite(d.x) ? d.x : (pointerSeen ? px : grid.width * 0.5);
      const cy = typeof d?.y === "number" && Number.isFinite(d.y) ? d.y : (pointerSeen ? py : grid.height * 0.38);
      const sMul = clamp(typeof d?.strength === "number" && Number.isFinite(d.strength) ? d.strength : 1, 0.25, 4);
      const rMul = clamp(typeof d?.radius === "number" && Number.isFinite(d.radius) ? d.radius : 1, 0.25, 4);
      triggerPulse(cx, cy, sMul, rMul);
    };
    const onAurora = () => { lastExciteMs = performance.now(); wake(); };
    const onResize = () => { resize(); if (isHidden()) ctx.clearRect(0, 0, grid.width, grid.height); else if (reduceQuery.matches || document.hidden) drawStatic(); else wake(); };
    const onVisibility = () => { if (document.hidden) { if (rafId) { window.cancelAnimationFrame(rafId); rafId = 0; } } else wake(); };
    const themeObserver = new MutationObserver((records) => {
      if (records?.some((r) => r.target === canvas)) {
        if (isHidden()) { if (rafId) { window.cancelAnimationFrame(rafId); rafId = 0; } ctx.clearRect(0, 0, grid.width, grid.height); }
        else if (reduceQuery.matches || document.hidden || (!active && !getActiveSky(performance.now()))) drawStatic();
        else wake();
        return;
      }
      if (isDarkTheme() && !darkBasePainted) paintBase();
      if (!isHidden() && rafId === 0) drawStatic();
    });

    resize();
    const mountSky = getActiveSky(performance.now());
    if (!isHidden()) {
      if (mountSky && !reduceQuery.matches && !document.hidden) renderFrame(performance.now());
      else { drawStatic(); if (!reduceQuery.matches && !document.hidden && active) wake(); }
    }
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("forma:rgb-pulse", onPulseEvent);
    window.addEventListener(AURORA_SKY_EVENT, onAurora);
    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    reduceQuery.addEventListener("change", onResize);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
    themeObserver.observe(canvas, { attributes: true, attributeFilter: ["data-hidden"] });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", onPointerMove); window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("forma:rgb-pulse", onPulseEvent); window.removeEventListener(AURORA_SKY_EVENT, onAurora);
      window.removeEventListener("resize", onResize); document.removeEventListener("visibilitychange", onVisibility);
      reduceQuery.removeEventListener("change", onResize); themeObserver.disconnect();
    };
  }, [active]);

  return (
    <canvas ref={canvasRef} aria-hidden="true" data-testid="rgb-pixel-backdrop" data-hidden={hidden ? "true" : undefined}
      className={`pointer-events-none fixed inset-0 z-0 h-full w-full ${className}`.trim()} />
  );
}
