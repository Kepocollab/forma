/**
 * Pure rect occlusion, polygon containment, ink-bounds wide-line matching, and strict
 * private-hit classification for Forma "Tracé" DOM capture.
 */
import { rectIntersectionArea, rectIntersectionRatio } from "./lassoGeometry";
import { isPrivateElement } from "./lassoPrivacy";
import { LASSO_MIN_INTERSECTION, type LassoPoint, type LassoRect } from "./lassoTypes";

const WIDE_LINE_SELECTOR = '.ft-ln, .ft-prompt, code, pre, li, tr, [role="listitem"], [role="row"]';
const TABLE_CELL_MIN_INTERSECTION = 0.15;
const TABLE_ROW_MIN_INTERSECTION = 0.15;
const TABLE_ROW_MIN_WIDTH_SPAN = 0.35;
const TABLE_ROW_MIN_HEIGHT_SPAN = 0.3;
const STRICT_PRIVATE_ATTR_SEL =
  'input[type="password"], input[type="hidden"], [autocomplete*="password"], [autocomplete*="cc-"], [autocomplete~="one-time-code"]';
const PRIVATE_AUTOCOMPLETE_RE = /^(?:cc-|current-password|new-password|one-time-code)/i;
const PRIVATE_NAME_RE =
  /\b(?:cvv|cvc|cid|iban|bic|swift|routing[_-]?number|ssn|nir|otp|2fa|totp|pin[_-]?code|api[_-]?key|secret[_-]?key|access[_-]?token|refresh[_-]?token|private[_-]?key|passphrase|recovery[_-]?phrase|seed[_-]?phrase)\b/i;
const PRIVATE_PWD_HINT_RE = /(?:^|[\s_-])(?:mot\s*de\s*passe|password|passwd|pwd)(?:$|[\s_-])/i;

export const styleOf = (el: Element): CSSStyleDeclaration | null =>
  (typeof getComputedStyle === "function" ? getComputedStyle(el) : null);

export function intersectRects(a: LassoRect, b: LassoRect): LassoRect | null {
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/** Exact rectangle subtraction (`base \ cut`), returning `0..4` disjoint sub-rectangles. */
export function subtractRect(base: LassoRect, cut: LassoRect): LassoRect[] {
  const ix0 = Math.max(base.x, cut.x), iy0 = Math.max(base.y, cut.y);
  const ix1 = Math.min(base.x + base.w, cut.x + cut.w), iy1 = Math.min(base.y + base.h, cut.y + cut.h);
  if (ix1 <= ix0 || iy1 <= iy0) return [base];
  const out: LassoRect[] = [];
  if (iy0 > base.y) out.push({ x: base.x, y: base.y, w: base.w, h: iy0 - base.y });
  if (iy1 < base.y + base.h) out.push({ x: base.x, y: iy1, w: base.w, h: base.y + base.h - iy1 });
  if (ix0 > base.x) out.push({ x: base.x, y: iy0, w: ix0 - base.x, h: iy1 - iy0 });
  if (ix1 < base.x + base.w) out.push({ x: ix1, y: iy0, w: base.x + base.w - ix1, h: iy1 - iy0 });
  return out;
}

/** Exact visible area of `base` after subtracting every higher-z `occluder` rect. */
export function visibleAreaOutsideOccluders(base: LassoRect, occluders: readonly LassoRect[]): number {
  if (base.w <= 0 || base.h <= 0) return 0;
  let pieces: LassoRect[] = [base];
  for (const occ of occluders) {
    if (pieces.length === 0) return 0;
    const next: LassoRect[] = [];
    for (const p of pieces) {
      if (rectIntersectionArea(p, occ) <= 0) next.push(p);
      else for (const sub of subtractRect(p, occ)) if (next.length < 128) next.push(sub);
    }
    pieces = next;
  }
  return pieces.reduce((sum, p) => sum + p.w * p.h, 0);
}

function polygonSignedArea(points: readonly LassoPoint[]): number {
  let area = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    area += points[j]!.x * points[i]!.y - points[i]!.x * points[j]!.y;
  }
  return Math.abs(area) * 0.5;
}

