/**
 * Pure math and DOM-geometry helpers shared by DOM and real-window repère sync hooks:
 * centered Trait box conversion, collision-free multi-pin de-overlapping (with row wrapping),
 * millisecond-safe exponential smoothing, and normalized wheel deltas.
 */
import { PIN, type Box, type MarkLayout } from "./repereGeometry";

export interface PlacedPin {
  readonly x: number;
  readonly y: number;
}

export const WHEEL_IDLE_RESET_MS = 220;
export const PIN_PITCH = PIN + 8;
const PIN_COLLIDE = PIN + 6;
const EDGE_MARGIN_X = 6;
const EDGE_MARGIN_TOP = 8;
const EDGE_MARGIN_BOT = 9;
const MAX_DT_MS = 64;

/** Converts milliseconds to an exponential smoothing factor `1 - exp(-(dt / 1000) * rate)`. */
export function smoothAlpha(dtMs: number, rate = 26): number {
  const clampedMs = Number.isFinite(dtMs) ? Math.max(0, Math.min(MAX_DT_MS, dtMs)) : 16;
  return 1 - Math.exp(-(clampedMs / 1000) * rate);
}

/** Normalizes `WheelEvent.deltaY` to CSS pixels across pixel, line, and page delta modes. */
export function normalizeWheelDeltaY(deltaY: number, deltaMode: number, pageHeight: number): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 0;
  if (deltaMode === 1) return deltaY * 32;
  if (deltaMode === 2) return deltaY * Math.max(120, pageHeight || 640);
  return deltaY;
}

/**
 * Converts a `.trait-body` (0×0 or non-zero) or `.trait-slot` rect into a centered square box
 * scaled by avatar zoom. Uses `left + width / 2` so non-zero rects stay exact.
 */
export function traitBoxFromRect(
  rect: { readonly left: number; readonly top: number; readonly width: number; readonly height: number } | null | undefined,
  zoom: number,
  baseSize = 56,
): Box | null {
  if (!rect) return null;
  if (rect.left === 0 && rect.top === 0 && rect.width === 0 && rect.height === 0) return null;
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const safeBase = Number.isFinite(baseSize) && baseSize > 8 ? baseSize : 56;
  const size = Math.max(16, Math.round(safeBase * safeZoom));
  const half = size / 2;
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) return null;
  return { x: cx - half, y: cy - half, w: size, h: size };
}

/** Reads the live visible Trait companion box from the DOM (returns `null` when hidden or missing). */
export function readVisibleTraitBox(zoom: number): Box | null {
  if (typeof document === "undefined") return null;
  const slot = document.querySelector<HTMLElement>('[data-testid="desktop-companion-orb"]');
  if (!slot) return null;
  const body = slot.querySelector<HTMLElement>(".trait-body");
  const target = body ?? slot;
  const memeActive = Boolean(slot.closest('[data-meme-active="true"]'));
  if (typeof getComputedStyle === "function") {
    const tcs = getComputedStyle(target);
    if (tcs.display === "none" || Number(tcs.opacity) <= 0.05 || (tcs.visibility === "hidden" && !memeActive)) return null;
    if (body) {
      const scs = getComputedStyle(slot);
      if (scs.visibility === "hidden" || scs.display === "none") return null;
    }
  }
  const rect = target.getBoundingClientRect();
  const slotW = slot.getBoundingClientRect().width;
  return traitBoxFromRect(rect, zoom, slotW > 8 ? slotW : 56);
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), Math.max(lo, hi));

function collides(placed: readonly PlacedPin[], x: number, y: number, dist: number): boolean {
  for (let i = 0; i < placed.length; i++) {
    const p = placed[i]!;
    if (Math.abs(p.x - x) < dist && Math.abs(p.y - y) < dist) return true;
  }
  return false;
}

/**
 * Resolves collisions for every visible pin inside `winBox`, supporting arbitrarily many pins
 * on the same row or edge. Searches alternating left/right offsets first, then wraps vertically
 * (down from top edge, up from bottom edge) so left-edge `zone` pins and narrow windows never
 * pile onto `(W.x + 6, py)`. Returned array stays index-aligned with `layouts`.
 */
export function deoverlapPins(
  layouts: readonly (MarkLayout | null)[],
  winBox: Box,
  headOffset = 42,
  pitch = PIN_PITCH,
): (PlacedPin | null)[] {
  const head = Math.max(42, headOffset);
  const minX = winBox.x + EDGE_MARGIN_X;
  const maxX = Math.max(minX, winBox.x + winBox.w - PIN - EDGE_MARGIN_X);
  const minY = winBox.y + head + EDGE_MARGIN_TOP;
  const maxY = Math.max(minY, winBox.y + winBox.h - PIN - EDGE_MARGIN_BOT);
  const dist = Math.max(PIN + 2, pitch - 2);
  const maxCols = Math.max(1, Math.floor((maxX - minX) / pitch) + 1);
  const maxRows = Math.max(1, Math.floor((maxY - minY) / pitch) + 1);
  const edges = { up: 0, down: 0 };
  const occupied: PlacedPin[] = [];
  const out: (PlacedPin | null)[] = new Array<PlacedPin | null>(layouts.length).fill(null);

  for (let i = 0; i < layouts.length; i++) {
    const layout = layouts[i];
    if (!layout?.pin) continue;
    let baseX = clamp(layout.pin.x, minX, maxX);
    let baseY = clamp(layout.pin.y, minY, maxY);
    const downFirst = layout.edge === "up" || (layout.edge !== "down" && baseY <= (minY + maxY) / 2);

    if (layout.edge) {
      const idx = edges[layout.edge]++;
      const col = idx % maxCols;
      const row = Math.floor(idx / maxCols);
      baseX = clamp(layout.pin.x - col * pitch, minX, maxX);
      baseY = layout.edge === "up"
        ? clamp(minY + row * pitch, minY, maxY)
        : clamp(maxY - row * pitch, minY, maxY);
    }

    let chosenX = baseX;
    let chosenY = baseY;
    let found = !collides(occupied, chosenX, chosenY, dist);

    for (let rStep = 0; !found && rStep < maxRows; rStep++) {
      const rowOffsets = rStep === 0 ? [0] : downFirst ? [rStep, -rStep] : [-rStep, rStep];
      for (const rOff of rowOffsets) {
        const y = baseY + rOff * pitch;
        if (y < minY - 0.5 || y > maxY + 0.5) continue;
        const cy = clamp(y, minY, maxY);
        if (rOff !== 0 && !collides(occupied, baseX, cy, dist)) {
          chosenX = baseX;
          chosenY = cy;
          found = true;
          break;
        }
        const steps = maxCols + 2;
        for (let cStep = 1; cStep <= steps; cStep++) {
          const left = baseX - cStep * pitch;
          if (left >= minX - 0.5) {
            const cx = clamp(left, minX, maxX);
            if (!collides(occupied, cx, cy, dist)) { chosenX = cx; chosenY = cy; found = true; break; }
          }
          const right = baseX + cStep * pitch;
          if (right <= maxX + 0.5) {
            const cx = clamp(right, minX, maxX);
            if (!collides(occupied, cx, cy, dist)) { chosenX = cx; chosenY = cy; found = true; break; }
          }
        }
        if (found) break;
      }
    }

    const pin: PlacedPin = { x: chosenX, y: chosenY };
    occupied.push(pin);
    out[i] = pin;
  }
  return out;
}

export { PIN_COLLIDE };
