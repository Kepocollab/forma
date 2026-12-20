/* Shared Drive miniature art, shimmer skeleton & GPU Copy -> Check morph for DriveTray. */
import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import { Check, Copy } from "lucide-react";
import type { DriveDocItem } from "./workspaceLogic";

export function SheetArt({ doc, fr }: { readonly doc: DriveDocItem; readonly fr: boolean }): JSX.Element {
  if (doc.kind === "sheet") {
    const cells = doc.url
      ? ["A1", "B1", "C1", "—", "—", "✓"]
      : fr
        ? ["Rev.", "2 684 €", "+400 €", "Loyer", "1 010 €", "2027"]
        : ["Rev.", "$2,684", "+$400", "Rent", "$1,010", "2027"];
    return (
      <div className="ws-pg-viz">
        <div className="ws-pg-grid">
          {cells.map((label, i) => (
            <span key={i} className={`ws-pg-cell${i === 2 || i === 5 ? " hi" : ""}`}>{label}</span>
          ))}
        </div>
        <div className="ws-pg-bars" aria-hidden="true">
          <i style={{ height: "44%" }} /><i style={{ height: "62%" }} /><i style={{ height: "78%" }} /><i style={{ height: "96%" }} />
        </div>
      </div>
    );
  }
  if (doc.kind === "pdf") {
    return (
      <div className="ws-pg-viz">
        <div className="ws-pg-lines" aria-hidden="true">
          <span style={{ width: "92%" }} /><span style={{ width: "84%" }} /><span style={{ width: "70%" }} />
        </div>
        <div className="ws-pg-pdf-row">
          <svg viewBox="0 0 80 22" width="64" height="18" aria-hidden="true">
            <path d="M4 16 Q16 4 28 14 T52 10 T76 15" fill="none" stroke={doc.accent} strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          <span className="ws-pg-pdf-tag" style={{ color: doc.accent }}>PDF</span>
        </div>
      </div>
    );
  }
  if (doc.kind === "folder") {
    return (
      <div className="ws-pg-viz">
        <div className="ws-pg-banner" style={{ background: `color-mix(in srgb, ${doc.accent} 13%, var(--ws-paper-2))` }}>
          <div className="ws-pg-banner-t" style={{ color: doc.accent }}>{doc.folder}</div>
          <div className="ws-pg-banner-bar" style={{ background: doc.accent }} />
        </div>
        <div className="ws-pg-lines" aria-hidden="true">
          <span style={{ width: "82%" }} /><span style={{ width: "58%" }} />
        </div>
      </div>
    );
  }
  return (
    <div className="ws-pg-viz">
      <div className="ws-pg-lines" aria-hidden="true">
        <span style={{ width: "88%", background: `color-mix(in srgb, ${doc.accent} 26%, transparent)` }} />
        <span style={{ width: "76%" }} /><span style={{ width: "90%" }} /><span style={{ width: "62%" }} />
      </div>
    </div>
  );
}

export function DriveSkeleton({ closing, label }: { readonly closing: boolean; readonly label: string }): JSX.Element {
  return (
    <div className="ws-drv-sheets ws-drv-loading" data-closing={closing ? "true" : undefined} aria-busy={!closing} aria-label={label}>
      {[0, 1, 2, 3].map((idx) => (
        <div key={idx} className="ws-drv-sheet ws-drv-skel forma-shimmer" data-idx={String(idx)} aria-hidden="true">
          <div className="ws-pg-bar ws-skel-bar" />
          <div className="ws-skel-line short" />
          <div className="ws-skel-line" />
          <div className="ws-skel-line med" />
          <div className="ws-skel-block" />
        </div>
      ))}
    </div>
  );
}

export function DriveCopyGlyph(): JSX.Element {
  return (
    <span className="forma-copy-icon" aria-hidden="true">
      <Copy size={12} strokeWidth={1.85} className="forma-copy-glyph" aria-hidden="true" />
      <Check size={12} strokeWidth={2.1} className="forma-check-glyph" aria-hidden="true" />
    </span>
  );
}

export function useDriveCopyId(durationMs = 1200): {
  readonly copiedId: string | null;
  readonly markCopied: (id: string) => void;
} {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const timerRef = useRef(0);

  const markCopied = useCallback((id: string) => {
    setCopiedId(id);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = 0;
      setCopiedId(null);
    }, durationMs);
  }, [durationMs]);

  useEffect(() => () => {
    window.clearTimeout(timerRef.current);
    timerRef.current = 0;
  }, []);

  return { copiedId, markCopied };
}
