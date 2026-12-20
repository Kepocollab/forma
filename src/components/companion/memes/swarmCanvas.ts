import { clamp } from "./memeMath";
import type { SwarmCanvasPalette } from "./memeBrands";
import type { SwarmFrame } from "./swarmSim";

function isLightTone(color: string): boolean {
  const s = color.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (hex?.[1]) {
    const h = hex[1];
    const full = h.length === 3 ? `${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}` : h;
    return 0.299 * parseInt(full.slice(0, 2), 16) + 0.587 * parseInt(full.slice(2, 4), 16) + 0.114 * parseInt(full.slice(4, 6), 16) > 140;
  }
  const rgb = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(s);
  if (rgb?.[1] && rgb[2] && rgb[3]) return 0.299 * Number(rgb[1]) + 0.587 * Number(rgb[2]) + 0.114 * Number(rgb[3]) > 140;
  return false;
}

/**
 * Reads active theme tokens while keeping mini-Trait bodies on crisp `#FFFFFF` paper
 * with `#181613` graphite ink in dark mode to stay consistent with real Trait & WCAG AA.
 */
export function readSwarmCanvasPalette(el: Element): SwarmCanvasPalette {
  const root = document.documentElement;
  const cs = getComputedStyle(el);
  const rootCs = el === root ? cs : getComputedStyle(root);
  const read = (prop: string, fallback: string): string =>
    cs.getPropertyValue(prop).trim() || rootCs.getPropertyValue(prop).trim() || fallback;
  const dark =
    root.classList.contains("dark") ||
    root.getAttribute("data-theme") === "dark" ||
    Boolean(el.closest?.('[data-theme="dark"], .dark'));
  const vermilion = read("--ink-vermilion", "") || read("--ink-coral", dark ? "#E87478" : "#B8333A");
  return {
    surface: dark ? "#FFFFFF" : read("--surface", "#FFFFFF"),
    fg: dark ? "#181613" : read("--fg", "#181613"),
    muted: read("--fg-muted", dark ? "#A9A094" : "#5C554C"),
    amber: read("--ink-amber", dark ? "#E9A84C" : "#B45309"),
    vermilion,
  };
}

/**
 * 2x HiDPI Canvas renderer (`1200x750` -> `600x375`) for up to 128 depth-sorted
 * mini-Traits, ground shadows, counter-flipped AI brand medallions, and dust puffs.
 */
