import type { ClipboardEvent } from "react";
import {
  ProvenancePopover,
  RemoteConsentModal,
  SourceHoverPreview,
  SourceReaderDrawer,
  type SourceComposerBarProps,
} from "@/components/context";
import { SourceBubblePreview } from "@/components/context/SourceBubblePreview";
import type { useContextWorkspace } from "@/hooks/useContextWorkspace";

type ContextHook = ReturnType<typeof useContextWorkspace>;

export function buildComposerProps(ctx: ContextHook): Omit<SourceComposerBarProps, "isHome"> {
  return {
    sources: ctx.draftSources,
    excerpts: ctx.draftExcerpts,
    lang: ctx.lang,
    onAddFiles: ctx.onAddFiles,
    onPasteTextAsSource: ctx.onPasteTextAsSource,
    onOpenPasteModal: () => ctx.setPasteModalOpen(true),
    onOpenWorkspaceMention: () => ctx.setMentionOpen(true),
    onTrySampleBrief: ctx.onTrySampleBrief,
    onRemoveSource: ctx.removeDraftSource,
    onInspectSource: (id, triggerEl) => ctx.setDrawerState({ sourceId: id, mode: "draft", triggerEl }),
    onHoverSource: (id, rect) => ctx.setHoverState({ sourceId: id, rect, mode: "draft" }),
    onLeaveSource: () => ctx.setHoverState(null),
    suggestedAction: ctx.suggestedAction,
    onTriggerSuggestedAction: () => ctx.submitPromptWithSources("", false),
    mentionOpen: ctx.mentionOpen,
    mentionWorkspaces: ctx.mentionWorkspaces,
    factReviews: ctx.factReviews, getMentionFacts: ctx.getMentionFacts, onSelectMention: ctx.onSelectMention,
    onCloseMention: () => ctx.setMentionOpen(false),
    pastedOffer: ctx.pastedOffer, pastedPlainText: ctx.pastedOffer?.text,
    onConvertPastedToSource: ctx.convertPastedOffer,
    onDismissPastedOffer: () => ctx.setPastedOffer(null),
    pasteModalOpen: ctx.pasteModalOpen,
    onClosePasteModal: () => ctx.setPasteModalOpen(false),
  };
}

/** Paste images directly as files; plain text pastes normally without auto-source nagging. */
export function handleContextPaste(ctx: ContextHook, e: ClipboardEvent<HTMLInputElement>): void {
  const data = e.clipboardData;
  const plain = data.getData("text/plain");
  if (!plain.trim() && data.files.length > 0) {
    e.preventDefault();
    ctx.onAddFiles(data.files);
  }
}

/** Hosts floating source previews, the resizable reader drawer, provenance popover, and remote consent modal. */
export function ContextOverlays({ ctx, onSelectWorkspace }: { ctx: ContextHook; onSelectWorkspace: (id: string) => void }) {
  return (
    <>
      <input type="file" hidden ref={ctx.ledgerInput} data-testid="ledger-file-input" accept=".csv,text/csv"
        onChange={(e) => { if (e.target.files?.length) ctx.onAddFiles(e.target.files); e.target.value = ""; }} />
      <SourceHoverPreview
        source={ctx.hoverSource}
        excerpts={ctx.hoverExcerpts}
        anchorRect={ctx.hoverState?.rect ?? null}
        lang={ctx.lang}
        onClose={() => ctx.setHoverState(null)}
      />

      <SourceBubblePreview
        open={Boolean(ctx.drawerState?.mode === "draft" && ctx.drawerSource)}
        source={ctx.drawerState?.mode === "draft" ? ctx.drawerSource : null}
        excerpts={ctx.drawerExcerpts}
        lang={ctx.lang}
        anchorEl={ctx.drawerState?.triggerEl ?? null}
        onClose={() => ctx.setDrawerState(null)}
        onRemoveSource={ctx.removeDraftSource}
      />

      <SourceReaderDrawer
        open={Boolean(ctx.drawerState?.mode === "workspace" && ctx.drawerSource)}
        source={ctx.drawerState?.mode === "workspace" ? ctx.drawerSource : null}
        excerpts={ctx.drawerExcerpts}
        highlightedExcerptId={ctx.drawerState?.excerptId ?? null}
        mode="workspace"
        lang={ctx.lang}
        triggerEl={ctx.drawerState?.triggerEl ?? null}
        workspaceHasUpdates={ctx.drawerWorkspaceHasUpdates} draftReview={ctx.draftReview}
        onClose={() => ctx.setDrawerState(null)}
        onChangeRetention={ctx.onToggleRetention}
        onRemoveSource={ctx.removeDraftSource}
        onForgetSource={ctx.forgetWorkspaceSource}
        onReattachSource={ctx.reattachSourceFile}
        onChangeIncludedPages={ctx.onChangeIncludedPages}
        onChangeIncludedColumns={ctx.onChangeIncludedColumns}
        onToggleExcerpt={ctx.onToggleExcerpt}
        onUpdateExcerptText={ctx.onEditExcerptText}
        onUpdateImageRegion={ctx.onUpdateImageRegion}
        onViewWorkspaceChanges={(wsId) => {
          ctx.setDrawerState(null);
          onSelectWorkspace(wsId);
        }}
      />

      <ProvenancePopover
        entry={ctx.provenanceView?.entry ?? null}
        anchorRect={ctx.provenanceView?.rect ?? null}
        lang={ctx.lang}
        onClose={() => ctx.setProvenanceView(null)}
        onOpenPassage={(sourceId, excerptId, triggerEl) => {
          ctx.setProvenanceView(null);
          ctx.setDrawerState({ sourceId, excerptId, mode: "workspace", triggerEl });
        }}
        onReattachSource={(sourceId) => {
          ctx.setProvenanceView(null);
          ctx.setDrawerState({ sourceId, mode: "workspace" });
        }}
        onSelectInputRef={(refId) => {
          const next = ctx.getProvenance(refId);
          if (next) ctx.setProvenanceView((prev) => (prev ? { ...prev, entry: next } : null));
        }}
      />

      <RemoteConsentModal
        request={ctx.consentReq?.request ?? null}
        lang={ctx.lang}
        onRefuseLocal={ctx.refuseRemoteConsent}
        onApproveSelection={ctx.approveRemoteConsent}
      />
    </>
  );
}
