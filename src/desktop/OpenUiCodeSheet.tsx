/* Live OpenUI Lang 1.0 stream & reactive $state inspector for desktop surfaces (Warm Atelier). */
import { Check, Copy, X } from "lucide-react";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX } from "react";
import { createPortal } from "react-dom";
import { usePanelPresence } from "@/components/studio/Popup";
import { estimateTokenSavings } from "@/engine/metrics";
import { clearActiveOpenUiCode, publishActiveOpenUiCode } from "@/openui/openUiProofData";
import {
  collectStateEntries,
  isReducedMotion,
  pickCodeSheetSide,
  readVisibleWidgetRects,
  summarizeStateValue,
  tokenizeLine,
  useLiveRowFlashes,
  type StateEntry,
} from "./openUiCodeSheetHelpers";
import "@/styles/openuiCodeSheet.css";

export { pickCodeSheetSide, summarizeStateValue };

const CODE_SHEET_HIGHER_ESC_SEL =
  '.forma-modal-sheet:not([data-closing="true"]), .sf-modal-backdrop:not([data-closing="true"]), .fs-popup:not([data-closing="true"]), .forma-select-menu:not([data-closing="true"]), .outil-dp:not([data-closing="true"]), .outil-ctx-menu:not([data-closing]), .lasso-surface[data-resizing="true"], .wd-menu:not([data-closing="true"]), .wd-start:not([data-closing="true"])';

export const OPENUI_CODE_EVENT = "forma:openui-code";

export interface OpenUiCodeSheetProps {
  readonly open: boolean;
  readonly code: string;
  readonly streaming: boolean;
  readonly state: Readonly<Record<string, unknown>>;
  readonly lang: "fr" | "en";
  readonly onClose: () => void;
  readonly onRequestOpen?: (open: boolean) => void;
}

