/**
 * Pure SVG geometry & custom `edges` router for `StepFlow` (`horizontal | vertical | cycle`).
 * Prevents vertical error-label/arrow collisions, horizontal text overflow, and cycle-arc overlaps.
 */

import { cleanText, readElementProps } from "./canvasKit";

export const NODE_KINDS = ["start", "step", "ok", "warn", "error", "fix"] as const;
export type FlowKind = (typeof NODE_KINDS)[number];
export const FLOW_LAYOUTS = ["horizontal", "vertical", "cycle"] as const;
export type FlowLayout = (typeof FLOW_LAYOUTS)[number];

export const MAX_VERTICAL_NODES = 8;
export const MAX_HORIZONTAL_NODES = 6;

export interface RawFlowNode {
  readonly id?: unknown;
  readonly label?: unknown;
  readonly kind?: unknown;
  readonly detail?: unknown;
  readonly metric?: unknown;
}

const isKind = (v: unknown): v is FlowKind => typeof v === "string" && (NODE_KINDS as readonly string[]).includes(v);

export function nodeInk(kind: FlowKind): string {
  if (kind === "error") return "var(--ink-coral)";
  if (kind === "warn") return "var(--ink-amber)";
  if (kind === "ok" || kind === "fix") return "var(--ink-teal)";
  return "var(--fg)";
}

export function nodeTextInk(kind: FlowKind): string {
  return kind === "warn" ? "var(--tc-warn-text)" : nodeInk(kind);
}

export function badgeGlyph(kind: FlowKind, idx: number): string {
  if (kind === "error") return "✕";
  if (kind === "fix" || kind === "ok") return "✓";
  if (kind === "warn") return "!";
  return String(idx + 1);
}

export function clipNodeText(txt: string, maxChars: number): string {
  return txt.length <= maxChars ? txt : `${txt.slice(0, maxChars - 1).trimEnd()}…`;
}

/** Parses up to `MAX_VERTICAL_NODES` (8) `FlowNode` elements before layout promotion & slicing. */
export function parseFlowNodes(rawProp: unknown): CleanFlowNode[] {
  const raw = readElementProps<RawFlowNode>(rawProp, "FlowNode");
  const seen = new Map<string, number>();
  return raw.slice(0, MAX_VERTICAL_NODES).flatMap((r, i) => {
    const label = cleanText(r.label, 34);
    if (!label) return [];
    const base = cleanText(r.id, 32) || `n${i}`, dup = seen.get(base) ?? 0;
    seen.set(base, dup + 1);
    const id = dup === 0 ? base : `${base}-${dup}`;
    const kind: FlowKind = isKind(r.kind) ? r.kind : "step";
    const detail = cleanText(r.detail, 180);
    const metric = typeof r.metric === "number" && Number.isFinite(r.metric)
      ? String(r.metric)
      : cleanText(r.metric, 80) || undefined;
    return [{ id, label, kind, detail, ...(metric ? { metric } : {}) }];
  });
}

/** Auto-promotes to `"vertical"` on >= 5 nodes, any label > 16 chars, or narrow containers (e.g. Link card). */
export function resolveFlowLayout(
  requested: unknown,
  nodes: readonly CleanFlowNode[],
  isNarrow: boolean,
): FlowLayout {
  const raw: FlowLayout = typeof requested === "string" && (FLOW_LAYOUTS as readonly string[]).includes(requested)
    ? (requested as FlowLayout)
    : "horizontal";
  if (raw === "vertical" || isNarrow || nodes.length >= 5 || nodes.some((n) => n.label.length > 16)) {
    return "vertical";
  }
  return raw;
}

export interface CleanFlowNode {
  readonly id: string;
  readonly label: string;
  readonly kind: FlowKind;
  readonly detail: string;
  readonly metric?: string;
}

export interface FlowBox extends CleanFlowNode {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly cx: number;
  readonly cy: number;
  readonly index: number;
}

export interface FlowArrow {
  readonly key: string;
  readonly broken: boolean;
  readonly d: string;
}

export interface StepFlowGeometry {
  readonly w: number;
  readonly h: number;
  readonly stackSplit: boolean;
  readonly boxes: readonly FlowBox[];
  readonly arrows: readonly FlowArrow[];
}

