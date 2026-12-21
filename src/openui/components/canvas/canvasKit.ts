/**
 * Shared palette, XSS-safe SVG path sanitization, streaming ElementNode reading,
 * and clipboard/reduced-motion helpers for the 8 TRAIT Canvas OpenUI primitives.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { isElementNode } from "@openuidev/lang-core";
import { z } from "zod";

/** SSR-safe layout effect to initialize SVG stroke dashes before first browser paint (0 flash). */
export const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export const CANVAS_INK_VALUES = ["amber", "prussian", "terra", "forest", "verm", "ink"] as const;
export type CanvasInk = (typeof CANVAS_INK_VALUES)[number];
export const CanvasInkSchema = z.enum(CANVAS_INK_VALUES);

const INK_VAR_MAP: Readonly<Record<CanvasInk, string>> = {
  amber: "var(--ink-amber)",
  prussian: "var(--ink-steel)",
  terra: "var(--ink-iris)",
  forest: "var(--ink-teal)",
  verm: "var(--ink-coral)",
  ink: "var(--fg)",
};

export function isCanvasInk(raw: unknown): raw is CanvasInk {
  return typeof raw === "string" && (CANVAS_INK_VALUES as readonly string[]).includes(raw);
}

export function resolveCanvasInk(raw: unknown, fallback: CanvasInk = "prussian"): CanvasInk {
  return isCanvasInk(raw) ? raw : fallback;
}

export function canvasInkVar(ink: CanvasInk): string {
  return INK_VAR_MAP[ink];
}

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const MAX_PATH_CHARS = 4000;
const MAX_PATH_TOKENS = 420;
const PATH_NUM_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/;
const UNSAFE_PATH_CHARS_RE = /[^MmLlHhVvCcSsQqTtAaZz0-9eE.+\-,\s]/;
const PATH_CMD_ARITY: Readonly<Record<string, number>> = {
  M: 2, L: 2, T: 2, Q: 4, S: 4, C: 6, A: 7, H: 1, V: 1, Z: 0,
};

/**
 * Strict SVG 2 `d` path parser & whitelist with exact numeric arity per command
 * (`M/L/T=2, Q/S=4, C=6, A=7, H/V=1, Z=0`) and spec-compliant compact arc flags (`0|1`).
 * Rejects any HTML/script/URI injection, stray characters, or truncated geometry.
 */
export function sanitizeInkPath(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const s = raw.trim();
  if (!s || s.length > MAX_PATH_CHARS || UNSAFE_PATH_CHARS_RE.test(s)) return "";
  const out: string[] = [];
  let i = 0;
  let cmd = "";
  let argCount = 0;
  const skipSep = (allowComma: boolean) => {
    let commas = 0;
    while (i < s.length) {
      const ch = s[i]!;
      if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") { i += 1; continue; }
      if (allowComma && ch === "," && commas === 0) { commas = 1; i += 1; continue; }
      break;
    }
  };
  const flushCmd = (): boolean => {
    if (!cmd) return true;
    const arity = PATH_CMD_ARITY[cmd.toUpperCase()];
    if (arity === undefined) return false;
    return arity === 0 ? argCount === 0 : argCount >= arity && argCount % arity === 0;
  };
  while (i < s.length) {
    skipSep(argCount > 0);
    if (i >= s.length) break;
    if (out.length >= MAX_PATH_TOKENS) return "";
    const ch = s[i]!;
    if (Object.hasOwn(PATH_CMD_ARITY, ch.toUpperCase())) {
      if (!cmd && ch !== "M" && ch !== "m") return "";
      if (!flushCmd()) return "";
      cmd = ch;
      argCount = 0;
      out.push(ch);
      i += 1;
      continue;
    }
    if (!cmd) return "";
    if ((cmd === "A" || cmd === "a") && (argCount % 7 === 3 || argCount % 7 === 4)) {
      if (ch !== "0" && ch !== "1") return "";
      out.push(ch);
      argCount += 1;
      i += 1;
      continue;
    }
    const m = PATH_NUM_RE.exec(s.slice(i));
    if (!m) return "";
    const num = Number(m[0]);
    if (!Number.isFinite(num) || Math.abs(num) > 10_000) return "";
    out.push(m[0]);
    argCount += 1;
    i += m[0].length;
    if (i < s.length && (s[i] === "e" || s[i] === "E")) return "";
  }
  if (!flushCmd() || out.length < 3) return "";
  return out.join(" ");
}

