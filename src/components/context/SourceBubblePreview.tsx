import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { ContextLang, LocalSource, SourceExcerpt } from "@/context/types";
import { usePanelPresence } from "@/components/studio/Popup";
import { SourceBubbleBody } from "./SourceBubbleBody";
import "@/styles/attachmentBubble.css";

export interface SourceBubblePreviewProps {
  open: boolean;
  source: LocalSource | null;
  excerpts: ReadonlyArray<SourceExcerpt>;
  lang: ContextLang;
  anchorEl?: HTMLElement | null;
  onClose: () => void;
  onRemoveSource: (id: string) => void;
}

type Placement = "above" | "below";
interface Frame { left: number; top: number; placement: Placement; caretX: number }
const BUBBLE_MAX_W = 520, VIEW_MARGIN = 12, ANCHOR_GAP = 10;
const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), Math.max(min, max));

function isRichPreview(source: LocalSource): boolean {
  if (source.kind === "pdf" || source.kind === "csv" || source.kind === "video" || source.kind === "image") return true;
  const mime = source.mimeType?.trim().toLowerCase() ?? "";
  if (/\.(?:html?|svg)$/i.test(source.title) || mime === "text/html" || mime === "image/svg+xml") return true;
  const raw = source.rawText?.trimStart() ?? "";
  return /^(?:<!doctype\s+html\b|<html[\s>])/i.test(raw) || /^(?:<\?xml[\s\S]*?\?>\s*)?<svg[\s>]/i.test(raw);
}

export function SourceBubblePreview({ open, source, excerpts, lang, anchorEl, onClose }: SourceBubblePreviewProps) {
  const present = usePanelPresence(open, 200);
  const retained = useRef<{ source: LocalSource; excerpts: ReadonlyArray<SourceExcerpt>; anchorEl: HTMLElement | null } | null>(null);
  if (source) retained.current = { source, excerpts, anchorEl: anchorEl ?? null };
  const view = open && source ? { source, excerpts, anchorEl: anchorEl ?? null } : retained.current;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const anchorRef = useRef<HTMLElement | null>(anchorEl ?? null); anchorRef.current = anchorEl ?? null;
  const [frame, setFrame] = useState<Frame | null>(null);
  const viewId = view?.source.id ?? "";
  const viewAnchor = view?.anchorEl ?? null;

  useLayoutEffect(() => {
    if (!open || !viewId) return;
    const root = rootRef.current;
    if (!root) return;
    let raf = 0;
    const place = () => {
      raf = 0;
      const vw = window.innerWidth, vh = window.innerHeight;
      const rect = anchorRef.current?.isConnected ? anchorRef.current.getBoundingClientRect() : null;
      const width = root.offsetWidth || Math.min(BUBBLE_MAX_W, vw - VIEW_MARGIN * 2);
      const height = root.offsetHeight;
      const anchorX = rect ? rect.left + rect.width / 2 : vw / 2;
      const left = Math.round(clamp(rect ? anchorX - width / 2 : (vw - width) / 2, VIEW_MARGIN, vw - width - VIEW_MARGIN));
      const topEdge = rect ? rect.top : vh, bottomEdge = rect ? rect.bottom : vh;
      const above = topEdge - ANCHOR_GAP - height, below = bottomEdge + ANCHOR_GAP;
      const placeBelow = above < VIEW_MARGIN && (below + height <= vh - VIEW_MARGIN || vh - bottomEdge >= topEdge);
      const top = Math.round(clamp(placeBelow ? below : above, VIEW_MARGIN, vh - height - VIEW_MARGIN));
      const caretX = Math.round(clamp(anchorX - left, 24, width - 24));
      const placement: Placement = placeBelow ? "below" : "above";
      setFrame((prev) => (prev && prev.left === left && prev.top === top && prev.placement === placement && prev.caretX === caretX ? prev : { left, top, placement, caretX }));
    };
    const schedule = () => { if (!raf) raf = window.requestAnimationFrame(place); };
    place();
    const observer = new ResizeObserver(schedule);
    observer.observe(root);
    if (anchorRef.current) observer.observe(anchorRef.current);
    window.addEventListener("resize", schedule); window.addEventListener("scroll", schedule, true);
    return () => { observer.disconnect(); window.removeEventListener("resize", schedule); window.removeEventListener("scroll", schedule, true); if (raf) cancelAnimationFrame(raf); };
  }, [open, viewId, viewAnchor]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      event.preventDefault(); event.stopPropagation();
      closeRef.current(); anchorRef.current?.focus({ preventScroll: true });
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (rootRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      closeRef.current();
    };
    window.addEventListener("keydown", onKey, true); document.addEventListener("pointerdown", onPointer, true);
    return () => { window.removeEventListener("keydown", onKey, true); document.removeEventListener("pointerdown", onPointer, true); };
  }, [open]);

  if (!present || !view || typeof document === "undefined") return null;
  const src = view.source, closing = !open, rich = isRichPreview(src);
  const style = { left: frame?.left ?? 0, top: frame?.top ?? 0, "--fcb-caret-x": `${frame?.caretX ?? 32}px` } as CSSProperties;
  return createPortal(
    <div ref={rootRef} data-testid="source-bubble-preview" data-ready={frame ? "true" : "false"} data-closing={closing ? "true" : "false"} data-placement={frame?.placement ?? "above"} data-rich={rich ? "true" : undefined} className="fcb-root" style={style}>
      <div role="dialog" aria-label={src.title} data-testid="source-reader-drawer" data-kind={src.kind} className="fcb-surface" inert={closing}>
        <div className="fcb-body"><SourceBubbleBody key={src.id} source={src} excerpts={view.excerpts} lang={lang} /></div>
      </div>
      <span className="fcb-caret" aria-hidden="true" />
    </div>,
    document.body,
  );
}