/** Calm, hairline-framed sheet showing the live OpenUI Lang 1.0 stream and reactive $state updates. */
export function OpenUiCodeSheet({ open, code, streaming, state, lang, onClose, onRequestOpen }: OpenUiCodeSheetProps): JSX.Element | null {
  const fr = lang === "fr";
  const visible = open && (code.trim().length > 0 || streaming);
  const present = usePanelPresence(visible, 200);
  const [copied, setCopied] = useState(false);
  const [side, setSide] = useState<"right" | "left">("right");

  const sheetRef = useRef<HTMLElement | null>(null);
  const bodyRef = useRef<HTMLPreElement | null>(null);
  const copyTimerRef = useRef(0);
  const sideRef = useRef<"right" | "left">(side);
  const prevSideRef = useRef<"right" | "left">(side);
  const prevLeftRef = useRef<number | null>(null);
  const wasVisibleRef = useRef(false);
  const flipAnimRef = useRef<Animation | null>(null);
  const proofKeyRef = useRef<symbol | null>(null);
  if (proofKeyRef.current === null) proofKeyRef.current = Symbol("openui-sheet");

  const onRequestOpenRef = useRef(onRequestOpen);
  onRequestOpenRef.current = onRequestOpen;
  const hasRequestOpen = Boolean(onRequestOpen);
  const proofInspect = useMemo(
    () => (hasRequestOpen ? (next: boolean) => onRequestOpenRef.current?.(next) : undefined),
    [hasRequestOpen],
  );

  useEffect(() => {
    const key = proofKeyRef.current!;
    publishActiveOpenUiCode(key, code, proofInspect);
    return () => clearActiveOpenUiCode(key);
  }, [code, proofInspect]);

  const lines = useMemo(() => {
    const trimmed = code.replace(/\r\n/g, "\n").trimEnd();
    return trimmed ? trimmed.split("\n") : [];
  }, [code]);

  const tokenSavingsPct = useMemo(() => estimateTokenSavings(code.trim()), [code]);
  const stateEntries = useMemo(() => collectStateEntries(state, fr), [state, fr]);
  const { lineFlashes, stateFlashes } = useLiveRowFlashes(visible, lines, stateEntries);

  const hasState = stateEntries.length > 0;
  const statePresent = usePanelPresence(hasState, 230);
  const [cachedState, setCachedState] = useState<readonly StateEntry[]>(stateEntries);
  if (hasState && cachedState !== stateEntries) setCachedState(stateEntries);
  const shownStateEntries = hasState ? stateEntries : (statePresent ? cachedState : []);

  useEffect(() => {
    const el = bodyRef.current;
    if (el && streaming) el.scrollTop = el.scrollHeight;
  }, [code, streaming]);

  useEffect(() => () => window.clearTimeout(copyTimerRef.current), []);

  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.key !== "Escape") return;
      if (typeof document !== "undefined" && document.querySelector(CODE_SHEET_HIGHER_ESC_SEL)) return;
      e.preventDefault(); e.stopPropagation(); onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [visible, onClose]);

  useLayoutEffect(() => {
    if (!visible) {
      wasVisibleRef.current = false;
      prevLeftRef.current = null;
      flipAnimRef.current?.cancel();
      flipAnimRef.current = null;
      return;
    }
    let rafId = 0;
    const updateSide = (allowFlip: boolean) => {
      const next = pickCodeSheetSide(
        window.innerWidth,
        window.innerHeight,
        readVisibleWidgetRects(),
        document.documentElement.dataset.shell === "native",
      );
      if (next === sideRef.current) return;
      prevLeftRef.current = allowFlip && sheetRef.current ? sheetRef.current.getBoundingClientRect().left : null;
      sideRef.current = next;
      setSide(next);
    };
    updateSide(wasVisibleRef.current);
    wasVisibleRef.current = true;
    const onRelayout = () => {
      if (rafId) return;
      rafId = typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => { rafId = 0; updateSide(true); })
        : (updateSide(true), 0);
    };
    window.addEventListener("resize", onRelayout, { passive: true });
    window.addEventListener("forma:draw-handoff-done", onRelayout);
    window.addEventListener("forma:hit-regions-dirty", onRelayout);
    return () => {
      window.removeEventListener("resize", onRelayout);
      window.removeEventListener("forma:draw-handoff-done", onRelayout);
      window.removeEventListener("forma:hit-regions-dirty", onRelayout);
      if (rafId && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
    };
  }, [visible]);

  useLayoutEffect(() => {
    const prevSide = prevSideRef.current;
    prevSideRef.current = side;
    const fromLeft = prevLeftRef.current;
    prevLeftRef.current = null;
    flipAnimRef.current?.cancel();
    flipAnimRef.current = null;
    if (!visible || prevSide === side || fromLeft === null) return;
    const el = sheetRef.current;
    if (!el || typeof el.animate !== "function" || isReducedMotion()) return;
    const dx = Math.round(fromLeft - el.getBoundingClientRect().left);
    if (Math.abs(dx) < 1) return;
    const anim = el.animate(
      [{ transform: `translate3d(${dx}px, 0, 0)` }, { transform: "translate3d(0, 0, 0)" }],
      { duration: 280, easing: "cubic-bezier(0.45, 0, 0.15, 1)" },
    );
    flipAnimRef.current = anim;
    return () => {
      anim.cancel();
      if (flipAnimRef.current === anim) flipAnimRef.current = null;
    };
  }, [side, visible]);

  if (!present) return null;

  const handleCopy = () => {
    if (!code.trim()) return;
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(true);
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1400);
    }, () => undefined);
  };

  const sheet = (
    <aside
      ref={sheetRef}
      className="oui-sheet"
      data-testid="openui-code-sheet"
      data-side={side}
      data-native-hit=""
      data-streaming={streaming ? "true" : "false"}
      data-closing={!visible || undefined}
      inert={!visible || undefined}
      aria-label="OpenUI Lang"
    >
      <div className="oui-sheet-head">
        <div className="oui-sheet-lead">
          <span className="oui-sheet-title">OpenUI Lang</span>
          {lines.length > 0 ? (
            <span className="oui-sheet-meta" data-testid="openui-code-metrics">
              {`${lines.length} ${fr ? (lines.length > 1 ? "lignes" : "ligne") : (lines.length > 1 ? "lines" : "line")}${tokenSavingsPct > 0 ? ` · −${tokenSavingsPct}% vs JSON` : ""}`}
            </span>
          ) : null}
        </div>
        <div className="oui-sheet-actions">
          <button
            type="button"
            className="oui-sheet-btn"
            data-copied={copied ? "true" : undefined}
            onClick={handleCopy}
            disabled={!code.trim()}
            aria-label={copied ? (fr ? "Copié" : "Copied") : (fr ? "Copier OpenUI Lang" : "Copy OpenUI Lang")}
          >
            <span className="forma-copy-icon" style={{ width: 13, height: 13 }} aria-hidden="true">
              <Copy size={13} strokeWidth={1.85} className="forma-copy-glyph" />
              <Check size={13} strokeWidth={2.2} className="forma-check-glyph" />
            </span>
          </button>
          <button
            type="button"
            className="oui-sheet-btn forma-close-x"
            data-testid="openui-code-close"
            onClick={onClose}
            aria-label={fr ? "Fermer" : "Close"}
          >
            <X size={13} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </div>
      <pre ref={bodyRef} className="oui-sheet-code" data-testid="openui-code-lines">
        {lines.map((line, i) => {
          const flash = lineFlashes.get(i);
          return (
            <div key={i} className={flash ? "oui-line oui-row-flash" : "oui-line"} data-flash={flash}>
              {tokenizeLine(line).map((tok, j) => (
                tok.kind === "plain" ? <Fragment key={j}>{tok.text}</Fragment> : <span key={j} className={`oui-tok-${tok.kind}`}>{tok.text}</span>
              ))}
            </div>
          );
        })}
        {streaming ? <span className="oui-caret" aria-hidden="true" /> : null}
      </pre>
      <div className="oui-sheet-state-wrap" data-open={hasState ? "true" : "false"} aria-hidden={!hasState || undefined}>
        <div className="oui-sheet-state-inner">
          <div className="oui-sheet-state" data-testid={hasState ? "openui-code-state" : undefined}>
            {shownStateEntries.map((entry) => {
              const flash = stateFlashes.get(entry.key);
              return (
                <div key={entry.key} className={flash ? "oui-state-row oui-row-flash" : "oui-state-row"} data-flash={flash}>
                  <span className="oui-tok-var">{entry.key}</span>
                  <span className="oui-state-val">{entry.summary}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </aside>
  );

  return typeof document !== "undefined" && document.body ? createPortal(sheet, document.body) : sheet;
}
