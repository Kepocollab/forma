/**
 * Pure geometry, AX role/chrome rules, z-layering, and local proportional `relBox`
 * recalibration for real OS windows (`real-*`). Strictly local math — never triggers
 * live-model or Accessibility re-scans on window resize.
 */
import { HEAD, markKind, markLayout, type Box, type MarkLayout } from "./repereGeometry";
import type { WinBox } from "./linkTypes";
import type { LiveMark } from "./reperesCapture";

const REAL_FIELD_ROLES = new Set([
  "AXTextField", "AXSearchField", "AXComboBox", "AXPopUpButton", "AXMenuButton", "AXButton",
  "AXCheckBox", "AXRadioButton", "AXSlider", "AXIncrementor", "AXColorWell", "AXImage",
  "AXDisclosureTriangle", "AXTabButton", "AXToggleButton", "AXSwitch", "AXDateField", "AXTimeField",
]);
const BROWSER_RE = /\b(?:chrome|chromium|safari|arc|firefox|brave|edge|opera|vivaldi)\b/i;
const TOOLBAR_RE = /\b(?:textedit|pages|word|slack|discord|notion|linear|figma|vs\s*code|code|notes|mail)\b/i;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export interface RealZLayers { readonly mark: number; readonly pin: number; readonly card: number; readonly dock: number }
export interface RealBoundsBase {
  readonly seq: number; readonly w: number; readonly h: number; readonly app?: string;
  readonly dx: number; readonly dy: number; readonly boxes: Map<string, WinBox>;
}