export function drawMiniSwarmCanvas(
  ctx: CanvasRenderingContext2D,
  frame: SwarmFrame,
  camX: number,
  camY: number,
  pal: SwarmCanvasPalette,
  brandSprite: HTMLCanvasElement,
): void {
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.clearRect(0, 0, 600, 375);
  ctx.save();
  ctx.translate(camX, camY);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const darkStage = isLightTone(pal.muted);
  const legInk = darkStage ? pal.muted : pal.fg;
  const shadowInk = darkStage ? "#000000" : pal.fg;
  const shadowAlpha = darkStage ? 0.34 : 0.13;

  for (let i = 0; i < frame.dusts.length; i++) {
    const d = frame.dusts[i];
    if (!d) continue;
    ctx.globalAlpha = (1 - d.u) * 0.30;
    ctx.strokeStyle = pal.muted;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(d.x, d.y - d.u * 10, d.r * (0.6 + d.u * 1.1), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const buf = frame.miniBuf;
  const n = Math.floor(buf.length / 10);
  for (let i = 0; i < n; i++) {
    const o = i * 10;
    const x = buf[o] ?? 0, y = buf[o + 1] ?? 0, z = buf[o + 2] ?? 0, r = buf[o + 3] ?? 8;
    const sc = buf[o + 4] ?? 0, sx = buf[o + 5] ?? 1, sy = buf[o + 6] ?? 1, rot = buf[o + 7] ?? 0;
    const flags = (buf[o + 8] ?? 0) | 0, legPhase = buf[o + 9] ?? 0;
    const dir = flags & 1 ? 1 : -1;
    const smacked = (flags & 2) !== 0, turbo = (flags & 4) !== 0, hasPencil = (flags & 8) !== 0;
    const uScale = sc * (r / 12.5);

    const shS = clamp(1 - z / 220, 0.32, 1) * uScale;
    ctx.globalAlpha = shadowAlpha * clamp(sc * 1.5, 0, 1);
    ctx.fillStyle = shadowInk;
    ctx.beginPath();
    ctx.ellipse(x, y + r * 1.15, 10 * shS, 2.5 * shS, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.globalAlpha = clamp(sc * 1.6, 0, 1);
    ctx.translate(x, y - z);
    ctx.rotate(rot);
    ctx.scale(uScale * sx * dir, uScale * sy);

    if (turbo) {
      ctx.strokeStyle = pal.muted; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(-15, -4); ctx.lineTo(-22, -4); ctx.moveTo(-16, 3); ctx.lineTo(-24, 3); ctx.stroke();
    }

    const swing = Math.sin(legPhase) * 5.0;
    ctx.strokeStyle = legInk; ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.moveTo(-3, 10.5); ctx.lineTo(-6 + swing, 16);
    ctx.moveTo(3, 10.5); ctx.lineTo(6 - swing, 16);
    ctx.stroke();

    ctx.fillStyle = pal.surface;
    ctx.beginPath(); ctx.arc(0, 0, 12.5, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 2.3; ctx.strokeStyle = pal.fg; ctx.stroke();

    ctx.save();
    ctx.translate(0, -14.8);
    if (dir < 0) ctx.scale(-1, 1);
    ctx.drawImage(brandSprite, -8.5, -8.5, 17, 17);
    ctx.restore();

    if (hasPencil) {
      ctx.strokeStyle = pal.amber; ctx.lineWidth = 2.1;
      ctx.beginPath(); ctx.moveTo(10, -2); ctx.lineTo(18, -9); ctx.stroke();
    }

    if (!smacked) {
      ctx.strokeStyle = pal.fg; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(-3.5, -3.2); ctx.lineTo(-3.5, 1.8); ctx.moveTo(3.5, -3.2); ctx.lineTo(3.5, 1.8); ctx.stroke();
      ctx.lineWidth = 1.65;
      ctx.beginPath(); ctx.arc(0, 5.2, 1.9, 0, Math.PI * 2); ctx.stroke();
    } else {
      ctx.strokeStyle = pal.fg; ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-6, -3); ctx.lineTo(-3, -0.5); ctx.lineTo(-6, 2);
      ctx.moveTo(6, -3); ctx.lineTo(3, -0.5); ctx.lineTo(6, 2);
      ctx.stroke();
      ctx.strokeStyle = pal.vermilion; ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.moveTo(-4, 5.5); ctx.quadraticCurveTo(-2, 3.5, 0, 5.5); ctx.quadraticCurveTo(2, 7.5, 4, 5.5);
      ctx.stroke();
      ctx.strokeStyle = pal.amber; ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.moveTo(-13, -11); ctx.lineTo(-17, -14); ctx.moveTo(13, -11); ctx.lineTo(17, -14);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}

export function ropePathD(pts: ReadonlyArray<readonly [number, number]>): string {
  const first = pts[0], last = pts[pts.length - 1];
  if (!first || !last || pts.length < 2) return "";
  let d = `M ${first[0].toFixed(1)} ${first[1].toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const cur = pts[i], next = pts[i + 1];
    if (!cur || !next) continue;
    d += ` Q ${cur[0].toFixed(1)} ${cur[1].toFixed(1)}, ${((cur[0] + next[0]) * 0.5).toFixed(1)} ${((cur[1] + next[1]) * 0.5).toFixed(1)}`;
  }
  return `${d} L ${last[0].toFixed(1)} ${last[1].toFixed(1)}`;
}