/** Reads typed child ElementNode props synchronously (SSR + streaming safe). */
export function readElementProps<T>(nodes: unknown, expectedName: string): T[] {
  if (!Array.isArray(nodes)) return [];
  const out: T[] = [];
  for (const node of nodes) {
    if (!isElementNode(node)) continue;
    if (node.typeName !== expectedName) continue;
    if (node.props && typeof node.props === "object") out.push(node.props as unknown as T);
  }
  return out;
}

export function clampNum(val: number, lo: number, hi: number): number {
  if (!Number.isFinite(val)) return lo;
  return Math.min(hi, Math.max(lo, val));
}

export function cleanText(raw: unknown, max = 280): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

export function formatCanvasNum(value: number, lang: "fr" | "en", maxDecimals = 2): string {
  if (!Number.isFinite(value)) return "0";
  const rounded = Math.abs(value) >= 100
    ? Math.round(value * 10) / 10
    : Math.round(value * 10 ** maxDecimals) / 10 ** maxDecimals;
  const fixed = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(maxDecimals).replace(/\.?0+$/, "");
  return lang === "fr" ? fixed.replace(".", ",") : fixed;
}

export async function copyCanvasText(text: string): Promise<boolean> {
  const clean = text.trim();
  if (!clean || typeof navigator === "undefined" || !navigator.clipboard?.writeText) return false;
  try {
    await navigator.clipboard.writeText(clean);
    return true;
  } catch {
    return false;
  }
}

/** Shared 1-click clipboard copy state with automatic unmount timer cleanup. */
export function useCanvasCopy(resetMs = 1400): { readonly copiedKey: string; readonly copy: (text: string, key?: string) => void } {
  const [copiedKey, setCopiedKey] = useState("");
  const timerRef = useRef<number | null>(null);
  useEffect(() => () => { if (timerRef.current !== null) window.clearTimeout(timerRef.current); }, []);
  const copy = useCallback((text: string, key = "default") => {
    const clean = text.trim();
    if (!clean) return;
    void copyCanvasText(clean);
    setCopiedKey(key);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => { timerRef.current = null; setCopiedKey(""); }, resetMs);
  }, [resetMs]);
  return { copiedKey, copy };
}

/** 120 Hz exponentially-damped GPU `translate3d` reticle driver (`0%` rAF at rest, instant under reduced motion). */
export function useDampedReticle(
  target: { readonly x: number; readonly y: number } | null,
  refs: {
    readonly xLine: RefObject<SVGLineElement | null>;
    readonly yLine: RefObject<SVGLineElement | null>;
    readonly ring: RefObject<SVGCircleElement | null>;
  },
): void {
  const curRef = useRef<{ x: number; y: number } | null>(null);
  const apply = (x: number, y: number) => {
    const fx = x.toFixed(2), fy = y.toFixed(2);
    if (refs.xLine.current) refs.xLine.current.style.transform = `translate3d(${fx}px, 0, 0)`;
    if (refs.yLine.current) refs.yLine.current.style.transform = `translate3d(0, ${fy}px, 0)`;
    if (refs.ring.current) refs.ring.current.style.transform = `translate3d(${fx}px, ${fy}px, 0)`;
  };
  useIsomorphicLayoutEffect(() => {
    if (!target) { curRef.current = null; return; }
    if (!curRef.current || prefersReducedMotion()) {
      curRef.current = { x: target.x, y: target.y };
      apply(target.x, target.y);
    }
  }, [target?.x, target?.y]);
  useEffect(() => {
    if (!target) return;
    const cur = curRef.current;
    if (!cur || prefersReducedMotion() || (Math.abs(target.x - cur.x) <= 0.15 && Math.abs(target.y - cur.y) <= 0.15)) {
      curRef.current = { x: target.x, y: target.y };
      apply(target.x, target.y);
      return;
    }
    let raf = 0, last = 0;
    const step = (now: number) => {
      raf = 0;
      const dt = last ? Math.min(0.05, Math.max(0.004, (now - last) / 1000)) : 0.016;
      last = now;
      const alpha = 1 - Math.exp(-dt * 18);
      cur.x += (target.x - cur.x) * alpha;
      cur.y += (target.y - cur.y) * alpha;
      if (Math.abs(target.x - cur.x) <= 0.15 && Math.abs(target.y - cur.y) <= 0.15) {
        cur.x = target.x; cur.y = target.y; apply(cur.x, cur.y); return;
      }
      apply(cur.x, cur.y);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => { if (raf) cancelAnimationFrame(raf); };
  }, [target?.x, target?.y]);
}
