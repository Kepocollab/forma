import { Layers, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FactReview } from "@/context/sources/factReview";
import type { ContextLang, LocalSource, SourceExcerpt } from "@/context/types";
import { getSourceCopy } from "./contextLabels";
import { displayedFactValue } from "./WorkspaceFactChoice";

export interface WorkspaceFactChipProps {
  reviews?: readonly FactReview[];
  source: LocalSource;
  excerpts: readonly SourceExcerpt[];
  lang: ContextLang;
  onRemove: (id: string) => void;
  onInspect: (id: string, trigger?: HTMLElement | null) => void;
}

export function WorkspaceFactChip({
  source,
  excerpts,
  lang,
  onRemove,
  onInspect,
  reviews,
}: WorkspaceFactChipProps) {
  const main = useRef<HTMLButtonElement>(null);
  const [removing, setRemoving] = useState(false);
  const removeTimer = useRef<number | null>(null);
  useEffect(() => () => { if (removeTimer.current !== null) window.clearTimeout(removeTimer.current); }, []);
  const handleRemove = () => {
    if (removing) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { onRemove(source.id); return; }
    setRemoving(true);
    removeTimer.current = window.setTimeout(() => { removeTimer.current = null; onRemove(source.id); }, 200);
  };
  const fr = lang === "fr";
  const picked = source.availability === "ready"
    ? excerpts.filter((entry) => entry.sourceId === source.id && entry.anchor?.kind === "workspace" && entry.selected && entry.text.trim())
    : [];
  const first = picked[0];
  const value = first ? displayedFactValue(first.label, displayedFactValue(first.label, first.text)) : "";
  const primary = first ? (value !== first.text
    ? first.label + (fr ? " : " : ": ") + value : first.text)
    : source.availability === "detached" ? (fr ? "Source détachée" : "Detached source")
      : source.availability === "error" ? (fr ? "Source illisible" : "Unreadable source")
        : (fr ? "Aucune valeur sélectionnée" : "No selected values");
  const extra = picked.length > 1 ? picked.length + (fr ? " valeurs jointes" : " values attached") : "";
  const workspace = source.title.replace(/^@/u, "");
  const origin = (fr ? "Depuis l’espace " : "From workspace ") + workspace;
  const stale = reviews?.some((item) => item.state !== "same") ?? false;
  const signal = !stale ? "" : reviews?.some((item) => item.state === "changed")
    ? (fr ? "Mise à jour disponible" : "Update available")
    : (fr ? "Source à vérifier" : "Check source");
  const name = [primary, extra, signal].filter(Boolean).join(" · ");
  return (
    <div className="fc-source-chip fc-workspace-fact-chip" data-testid={`source-chip-${source.id}`}
      data-availability={source.availability} data-removing={removing ? "true" : undefined}>
      <button ref={main} type="button" data-stale={stale} className="fc-source-chip-main forma-press"
        onClick={() => onInspect(source.id, main.current)} aria-label={name} aria-description={origin} title={origin}>
        <Layers size={15} aria-hidden className="fc-workspace-chip-icon" />
        <span className="fc-workspace-chip-copy">
          <strong>{primary}</strong>
          {(signal || extra) && <small>{signal || extra}</small>}
        </span>
      </button>
      <button type="button" className="fc-source-chip-act forma-close-x forma-press" data-testid={`source-chip-remove-${source.id}`}
        onClick={handleRemove}
        aria-label={getSourceCopy(lang).removeSource + " " + name}><X size={14} aria-hidden /></button>
    </div>
  );
}