/** AX controls/media use element frames; split `AXTextArea` lines stay `"line"` / `"zone"`. */
export function isRealFieldRole(role?: string): boolean { return typeof role === "string" && REAL_FIELD_ROLES.has(role); }
export function markRoleOf(mark: LiveMark): string | undefined {
  const rec: { readonly role?: unknown } = mark;
  return typeof rec.role === "string" ? rec.role : undefined;
}
/** Chrome-height floor per macOS app class (never a dead value below `HEAD = 42`). */
export function realHeadOffset(app?: string): number {
  if (!app) return HEAD;
  if (BROWSER_RE.test(app)) return 88;
  if (TOOLBAR_RE.test(app)) return 56;
  return /\bfinder\b/i.test(app) ? 52 : HEAD;
}
/** Translates a window-relative AX block, clipping X and partial-Y overflows while preserving off-window Y for edge pins. */
export function clipRealBlock(rel: Box, W: Box, origin?: { readonly x: number; readonly y: number }): Box | null {
  if (!Number.isFinite(rel.x) || !Number.isFinite(rel.y) || !Number.isFinite(rel.w) || !Number.isFinite(rel.h)) return null;
  if (rel.w <= 0 || rel.h <= 0 || W.w <= 4 || W.h <= 4) return null;
  const ox = origin ? origin.x : W.x, oy = origin ? origin.y : W.y;
  const rawX = ox + rel.x, rawY = oy + rel.y;
  if (rawX + rel.w <= W.x + 2 || rawX >= W.x + W.w - 2) return null;
  const x0 = Math.max(W.x + 2, rawX), x1 = Math.min(W.x + W.w - 2, rawX + rel.w);
  const w = x1 - x0;
  if (w <= 0) return null;
  if (rawY + rel.h <= W.y || rawY >= W.y + W.h) return { x: x0, y: rawY, w, h: rel.h };
  const y0 = Math.max(W.y, rawY), y1 = Math.min(W.y + W.h, rawY + rel.h);
  const h = y1 - y0;
  return h > 0 ? { x: x0, y: y0, w, h } : null;
}
/** Layer stack: portaled overlay uses unified `140..143` band above `wd-stage` (`z:60`). */
export function realZLayers(inPortal: boolean, winZ: number): RealZLayers {
  return inPortal ? { mark: 140, pin: 141, card: 142, dock: 143 } : { mark: winZ + 1, pin: winZ + 2, card: winZ + 3, dock: winZ + 4 };
}
/** Projects real-window marks onto clipped AX boxes within the live OS window frame. */
export function buildRealMarkLayouts(list: readonly LiveMark[], W: Box, headOffset: number, origin?: { readonly x: number; readonly y: number }): (MarkLayout | null)[] {
  return list.map((m) => {
    if (!m) return null;
    if (m.anchor === "win" || !m.relBox) return markLayout("win", W, W, headOffset);
    const clipped = clipRealBlock(m.relBox, W, origin);
    return clipped ? markLayout(markKind(false, clipped, W, isRealFieldRole(markRoleOf(m))), clipped, W, headOffset) : null;
  });
}
/** Proportionally recalibrates a window-relative AX `relBox` from `prev` to `next` window size. */
export function rescaleRealRelBox(rel: WinBox, prev: { readonly w: number; readonly h: number }, next: { readonly w: number; readonly h: number }, app?: string): WinBox {
  if (prev.w <= 4 || prev.h <= 4 || next.w <= 4 || next.h <= 4) return rel;
  if (Math.abs(prev.w - next.w) <= 1 && Math.abs(prev.h - next.h) <= 1) return rel;
  const sx = next.w / prev.w, head = realHeadOffset(app);
  const x = clamp(Math.round(rel.x * sx), 0, Math.max(0, next.w - 10));
  const w = clamp(Math.round(rel.w * sx), 8, Math.max(8, next.w - x));
  let y = Math.round(rel.y), h = Math.max(12, Math.round(rel.h));
  if (rel.y >= head && prev.h > head + 8 && next.h > head + 8) {
    const sy = (next.h - head) / (prev.h - head);
    const scaledY = Math.round(head + (rel.y - head) * sy);
    y = rel.y > prev.h ? scaledY : clamp(scaledY, head, Math.max(head, next.h - 14));
    h = clamp(Math.round(rel.h * clamp(sy, 0.65, 1.5)), 12, Math.max(12, next.h - Math.min(y, next.h - 12)));
  } else if (rel.y >= 0) {
    y = clamp(y, 0, Math.max(0, next.h - 14));
    h = clamp(h, 12, Math.max(12, next.h - y));
  }
  return { x, y, w, h };
}
const markBoxKey = (m: LiveMark, i: number): string => m.uid ?? `${m.anchor}-${i}`;
/** Records pristine `rawRect`-aligned capture boxes by `uid` and projects marks onto the current size. */
export function recordRealMarkBases(
  base: RealBoundsBase,
  marks: readonly LiveMark[],
  curSize?: { readonly w: number; readonly h: number } | null,
): LiveMark[] {
  const target = curSize && curSize.w > 4 && curSize.h > 4 ? curSize : base;
  return marks.map((m, i) => {
    if (!m.relBox || m.stale || m.anchor === "win") return m;
    const key = markBoxKey(m, i);
    let orig = base.boxes.get(key);
    if (!orig) {
      orig = base.dx || base.dy ? { ...m.relBox, x: m.relBox.x + base.dx, y: m.relBox.y + base.dy } : m.relBox;
      base.boxes.set(key, orig);
    }
    return { ...m, relBox: rescaleRealRelBox(orig, base, target, base.app) };
  });
}
/** Purely updates `relBox` on active real-window marks from their pristine capture boxes. */
export function reanchorRealMarks(
  marks: readonly LiveMark[],
  baseBoxes: ReadonlyMap<string, WinBox> | readonly (WinBox | undefined)[],
  prev: { readonly w: number; readonly h: number },
  next: { readonly w: number; readonly h: number },
  app?: string,
): LiveMark[] {
  return marks.map((m, i) => {
    const key = markBoxKey(m, i);
    const base = baseBoxes instanceof Map ? baseBoxes.get(key) ?? m.relBox : (baseBoxes as readonly (WinBox | undefined)[])[i] ?? m.relBox;
    if (!base || m.stale || m.anchor === "win") return m;
    return { ...m, relBox: rescaleRealRelBox(base, prev, next, app) };
  });
}

/** Strips volatile notification counts, dirty dots, and terminal spinners from real OS window titles. */
export function normalizeRealTitle(raw: string): string {
  const trimmed = raw.replace(/\s+/g, " ").trim();
  if (!trimmed) return "";
  return trimmed
    .replace(/^[\u2800-\u28FF\u25CF\u25CB\u25E6\u2022]+\s*/, "")
    .replace(/^[*·|/\\-]\s+/, "")
    .replace(/^(?:\(\d+\+?\)|\[\d+\+?\])\s+/, "")
    .replace(/\s+(?:\(\d+\+?\)|\[\d+\+?\])(?=\s*(?:[-—–|·]|$))/g, "")
    .replace(/\s+[\u2800-\u28FF\u25CF\u25CB\u25E6\u2022*·]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
}
