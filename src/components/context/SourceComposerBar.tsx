import { ArrowRight, FileText, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { PasteOffer } from "@/engine/composerDrafts";
import type { FactReview } from "@/context/sources/factReview";
import type { WorkspaceFact } from "@/context/sources/visibleFacts";
import type { ContextLang, LocalSource, SourceExcerpt } from "@/context/types";
import { usePanelPresence } from "@/components/studio/Popup";
import { LiquidValue } from "@/openui/components/interactive/interactiveMotion";
import { useChipStripFlip, useRetainedValue } from "./chipTrayMotion";
import { getSourceCopy } from "./contextLabels";
import {
  PasteExcerptModal,
  SourceAttachButton,
  WorkspaceMentionMenu,
  type MentionWorkspaceItem,
} from "./SourceAttachMenu";
import { SourceThumbChip } from "./SourceThumbChip";
import { WorkspaceFactChip } from "./WorkspaceFactChip";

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
  const sourcesPresent = usePanelPresence(hasSources, 240);
  const displaySources = useRetainedValue(hasSources, sources);
  const displayExcerpts = useRetainedValue(hasSources, excerpts);
  const hasPasteOffer = Boolean(pastedOffer && pastedOffer.text.trim().length > 0 && onConvertPastedToSource);
  const pasteOfferPresent = usePanelPresence(hasPasteOffer, 180);
  // Unsolicited actions were the loudest complaint when attaching a `.md`: the
  // tray now only proposes a sample-brief next step, never one for user files.
  const hasSuggested = Boolean(actionLabel && onTriggerSuggestedAction && isExplicitSample(sources));
  const suggestedPresent = usePanelPresence(hasSuggested, 200);
  const displayActionLabel = useRetainedValue(hasSuggested, actionLabel);
  const hasTray = hasSources || hasPasteOffer || pasteModalOpen;
  const trayPresent = usePanelPresence(hasTray, 240);
  const mentionPresent = usePanelPresence(mentionOpen, 220);
  const pasteModalPresent = usePanelPresence(pasteModalOpen, 220);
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
  const activeSources = hasSources ? sources : displaySources;
  const activeExcerpts = hasSources ? excerpts : displayExcerpts;
  const visibleSources = expanded ? activeSources : activeSources.slice(0, VISIBLE_CHIP_LIMIT);
  const hiddenCount = Math.max(0, activeSources.length - VISIBLE_CHIP_LIMIT);
  const chipStripRef = useChipStripFlip(
    `${visibleSources.map((s) => s.id).join("|")}:${expanded ? "1" : "0"}:${hiddenCount}`,
  );
  const showChipBlock = (hasSources || sourcesPresent) && activeSources.length > 0;

  return (
    <>
      {mention}
      {trayPresent ? (
    <div className="fcb-tray-collapse" data-open={hasTray ? "true" : "false"}>
      <div className="fcb-tray-inner">
    <div data-testid="source-composer-bar" className="fc-composer-bar">

      {showChipBlock ? (
        <div className={fileAction ? "fs-file-tools" : undefined} inert={!hasSources || undefined}>
        <div ref={chipStripRef} className="fc-chip-strip fcb-chip-strip" role="list" data-count={visibleSources.length}
          data-closing={!hasSources ? "true" : undefined} aria-label={lang === "fr" ? "Sources jointes" : "Attached sources"}>
          {visibleSources.map((source) => (
            <div key={source.id} role="listitem" data-flip-id={source.id} className="min-w-0">
              {source.kind === "workspace" ? <WorkspaceFactChip source={source} excerpts={activeExcerpts} lang={lang} reviews={factReviews?.get(source.id)}
                onRemove={onRemoveSource} onInspect={onInspectSource} /> : <SourceThumbChip
                source={source}
                excerpts={activeExcerpts}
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
              data-flip-id="__overflow__"
              data-testid="source-overflow-toggle"
              aria-expanded={expanded}
              disabled={!hasSources}
              onClick={() => setExpanded((prev) => !prev)}
              className="fc-overflow-chip forma-press tabular-nums"
            >
              {expanded ? (lang === "fr" ? "Réduire" : "Less") : <LiquidValue text={`+${hiddenCount}`} />}
            </button>
          ) : null}
        </div>
        {fileAction}
        </div>
      ) : null}

      {pasteOfferPresent || suggestedPresent ? (
        <div className="fc-composer-actions">
          {pasteOfferPresent && onConvertPastedToSource ? (
            <div className="fc-inline-offer" data-testid="pasted-source-offer" data-closing={!hasPasteOffer ? "true" : undefined} aria-hidden={!hasPasteOffer || undefined} inert={!hasPasteOffer || undefined}>
              <button type="button" disabled={!hasPasteOffer} onClick={hasPasteOffer ? onConvertPastedToSource : undefined} className="fc-inline-offer-btn forma-press">
                <FileText size={13} strokeWidth={1.8} aria-hidden="true" />
                <span>{copy.useAsSource}</span>
              </button>
              {onDismissPastedOffer ? (
                <button type="button" disabled={!hasPasteOffer} onClick={hasPasteOffer ? onDismissPastedOffer : undefined} aria-label={copy.dismiss} className="fc-inline-offer-close forma-close-x forma-press">
                  <X size={12} strokeWidth={2} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          ) : null}

          {suggestedPresent && onTriggerSuggestedAction && displayActionLabel ? (
            <button
              type="button"
              data-testid="source-suggested-action"
              data-closing={!hasSuggested ? "true" : undefined}
              aria-hidden={!hasSuggested || undefined}
              disabled={!hasSuggested}
              onClick={hasSuggested ? onTriggerSuggestedAction : undefined}
              className="fc-suggested-pill forma-press"
            >
              <span>{displayActionLabel}</span>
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
