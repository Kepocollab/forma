import { ArrowRight, FileText, X } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import type { ContextLang, LocalSource, SourceExcerpt } from "@/context/types";
import { getSourceCopy } from "./contextLabels";
import {
  PasteExcerptModal,
  SourceAttachButton,
  WorkspaceMentionMenu,
  type MentionWorkspaceItem,
} from "./SourceAttachMenu";
import { SourceThumbChip } from "./SourceThumbChip";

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
  onSelectMention: (wsId: string) => void;
  onCloseMention: () => void;
  pastedPlainText?: string | null;
  onConvertPastedToSource?: () => void;
  onDismissPastedOffer?: () => void;
  /** Optional managed state when hosting PasteExcerptModal inside this bar. */
  pasteModalOpen?: boolean;
  onClosePasteModal?: () => void;
}

const VISIBLE_CHIP_LIMIT = 3;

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
  onRemoveSource,
  onInspectSource,
  onHoverSource,
  onLeaveSource,
  onRetrySource,
  suggestedAction,
  onTriggerSuggestedAction,
  mentionOpen,
  mentionWorkspaces,
  onSelectMention,
  onCloseMention,
  pastedPlainText,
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
  const hasPasteOffer = Boolean(pastedPlainText && pastedPlainText.trim().length > 0 && onConvertPastedToSource);
  const hasSuggested = Boolean(actionLabel && onTriggerSuggestedAction && hasSources);

  if (!hasSources && !hasPasteOffer && !mentionOpen && !pasteModalOpen) {
    return null;
  }

  const visibleSources = expanded ? sources : sources.slice(0, VISIBLE_CHIP_LIMIT);
  const hiddenCount = Math.max(0, sources.length - VISIBLE_CHIP_LIMIT);

  return (
    <div data-testid="source-composer-bar" className="fc-composer-bar">
      {mentionOpen ? (
        <WorkspaceMentionMenu
          open={mentionOpen}
          lang={lang}
          workspaces={mentionWorkspaces}
          onSelect={onSelectMention}
          onClose={onCloseMention}
        />
      ) : null}

      {hasSources ? (
        <div className="fc-chip-strip" role="list" aria-label={lang === "fr" ? "Sources jointes" : "Attached sources"}>
          {visibleSources.map((source) => (
            <div key={source.id} role="listitem" className="min-w-0">
              <SourceThumbChip
                source={source}
                excerpts={excerpts}
                lang={lang}
                onRemove={onRemoveSource}
                onInspect={onInspectSource}
                onHover={onHoverSource}
                onLeave={onLeaveSource}
                onRetry={onRetrySource}
              />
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
      ) : null}

      {hasPasteOffer || hasSuggested ? (
        <div className="fc-composer-actions">
          {hasPasteOffer && onConvertPastedToSource ? (
            <div className="fc-inline-offer" data-testid="pasted-source-offer">
              <button
                type="button"
                onClick={onConvertPastedToSource}
                className="fc-inline-offer-btn forma-press"
              >
                <FileText size={13} strokeWidth={1.8} aria-hidden="true" />
                <span>{copy.useAsSource}</span>
              </button>
              {onDismissPastedOffer ? (
                <button
                  type="button"
                  onClick={onDismissPastedOffer}
                  aria-label={copy.dismiss}
                  className="fc-inline-offer-close forma-press"
                >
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

      {onClosePasteModal && pasteModalOpen ? createPortal(
        <PasteExcerptModal
          open={pasteModalOpen}
          lang={lang}
          onClose={onClosePasteModal}
          onSubmit={onPasteTextAsSource}
        />, document.body
      ) : null}
    </div>
  );
}
