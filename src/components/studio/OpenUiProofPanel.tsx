/**
 * Verifiable OpenUI runtime & OpenUI Lang 1.0 code proof panel.
 * Embedded directly below AI provider across WorkspaceMenu, LiveConnectModal, and NativeDock.
 */
import { Check, ChevronDown, Code2, Copy } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type JSX } from "react";
import { LiveModalRow } from "@/components/LiveConnectFields";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import { LiquidTime } from "@/openui/components/outils/temps/LiquidTime";
import { formaLibrary } from "@/openui/library";
import { dispatchOpenUiCode, inspectOpenUiProof, useActiveOpenUiCode } from "@/openui/openUiProofData";
import { OpenUiMark } from "./OpenUiMark";

export interface OpenUiProofPanelProps {
  readonly lang?: "fr" | "en";
  readonly compact?: boolean;
  readonly onInspect?: () => void;
}

export function OpenUiProofPanel({ lang = "en", compact = false, onInspect }: OpenUiProofPanelProps): JSX.Element {
  const fr = lang === "fr";
  const activeCode = useActiveOpenUiCode();
  const proof = useMemo(() => inspectOpenUiProof(lang, activeCode), [lang, activeCode]);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const copyWave = useOpticalWave("positive");

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  const markCopied = () => {
    setCopied(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 1500);
  };

  const fallbackCopy = (text: string): boolean => {
    if (typeof document === "undefined") return false;
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;left:-9999px;opacity:0;";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    ta.remove();
    return ok;
  };

  const handleCopy = () => {
    if (!proof.code) return;
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(proof.code).then(markCopied, () => {
        if (fallbackCopy(proof.code)) markCopied();
        else setCopied(false);
      });
      return;
    }
    if (fallbackCopy(proof.code)) markCopied();
  };

  const handleInspect = () => {
    if (onInspect) onInspect();
    else dispatchOpenUiCode(true);
  };

  const errLabel = proof.parserErrors === 0
    ? (fr ? "0 erreur" : "0 errors")
    : (fr ? `${proof.parserErrors} erreur${proof.parserErrors > 1 ? "s" : ""}` : `${proof.parserErrors} error${proof.parserErrors > 1 ? "s" : ""}`);

  return (
    <section
      data-testid="openui-proof-panel"
      aria-label={fr ? "Preuve OpenUI Lang 1.0" : "OpenUI Lang 1.0 code proof"}
      className={`flex flex-col gap-2 text-[var(--fg)] ${compact ? "px-1.5 pt-1 pb-1.5" : "p-1"}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <div className="inline-flex min-w-0 items-center gap-1.5" data-testid="openui-proof-meta">
          <OpenUiMark size={15} />
          <span className="truncate text-[12px] font-semibold tracking-[-0.01em] text-[var(--fg)]">
            {proof.isLiveSurface ? (fr ? "Surface OpenUI active" : "Live OpenUI surface") : "OpenUI Lang 1.0"}
          </span>
        </div>
        <span
          data-testid="openui-proof-counts"
          className="text-[12px] font-medium tabular-nums text-[var(--fg-muted)]"
        >
          <LiquidTime text={String(proof.componentCount)} running={false} done={false} /> {fr ? "composants" : "components"} · {proof.groupCount} {fr ? "groupes" : "groups"}
        </span>
      </div>

      <div
        data-testid="openui-proof-stats"
        className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[12px] tabular-nums text-[var(--fg-muted)]"
      >
        <span className="font-medium text-[var(--fg)]">{errLabel}</span>
        <span>~<LiquidTime text={`${proof.savingsPct}%`} running={false} done={false} /> vs JSON · {proof.root}</span>
      </div>

      <div
        data-testid="openui-proof-packages"
        className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] leading-4 tabular-nums text-[var(--fg-muted)]"
      >
        {proof.packages.map((pkg) => (
          <span key={pkg}>{pkg}</span>
        ))}
      </div>

      <pre
        data-testid="openui-proof-code"
        className="forma-mono m-0 max-h-[144px] overflow-auto overscroll-contain rounded-[12px] border border-[var(--line)] bg-[var(--surface-alt)] px-2.5 py-2 text-[12px] leading-[1.45] text-[var(--fg)]"
      >
        <code>{proof.code}</code>
      </pre>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          data-testid="openui-proof-copy"
          data-copied={copied ? "true" : "false"}
          onPointerDown={copyWave.onPointerDown}
          onClick={(event) => { copyWave.trigger(event, "positive"); handleCopy(); }}
          className={`forma-press forma-focus-glow forma-wave-host inline-flex min-h-9 [@media(pointer:coarse)]:min-h-11 items-center gap-1.5 rounded-full border border-[var(--line-strong)] bg-[var(--surface)] px-3 text-[12px] font-medium transition-colors duration-150 ${copied ? "text-[var(--positive)]" : "text-[var(--fg)] hover:bg-[var(--surface-hover)]"}`}
        >
          <span className="forma-copy-icon" aria-hidden="true">
            <Copy size={12} strokeWidth={1.85} className="forma-copy-glyph" aria-hidden="true" />
            <Check size={12} strokeWidth={2.1} className="forma-check-glyph" aria-hidden="true" />
          </span>
          <span className="forma-label-swap">
            <span className="forma-label-swap-idle whitespace-nowrap" aria-hidden={copied || undefined}>
              {fr ? "Copier le code" : "Copy code"}
            </span>
            <span className="forma-label-swap-active whitespace-nowrap" aria-hidden={!copied || undefined}>
              {fr ? "Copié" : "Copied"}
            </span>
          </span>
        </button>

        {proof.isLiveSurface ? (
          <button
            type="button"
            data-testid="openui-proof-inspect"
            onClick={handleInspect}
            className="forma-press forma-focus-glow inline-flex min-h-9 [@media(pointer:coarse)]:min-h-11 items-center gap-1.5 rounded-full border border-[var(--line-strong)] bg-[var(--surface-alt)] px-3 text-[12px] font-medium text-[var(--fg)] transition-colors duration-150 hover:bg-[var(--surface-hover)]"
          >
            <Code2 size={13} strokeWidth={1.9} aria-hidden="true" />
            <span>{fr ? "Inspecter </>" : "Inspect live </>"}</span>
          </button>
        ) : (
          <span className="truncate text-[12px] tabular-nums text-[var(--fg-muted)]">{proof.libraryId}</span>
        )}
      </div>
    </section>
  );
}

export interface LiveOpenUiProofDisclosureProps {
  readonly open: boolean;
  readonly lang?: "fr" | "en";
  readonly onToggle: () => void;
  readonly onInspect?: () => void;
}

/** Smooth 0fr <-> 1fr disclosure row placed directly beneath the AI provider section in LiveConnectModal. */
export function LiveOpenUiProofDisclosure({ open, lang = "en", onToggle, onInspect }: LiveOpenUiProofDisclosureProps): JSX.Element {
  const fr = lang === "fr";
  const count = Object.keys(formaLibrary.components).length;
  return (
    <div data-testid="live-openui-proof" className="border-t border-[var(--line)] pt-2">
      <button
        type="button"
        data-testid="live-openui-proof-toggle"
        aria-expanded={open}
        aria-controls="live-openui-proof-panel"
        onClick={onToggle}
        className="forma-press forma-focus-glow flex min-h-11 w-full items-center justify-between gap-2 rounded-[12px] px-1.5 text-[13px] font-medium text-[var(--fg-muted)] transition-colors duration-150 hover:text-[var(--fg)]"
      >
        <span className="inline-flex min-w-0 items-center gap-2">
          <OpenUiMark size={15} />
          <span className="truncate text-[var(--fg)]">{fr ? "Preuve OpenUI" : "OpenUI code"}</span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] tabular-nums text-[var(--fg-muted)]">
          <span>{count}</span>
          <ChevronDown
            size={14}
            strokeWidth={1.8}
            aria-hidden="true"
            className={`transition-transform duration-200 [transition-timing-function:var(--ease-morph)] motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
          />
        </span>
      </button>
      <LiveModalRow open={open} compact>
        <div id="live-openui-proof-panel" className="pt-1 pb-2">
          <OpenUiProofPanel lang={lang} compact onInspect={onInspect} />
        </div>
      </LiveModalRow>
    </div>
  );
}
