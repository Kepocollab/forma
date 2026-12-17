import { Check, Copy, Download, WrapText, X } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { usePanelPresence } from "./studio/Popup";
import { CodeStream } from "./inspector/CodeStream";

export interface InspectorMetrics {
  engine: string;
  ttfcMs: number | null;
  totalMs: number | null;
  linesReceived: number;
  errorCount: number;
}

export interface OpenUiInspectorProps {
  open: boolean;
  lang?: "en" | "fr";
  summaryOnly?: boolean;
  onClose: () => void;
  code: string;
  isStreaming: boolean;
  metrics: InspectorMetrics;
  parseErrors: string[];
  /** Zero-based line indexes merged in place by `mergeStatements`. */
  highlightedLines?: ReadonlySet<number>;
}

function formatMs(value: number): string {
  return `${Math.max(0, Math.round(value))} ms`;
}

function downloadOpenUi(code: string): void {
  if (!code) return;
  const blob = new Blob([code], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "forma-workspace.openui";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function Stat({
  label,
  value,
  tone = "default",
  hint,
}: {
  label: string;
  value: string;
  tone?: "default" | "positive" | "warning";
  hint?: string;
}) {
  const toneClass =
    tone === "positive"
      ? "text-[var(--positive)]"
      : tone === "warning"
        ? "text-[var(--warning)]"
        : "text-[var(--fg)]";
  return (
    <div className="min-w-0 px-3" title={hint}>
      <dt className="truncate text-[12px] text-[var(--fg-muted)]">{label}</dt>
      <dd className={`mt-0.5 truncate text-[13px] font-medium tracking-[-0.01em] tabular-nums ${toneClass}`}>
        {value}
      </dd>
    </div>
  );
}

export function OpenUiInspector({
  open,
  lang = "en",
  summaryOnly = false,
  onClose,
  code,
  isStreaming,
  metrics,
  parseErrors,
  highlightedLines,
}: OpenUiInspectorProps) {
  const fr = lang === "fr";
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const [wrapLines, setWrapLines] = useState(true);
  const copied = copiedCode === code;
  const copyLabel = copied ? (fr ? "Copié" : "Copied") : (fr ? "Copier" : "Copy");
  const downloadLabel = fr ? "Télécharger .openui" : "Download .openui";
  const wrapLabel = fr ? "Retour ligne" : "Wrap";
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const close = useEffectEvent(onClose);
  const copyTimer = useRef<number | null>(null);
  const copyWave = useOpticalWave("positive");
  const visible = usePanelPresence(open, 300);
  const errorCount = Math.max(metrics.errorCount, parseErrors.length);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    const pane = closeRef.current?.closest("aside");
    closeRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (!document.querySelector('[role="dialog"][aria-modal="true"]')) close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (previous instanceof HTMLElement && (document.activeElement === document.body || pane?.contains(document.activeElement))) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [open]);

  useEffect(() => () => { if (copyTimer.current !== null) window.clearTimeout(copyTimer.current); }, []);

  async function handleCopy(): Promise<void> {
    if (!code || summaryOnly) return;
    try {
      setCopyFailed(false);
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopiedCode(null), 1600);
    } catch {
      setCopiedCode(null);
      setCopyFailed(true);
    }
  }

  return (
    <>
      {visible ? (
        <button
          type="button"
          aria-hidden="true"
          tabIndex={-1}
          onClick={onClose}
          data-testid="forma-inspector-scrim"
          data-closing={!open ? "true" : "false"}
          className="forma-scrim forma-backdrop-scrim fixed inset-x-0 bottom-0 top-[var(--header-h,57px)] z-[39] cursor-default md:hidden"
        />
      ) : null}
      <aside
        id="forma-inspector"
        role="complementary"
        aria-label={fr ? "Inspecteur OpenUI Lang" : "OpenUI Lang Inspector"}
        aria-hidden={!open}
        inert={!open}
        data-open={open}
        data-wrap={wrapLines ? "true" : "false"}
        className="forma-drawer-enter fixed bottom-0 right-0 top-[var(--header-h,57px)] z-40 flex w-[min(420px,calc(100vw-0.75rem))] flex-col border-l border-[var(--line)] bg-[var(--surface)]"
      >
        <div className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-[var(--line)] px-4">
          <div className="flex items-center gap-2.5">
            <span aria-hidden="true" className="forma-mono rounded-[8px] bg-[var(--surface-alt)] px-1.5 py-1 text-[12px] leading-none text-[var(--fg-muted)]">
              {"</>"}
            </span>
            <h2 className="text-[13.5px] font-medium tracking-[-0.01em] text-[var(--fg)]">OpenUI Lang</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            ref={closeRef}
            aria-label={fr ? "Fermer l’inspecteur" : "Close inspector"}
            className="forma-press forma-ghost forma-focus-glow inline-flex h-11 w-11 items-center justify-center rounded-full text-[var(--fg-muted)]"
          >
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <dl className="mx-4 mt-3 grid shrink-0 grid-cols-3 divide-x divide-[var(--line)] rounded-[16px] bg-[var(--surface-alt)] py-2.5">
          <Stat label="TTFC" hint={fr ? "Délai avant le premier composant" : "Time to first component"} value={metrics.ttfcMs === null ? "—" : formatMs(metrics.ttfcMs)} />
          <Stat label={fr ? "Caractères" : "Characters"} value={open ? Array.from(code).length.toLocaleString(fr ? "fr-FR" : "en-US") : "—"} hint={fr ? "Longueur du programme OpenUI Lang" : "Length of this OpenUI Lang program"} />
          <Stat label={fr ? "Analyse" : "Parser"} value={errorCount + " " + (fr ? (errorCount < 2 ? "erreur" : "erreurs") : (errorCount === 1 ? "error" : "errors"))} tone={errorCount === 0 ? "positive" : "warning"} />
        </dl>

        {parseErrors.length > 0 ? (
          <p role="status" className="mx-4 mt-2 max-h-24 shrink-0 overflow-auto [overflow-wrap:anywhere] rounded-[12px] bg-[var(--warning-soft)] px-3 py-2 text-[12px] leading-snug text-[var(--warning)]">
            {parseErrors[0] ?? (fr ? "Erreur d’analyse." : "Parser reported an issue.")}
          </p>
        ) : null}

        <div className="mt-3 flex min-h-0 flex-1 flex-col px-4">
          <div className="mb-1 flex flex-wrap shrink-0 items-center justify-between gap-1.5">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5 whitespace-nowrap text-[12px] text-[var(--fg-muted)]">
              <span className={isStreaming ? "forma-text-sheen" : undefined}>{isStreaming ? (fr ? "En cours" : "Streaming") : (fr ? "Flux" : "Stream")}</span>
              <span aria-hidden="true" className="text-[var(--line-strong)]">·</span>
              <span className="tabular-nums">{metrics.linesReceived} {fr ? "ligne" : "line"}{metrics.linesReceived === 1 ? "" : "s"}</span>
              {highlightedLines && highlightedLines.size > 0 ? (
                <span className="rounded-full bg-[var(--prism-warm-soft)] px-2 py-0.5 text-[12px] font-medium tabular-nums text-[var(--prism-warm)]">
                  {highlightedLines.size} {fr ? (highlightedLines.size > 1 ? "modifiées" : "modifiée") : "patched"}
                </span>
              ) : null}
            </div>
            {summaryOnly ? (
              <span className="text-[12px] text-[var(--fg-muted)]">
                {fr ? "Espace privé · résumé exportable uniquement" : "Private space · summary export only"}
              </span>
            ) : (
              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  aria-pressed={wrapLines}
                  onClick={() => setWrapLines((w) => !w)}
                  aria-label={fr ? "Activer ou couper le retour à la ligne" : "Toggle line wrap"}
                  title={wrapLabel}
                  className={`forma-press forma-ghost inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium ${wrapLines ? "text-[var(--fg)]" : "text-[var(--fg-muted)]"}`}
                >
                  <WrapText size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>{wrapLabel}</span>
                </button>
                <button
                  type="button"
                  onPointerDown={copyWave.onPointerDown}
                  onClick={(event) => { copyWave.trigger(event, "positive"); void handleCopy(); }}
                  disabled={!code}
                  className={`forma-press forma-ghost forma-wave-host inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium disabled:pointer-events-none disabled:opacity-40 ${copied ? "text-[var(--positive)]" : "text-[var(--fg-muted)]"}`}
                >
                  {copied ? <Check size={12} strokeWidth={2} aria-hidden="true" /> : <Copy size={12} strokeWidth={1.75} aria-hidden="true" />}
                  <span aria-live="polite">{copyLabel}</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadOpenUi(code)}
                  disabled={!code}
                  aria-label={downloadLabel}
                  title={downloadLabel}
                  className="forma-press forma-ghost inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium text-[var(--fg-muted)] disabled:pointer-events-none disabled:opacity-40"
                >
                  <Download size={12} strokeWidth={1.75} aria-hidden="true" />
                  .openui
                </button>
              </div>
            )}
          </div>

          {copyFailed && !summaryOnly && (
            <p role="alert" className="mb-1 text-[12px] text-[var(--warning)]">
              {fr ? "Copie impossible. Télécharge le fichier .openui." : "Could not copy. Download the .openui file instead."}
            </p>
          )}
          {visible && (!code.trim() && fr
            ? <p className="flex-1 text-[13px] text-[var(--fg-muted)]">{isStreaming ? "En attente de la première ligne…" : "Aucune ligne à afficher."}</p>
            : <CodeStream code={code} isStreaming={isStreaming} highlightedLines={highlightedLines} />)}
        </div>

        <footer className="mt-3 flex shrink-0 items-center justify-between gap-3 border-t border-[var(--line)] px-4 py-2.5 text-[12px] text-[var(--fg-muted)]">
          <span className="truncate tabular-nums">OpenUI Lang 1.0</span>
          <span className="min-w-0 truncate tabular-nums" title={metrics.engine}>
            {metrics.engine} · {metrics.totalMs === null ? "—" : formatMs(metrics.totalMs)}
          </span>
        </footer>
      </aside>
    </>
  );
}
