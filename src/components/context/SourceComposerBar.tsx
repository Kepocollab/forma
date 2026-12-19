import { ArrowRight, FileText, Layers, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { PasteOffer } from "@/engine/composerDrafts";
import type { FactReview } from "@/context/sources/factReview";
import type { WorkspaceFact } from "@/context/sources/visibleFacts";
import type { ContextLang, LocalSource, SourceExcerpt } from "@/context/types";
import { usePanelPresence } from "@/components/studio/Popup";
import { getSourceCopy } from "./contextLabels";
import {
  PasteExcerptModal,
  SourceAttachButton,
  WorkspaceMentionMenu,
  type MentionWorkspaceItem,
} from "./SourceAttachMenu";
import { SourceThumbChip } from "./SourceThumbChip";
import { displayedFactValue } from "./WorkspaceMentionChooser";

export { PasteExcerptModal, SourceAttachButton, WorkspaceMentionMenu };
export type { MentionWorkspaceItem };

export interface SourceSuggestedAction {
  id?: string;
  label: string;
}

export interface SourceComposerBarProps {
  sources: ReadonlyArray<LocalSource>;
  excerpts: ReadonlyArray<SourceExcerpt>;
  lang: ContextLang;
  isHome: boolean;
  fileAction?: ReactNode;
  onAddFiles: (files: FileList) => void;
  onPasteTextAsSource: (text: string, meta?: { title?: string; author?: string }) => void;
  onOpenPasteModal: () => void;
  onOpenWorkspaceMention: () => void;
  onTrySampleBrief?: () => void;
  onRemoveSource: (id: string) => void;
  onInspectSource: (id: string, triggerEl?: HTMLElement | null) => void;
  onHoverSource?: (id: string, rect: DOMRect) => void;
  onLeaveSource?: () => void;
  onRetrySource?: (id: string) => void;
  suggestedAction?: SourceSuggestedAction | string | null;
  onTriggerSuggestedAction?: () => void;
  mentionOpen: boolean;
  mentionWorkspaces: ReadonlyArray<MentionWorkspaceItem>;
  factReviews?: ReadonlyMap<string, readonly FactReview[]>;
  getMentionFacts?: (id: string) => readonly WorkspaceFact[];
  onSelectMention: (wsId: string, chosen: readonly WorkspaceFact[]) => boolean | void;
  onCloseMention: () => void;
  pastedPlainText?: string | null;
  pastedOffer?: PasteOffer | null;
  onConvertPastedToSource?: () => void | boolean;
  onDismissPastedOffer?: () => void;
  /** Optional managed state when hosting PasteExcerptModal inside this bar. */
  pasteModalOpen?: boolean;
  onClosePasteModal?: () => void;
}

const VISIBLE_CHIP_LIMIT = 3;

/** Only the explicit synthetic sample brief may suggest a next surface.
 * A user's own attachment (`.md`, `.txt`, CSV…) stays a calm pill with
 * zero unsolicited banners, whatever the dispatcher computes locally. */
const SAMPLE_TITLE = /\s\((?:exemple|sample)\)$/iu;
function isExplicitSample(sources: ReadonlyArray<LocalSource>): boolean {
  const only = sources.length === 1 ? sources[0] : undefined;
  return Boolean(only) && SAMPLE_TITLE.test((only?.title ?? "").trim());
}

function WorkspaceFactChip({ source, excerpts, lang, onRemove, onInspect, reviews }: {
  reviews?: readonly FactReview[];
  source: LocalSource; excerpts: readonly SourceExcerpt[]; lang: ContextLang;
  onRemove: (id: string) => void; onInspect: (id: string, trigger?: HTMLElement | null) => void;
}) {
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
    ? excerpts.filter(entry => entry.sourceId === source.id && entry.anchor?.kind === "workspace" && entry.selected && entry.text.trim())
    : [];
  const first = picked[0];
  const value = first ? displayedFactValue(first.label, displayedFactValue(first.label,first.text)) : "";
  const primary = first ? (value !== first.text
    ? first.label + (fr ? " : " : ": ") + value : first.text)
    : source.availability === "detached" ? fr ? "Source détachée" : "Detached source"
    : source.availability === "error" ? fr ? "Source illisible" : "Unreadable source"
    : fr ? "Aucune valeur sélectionnée" : "No selected values";
  const extra = picked.length > 1 ? picked.length + (fr ? " valeurs jointes" : " values attached") : "";
  const workspace = source.title.replace(/^@/u,"");
  const origin = (fr ? "Depuis l’espace " : "From workspace ") + workspace;
  const stale=reviews?.some(item=>item.state!=="same") ?? false;
  const signal=!stale ? "" : reviews?.some(item=>item.state==="changed")
    ? fr ? "Mise à jour disponible" : "Update available"
    : fr ? "Source à vérifier" : "Check source";
  const name = [primary,extra,signal].filter(Boolean).join(" · ");
  return <div className="fc-source-chip fc-workspace-fact-chip" data-testid={`source-chip-${source.id}`}
    data-availability={source.availability} data-removing={removing ? "true" : undefined}>
    <button ref={main} type="button" data-stale={stale} className="fc-source-chip-main forma-press"
      onClick={() => onInspect(source.id,main.current)} aria-label={name} aria-description={origin} title={origin}>
      <Layers size={15} aria-hidden className="fc-workspace-chip-icon" />
      <span className="fc-workspace-chip-copy">
        <strong>{primary}</strong>
        {(signal || extra) && <small>{signal || extra}</small>}
      </span>
    </button>
    <button type="button" className="fc-source-chip-act forma-press" data-testid={`source-chip-remove-${source.id}`}
      onClick={handleRemove}
      aria-label={getSourceCopy(lang).removeSource + " " + name}><X size={14} aria-hidden /></button>
  </div>;
}

/**
 * Shared local-source tray rendered strictly ABOVE the prompt bar on HomeCanvas
 * and CommandDock. Returns `null` when idle (0 sources, no pasted-text offer,
 * no mention menu, no modal) so default Home/Dock geometry stays at 0px delta.
 */
export function SourceComposerBar({
  sources,
  excerpts,
  lang,
  onPasteTextAsSource,
  fileAction,
  onRemoveSource,
  onInspectSource,
  onHoverSource,
  onLeaveSource,
  onRetrySource,
  suggestedAction,
  onTriggerSuggestedAction,
  mentionOpen,
  mentionWorkspaces, factReviews,
  getMentionFacts,
  onSelectMention,
  onCloseMention,
  pastedOffer,
  onConvertPastedToSource,
  onDismissPastedOffer,
  pasteModalOpen = false,
  onClosePasteModal,
}: SourceComposerBarProps) {
  const copy = getSourceCopy(lang);
  const [expanded, setExpanded] = useState(false);

  const actionLabel =
    typeof suggestedAction === "string"
      ? suggestedAction.trim()
      : suggestedAction?.label.trim() ?? "";

  const hasSources = sources.length > 0;
  const hasPasteOffer = Boolean(pastedOffer && pastedOffer.text.trim().length > 0 && onConvertPastedToSource);
  const pasteOfferPresent = usePanelPresence(hasPasteOffer, 180);
  // Unsolicited actions were the loudest complaint when attaching a `.md`: the
  // tray now only proposes a sample-brief next step, never one for user files.
  const hasSuggested = Boolean(actionLabel && onTriggerSuggestedAction && isExplicitSample(sources));
  const hasTray = hasSources || hasPasteOffer || pasteModalOpen;
  const trayPresent = usePanelPresence(hasTray, 240);
  const mentionPresent = usePanelPresence(mentionOpen, 220);
  const pasteModalPresent = usePanelPresence(pasteModalOpen, 220);
  // Bump the key on each fresh open so WorkspaceMentionMenu resets its internal leave refs.
  const [mentionSession, setMentionSession] = useState({ open: mentionOpen, key: 0 });
  if (mentionSession.open !== mentionOpen) {
    setMentionSession({
      open: mentionOpen,
      key: mentionOpen ? mentionSession.key + 1 : mentionSession.key,
    });
  }

  const mention = mentionPresent ? (
    <WorkspaceMentionMenu
      key={mentionSession.key}
      open={mentionOpen}
      lang={lang}
      workspaces={mentionWorkspaces}
      getFacts={getMentionFacts}
      onSelect={onSelectMention}
      onClose={onCloseMention}
    />
  ) : null;
  const visibleSources = expanded ? sources : sources.slice(0, VISIBLE_CHIP_LIMIT);
  const hiddenCount = Math.max(0, sources.length - VISIBLE_CHIP_LIMIT);

  return (
    <>
      {mention}
      {trayPresent ? (
    <div className="fcb-tray-collapse" data-open={hasTray ? "true" : "false"}>
      <div className="fcb-tray-inner">
    <div data-testid="source-composer-bar" className="fc-composer-bar">

      {hasSources ? (
        <div className={fileAction ? "fs-file-tools" : undefined}>
        <div className="fc-chip-strip fcb-chip-strip" role="list" data-count={visibleSources.length} aria-label={lang === "fr" ? "Sources jointes" : "Attached sources"}>
          {visibleSources.map((source) => (
            <div key={source.id} role="listitem" className="min-w-0">
              {source.kind === "workspace" ? <WorkspaceFactChip source={source} excerpts={excerpts} lang={lang} reviews={factReviews?.get(source.id)}
                onRemove={onRemoveSource} onInspect={onInspectSource} /> : <SourceThumbChip
                source={source}
                excerpts={excerpts}
                lang={lang}
                onRemove={onRemoveSource}
                onInspect={onInspectSource}
                onHover={onHoverSource}
                onLeave={onLeaveSource}
                onRetry={onRetrySource}
              />}
            </div>
          ))}

          {hiddenCount > 0 ? (
            <button
              type="button"
              data-testid="source-overflow-toggle"
              aria-expanded={expanded}
              onClick={() => setExpanded((prev) => !prev)}
              className="fc-overflow-chip forma-press tabular-nums"
            >
              {expanded ? (lang === "fr" ? "Réduire" : "Less") : `+${hiddenCount}`}
            </button>
          ) : null}
        </div>
        {fileAction}
        </div>
      ) : null}

      {pasteOfferPresent || hasSuggested ? (
        <div className="fc-composer-actions">
          {pasteOfferPresent && onConvertPastedToSource ? (
            <div className="fc-inline-offer" data-testid="pasted-source-offer" data-closing={!hasPasteOffer ? "true" : undefined} aria-hidden={!hasPasteOffer || undefined} inert={!hasPasteOffer || undefined}>
              <button type="button" disabled={!hasPasteOffer} onClick={hasPasteOffer ? onConvertPastedToSource : undefined} className="fc-inline-offer-btn forma-press">
                <FileText size={13} strokeWidth={1.8} aria-hidden="true" />
                <span>{copy.useAsSource}</span>
              </button>
              {onDismissPastedOffer ? (
                <button type="button" disabled={!hasPasteOffer} onClick={hasPasteOffer ? onDismissPastedOffer : undefined} aria-label={copy.dismiss} className="fc-inline-offer-close forma-press">
                  <X size={12} strokeWidth={2} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          ) : null}

          {hasSuggested && onTriggerSuggestedAction ? (
            <button
              type="button"
              data-testid="source-suggested-action"
              onClick={onTriggerSuggestedAction}
              className="fc-suggested-pill forma-press"
            >
              <span>{actionLabel}</span>
              <ArrowRight size={13} strokeWidth={2} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}

      {onClosePasteModal && pasteModalPresent ? createPortal(
        <PasteExcerptModal
          open={pasteModalOpen}
          lang={lang}
          onClose={onClosePasteModal}
          onSubmit={onPasteTextAsSource}
        />, document.body
      ) : null}
    </div>
      </div>
    </div>
      ) : null}
    </>
  );
}