function parseCustomEdges(rawEdges: readonly unknown[] | undefined, boxes: readonly FlowBox[]): Array<readonly [FlowBox, FlowBox]> {
  if (!Array.isArray(rawEdges) || rawEdges.length === 0) return [];
  const byId = new Map(boxes.map((b) => [b.id, b] as const));
  const seen = new Set<string>();
  const out: Array<readonly [FlowBox, FlowBox]> = [];
  for (const item of rawEdges) {
    if (typeof item !== "string") continue;
    const m = /^\s*([A-Za-z0-9_.-]+)\s*(?:->|=>|→)\s*([A-Za-z0-9_.-]+)\s*$/.exec(item);
    if (!m) continue;
    const from = byId.get(m[1]!), to = byId.get(m[2]!);
    if (!from || !to || from.id === to.id) continue;
    const k = `${from.id}->${to.id}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push([from, to]);
  }
  return out;
}

function verticalArrow(a: FlowBox, b: FlowBox, w: number): FlowArrow {
  const broken = a.kind === "error";
  if (b.index === a.index + 1) {
    const y1 = a.y + a.h + 2, y2 = b.y - 2;
    return {
      key: `${a.id}-${b.id}`,
      broken,
      d: `M ${a.cx} ${y1} L ${b.cx} ${y2} M ${b.cx - 5} ${y2 - 6} L ${b.cx} ${y2} L ${b.cx + 5} ${y2 - 6}`,
    };
  }
  const rightSide = a.index < b.index;
  const xStart = rightSide ? a.x + a.w + 2 : a.x - 2;
  const xEnd = rightSide ? b.x + b.w + 2 : b.x - 2;
  const ctrlX = rightSide ? Math.min(w - 10, a.x + a.w + 42) : Math.max(10, a.x - 42);
  const midY = ((a.cy + b.cy) / 2).toFixed(1);
  const tipDx = rightSide ? 6 : -6;
  return {
    key: `${a.id}-${b.id}`,
    broken,
    d: `M ${xStart} ${a.cy} Q ${ctrlX} ${midY} ${xEnd} ${b.cy} M ${xEnd + tipDx} ${b.cy - 4} L ${xEnd} ${b.cy} L ${xEnd + tipDx} ${b.cy + 4}`,
  };
}

function horizontalArrow(a: FlowBox, b: FlowBox, cy: number, h: number): FlowArrow {
  const broken = a.kind === "error";
  if (b.index === a.index + 1) {
    const x1 = a.x + a.w + 2, x2 = b.x - 2;
    return {
      key: `${a.id}-${b.id}`,
      broken,
      d: `M ${x1.toFixed(1)} ${cy} L ${x2.toFixed(1)} ${cy} M ${(x2 - 6).toFixed(1)} ${cy - 5} L ${x2.toFixed(1)} ${cy} L ${(x2 - 6).toFixed(1)} ${cy + 5}`,
    };
  }
  const forward = b.index > a.index;
  const yStart = forward ? a.y - 2 : a.y + a.h + 20;
  const yEnd = forward ? b.y - 2 : b.y + b.h + 20;
  const ctrlY = forward ? 12 : h - 10;
  const midX = ((a.cx + b.cx) / 2).toFixed(1);
  const tipDy = forward ? -6 : 6;
  return {
    key: `${a.id}-${b.id}`,
    broken,
    d: `M ${a.cx.toFixed(1)} ${yStart} Q ${midX} ${ctrlY} ${b.cx.toFixed(1)} ${yEnd} M ${(b.cx - 4).toFixed(1)} ${yEnd + tipDy} L ${b.cx.toFixed(1)} ${yEnd} L ${(b.cx + 4).toFixed(1)} ${yEnd + tipDy}`,
  };
}

/** Computes crisp, collision-free SVG boxes & arrows (honoring custom `edges` when provided). */
export function buildStepFlowGeometry(
  nodes: readonly CleanFlowNode[],
  layout: FlowLayout,
  rawEdges?: readonly unknown[],
): StepFlowGeometry {
  const count = Math.max(1, nodes.length);
  if (layout === "vertical") {
    const w = 368, boxW = 256, boxH = 44, gap = 30, startX = 56, startY = 18;
    const h = startY * 2 + count * boxH + Math.max(0, count - 1) * gap;
    const boxes: FlowBox[] = nodes.map((n, i) => {
      const y = startY + i * (boxH + gap);
      return { ...n, index: i, x: startX, y, w: boxW, h: boxH, cx: startX + boxW / 2, cy: y + boxH / 2 };
    });
    const custom = parseCustomEdges(rawEdges, boxes);
    const pairs = custom.length > 0 ? custom : boxes.slice(0, -1).map((a, i) => [a, boxes[i + 1]!] as const);
    return { w, h, stackSplit: false, boxes, arrows: pairs.map(([a, b]) => verticalArrow(a, b, w)) };
  }

  const boxW = count >= 5 ? 106 : 114;
  const gap = count >= 5 ? 26 : 32;
  const w = Math.max(380, 32 + count * boxW + Math.max(0, count - 1) * gap);
  const hasSkip = Array.isArray(rawEdges) && rawEdges.length > 0;
  const h = layout === "cycle" ? 206 : hasSkip ? 176 : 156;
  const boxH = 54;
  const cy = layout === "cycle" ? 70 : hasSkip ? 84 : 74;
  const totalW = count * boxW + Math.max(0, count - 1) * gap;
  const startX = Math.round((w - totalW) / 2);
  const boxes: FlowBox[] = nodes.map((n, i) => {
    const x = startX + i * (boxW + gap), y = cy - boxH / 2;
    return { ...n, index: i, x, y, w: boxW, h: boxH, cx: x + boxW / 2, cy };
  });
  const custom = parseCustomEdges(rawEdges, boxes);
  const pairs = custom.length > 0 ? custom : boxes.slice(0, -1).map((a, i) => [a, boxes[i + 1]!] as const);
  const arrows = pairs.map(([a, b]) => horizontalArrow(a, b, cy, h));
  if (layout === "cycle" && custom.length === 0 && boxes.length >= 2) {
    const last = boxes[boxes.length - 1]!, first = boxes[0]!;
    const yLoop = last.y + last.h + 22;
    arrows.push({
      key: "cycle-back",
      broken: false,
      d: `M ${last.cx.toFixed(1)} ${yLoop} Q ${(w / 2).toFixed(1)} ${h - 10} ${first.cx.toFixed(1)} ${yLoop} M ${(first.cx - 4).toFixed(1)} ${yLoop + 6} L ${first.cx.toFixed(1)} ${yLoop} L ${(first.cx + 5).toFixed(1)} ${yLoop + 5}`,
    });
  }
  return { w, h, stackSplit: count >= 4, boxes, arrows };
}