function pointInPolygon(x: number, y: number, points: readonly LassoPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const xi = points[i]!.x, yi = points[i]!.y, xj = points[j]!.x, yj = points[j]!.y;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function hasClosedPolygon(points: readonly LassoPoint[], lassoRect: LassoRect): boolean {
  return points.length >= 4 && polygonSignedArea(points) >= lassoRect.w * lassoRect.h * 0.25;
}

function pointInsideLasso(
  x: number, y: number, lassoRect: LassoRect, points: readonly LassoPoint[], occluders: readonly LassoRect[],
): boolean {
  if (x < lassoRect.x || x > lassoRect.x + lassoRect.w || y < lassoRect.y || y > lassoRect.y + lassoRect.h) return false;
  if (hasClosedPolygon(points, lassoRect) && !pointInPolygon(x, y, points)) return false;
  return occluders.length === 0 || !occluders.some((o) => x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h);
}

/** Prevents corner neighbor leakage when `points` enclose a curved/oval loop (`>= 25%` of bbox area). */
export function rectIntersectsLassoPolygon(rect: LassoRect, lassoRect: LassoRect, points: readonly LassoPoint[]): boolean {
  if (!hasClosedPolygon(points, lassoRect)) return true;
  const inter = intersectRects(rect, lassoRect);
  if (!inter) return false;
  for (const fx of [0.2, 0.5, 0.8]) {
    for (const fy of [0.2, 0.5, 0.8]) {
      if (pointInPolygon(inter.x + inter.w * fx, inter.y + inter.h * fy, points)) return true;
    }
  }
  return points.some((pt) => pt.x >= rect.x && pt.x <= rect.x + rect.w && pt.y >= rect.y && pt.y <= rect.y + rect.h);
}

/**
 * Row-level recall for `<tr>`/`<tfoot>` rows inside curved ellipses (e.g. `Total` / header corner cells):
 * promotes the full row when the lasso spans `>= 35%` of its width & `>= 30%` of its height and either
 * contains the row center or covers `>= 15%` of its visible area (never firing on single-cell loops).
 */
export function rowMatchesLasso(
  rowRect: LassoRect, lassoRect: LassoRect, points: readonly LassoPoint[], occluders: readonly LassoRect[],
): boolean {
  if (rowRect.w <= 0 || rowRect.h <= 0) return false;
  const inter = intersectRects(rowRect, lassoRect);
  if (!inter) return false;
  if (inter.w / Math.max(1, rowRect.w) + 1e-9 < TABLE_ROW_MIN_WIDTH_SPAN) return false;
  if (inter.h / Math.max(1, rowRect.h) + 1e-9 < TABLE_ROW_MIN_HEIGHT_SPAN) return false;
  const vis = occluders.length > 0 ? visibleAreaOutsideOccluders(inter, occluders) : inter.w * inter.h;
  if (vis <= 0) return false;
  const cx = rowRect.x + rowRect.w * 0.5, cy = rowRect.y + rowRect.h * 0.5;
  if (pointInsideLasso(cx, cy, lassoRect, points, occluders)) return true;
  return vis / Math.max(1, rowRect.w * rowRect.h) + 1e-9 >= TABLE_ROW_MIN_INTERSECTION
    && rectIntersectsLassoPolygon(rowRect, lassoRect, points);
}

/** Computes the set of multi-cell `tr` / `[role="row"]` elements whose rows intersect the lasso. */
export function collectPromotedTableRows(
  rows: ReadonlyMap<Element, readonly LassoRect[]>,
  lassoRect: LassoRect,
  points: readonly LassoPoint[],
  occludersFor: (el: Element) => readonly LassoRect[],
): Set<Element> {
  const promoted = new Set<Element>();
  for (const [rowEl, rects] of rows) {
    if (rects.length < 2) continue;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of rects) {
      if (r.x < x0) x0 = r.x; if (r.y < y0) y0 = r.y;
      if (r.x + r.w > x1) x1 = r.x + r.w; if (r.y + r.h > y1) y1 = r.y + r.h;
    }
    const cellUnion: LassoRect = { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
    const raw = typeof rowEl.getBoundingClientRect === "function" ? rowEl.getBoundingClientRect() : null;
    const rawRect = raw && raw.width > 0 && raw.height > 0 ? { x: raw.left, y: raw.top, w: raw.width, h: raw.height } : null;
    const rowRect = rawRect ? (intersectRects(rawRect, cellUnion) ?? cellUnion) : cellUnion;
    if (rowMatchesLasso(rowRect, lassoRect, points, occludersFor(rowEl))) promoted.add(rowEl);
  }
  return promoted;
}

/** Collects clipped client line rects from `Range.getClientRects()` when supported. */
function measureInkLineRects(el: Element, elRect: LassoRect, doc: Document): LassoRect[] {
  if (typeof doc.createRange !== "function") return [];
  try {
    const range = doc.createRange();
    range.selectNodeContents(el);
    const rects = range.getClientRects();
    const out: LassoRect[] = [];
    for (let i = 0; i < rects.length; i += 1) {
      const r = rects[i]!;
      if (r.width < 0.5 || r.height < 0.5) continue;
      const clipped = intersectRects({ x: r.left, y: r.top, w: r.width, h: r.height }, elRect);
      if (clipped) out.push(clipped);
    }
    return out;
  } catch {
    return [];
  }
}

/** Measures tight text ink bounds via `Range.getClientRects()` when supported, falling back to `elRect`. */
export function measureInkRect(el: Element, elRect: LassoRect, doc: Document): LassoRect {
  const lines = measureInkLineRects(el, elRect, doc);
  if (lines.length === 0) return elRect;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of lines) {
    if (r.x < x0) x0 = r.x; if (r.y < y0) y0 = r.y;
    if (r.x + r.w > x1) x1 = r.x + r.w; if (r.y + r.h > y1) y1 = r.y + r.h;
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function isWideLineCandidate(el: Element, allowAnySingleLine = false): boolean {
  if (allowAnySingleLine || el.matches(WIDE_LINE_SELECTOR)) return true;
  const cs = styleOf(el);
  const ws = cs?.whiteSpace ?? "";
  return ws === "pre" || ws === "pre-wrap" || ws === "nowrap" || /mono/i.test(cs?.fontFamily ?? "");
}

function matchesWideLineRect(
  r: LassoRect, lassoRect: LassoRect, points: readonly LassoPoint[], occluders: readonly LassoRect[],
): boolean {
  if (r.h > 40 || r.w <= lassoRect.w * 1.35) return false;
  const inter = intersectRects(r, lassoRect);
  if (!inter) return false;
  if (occluders.length > 0 && visibleAreaOutsideOccluders(inter, occluders) <= 0) return false;
  if (!rectIntersectsLassoPolygon(r, lassoRect, points)) return false;
  return inter.h / Math.max(1, r.h) + 1e-9 >= 0.5 && inter.w + 1e-9 >= Math.min(24, r.w * 0.2);
}

/** Evaluates block overlap with wide-line Terminal rule, `<textarea>`/`<iframe>`/Live-Chrome rule, occluders, and polygon check. */
export function blockMatchesLasso(
  el: Element, elRect: LassoRect, lassoRect: LassoRect, points: readonly LassoPoint[],
  occluders: readonly LassoRect[], doc: Document, allowAnyWideLine = false,
): boolean {
  const tag = el.tagName.toUpperCase();
  const isBoxMedia = tag === "TEXTAREA" || tag === "INPUT" || tag === "IFRAME" || tag === "IMG";
  const lineRects = isBoxMedia ? [] : measureInkLineRects(el, elRect, doc);
  const rect = lineRects.length === 0 ? elRect : (() => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of lineRects) {
      if (r.x < x0) x0 = r.x; if (r.y < y0) y0 = r.y;
      if (r.x + r.w > x1) x1 = r.x + r.w; if (r.y + r.h > y1) y1 = r.y + r.h;
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  })();
  const inter = intersectRects(rect, lassoRect);
  if (!inter) return false;
  if (occluders.length > 0 && visibleAreaOutsideOccluders(inter, occluders) <= 0) return false;
  if (!rectIntersectsLassoPolygon(rect, lassoRect, points)) return false;
  if (rectIntersectionRatio(rect, lassoRect) + 1e-9 >= LASSO_MIN_INTERSECTION) return true;
  if (tag === "TD" || tag === "TH") {
    const cx = rect.x + rect.w * 0.5, cy = rect.y + rect.h * 0.5;
    if (pointInsideLasso(cx, cy, lassoRect, points, occluders)) return true;
    if (rectIntersectionRatio(rect, lassoRect) + 1e-9 >= TABLE_CELL_MIN_INTERSECTION) return true;
  }
  if (tag === "TEXTAREA" || tag === "IFRAME" || el.getAttribute("data-link-block") !== null) {
    return (inter.w * inter.h) / Math.max(1, lassoRect.w * lassoRect.h) + 1e-9 >= 0.4;
  }
  if (isWideLineCandidate(el, allowAnyWideLine)) {
    if (matchesWideLineRect(rect, lassoRect, points, occluders)) return true;
    for (const lr of lineRects) if (matchesWideLineRect(lr, lassoRect, points, occluders)) return true;
  }
  return false;
}

/**
 * Distinguishes genuinely sensitive fields (`password`, OTP/CC `autocomplete`, sensitive name, non-empty
 * `[data-private]` inputs, or private containers/media) from empty `[data-private]` inputs like `#ft-cmd-input`.
 */
export function shouldTriggerPrivateHit(el: Element): boolean {
  if (!isPrivateElement(el)) return false;
  const tag = el.tagName.toUpperCase();
  if (tag !== "INPUT" && tag !== "TEXTAREA") return true;
  if (el.matches(STRICT_PRIVATE_ATTR_SEL)) return true;
  const ac = el.getAttribute("autocomplete");
  if (ac && ac.split(/\s+/).some((tok) => PRIVATE_AUTOCOMPLETE_RE.test(tok))) return true;
  const hint = [el.getAttribute("name"), el.getAttribute("id"), el.getAttribute("aria-label")].filter(Boolean).join(" ");
  if (PRIVATE_NAME_RE.test(hint) || PRIVATE_PWD_HINT_RE.test(hint)) return true;
  const val = (el as HTMLInputElement).value;
  return typeof val === "string" && val.trim().length > 0;
}
