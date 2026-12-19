import { SourceBubblePreview, SourceHoverPreview, type SourceComposerBarProps } from "@/components/context";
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
    onInspectSource: (id, triggerEl) => ctx.setDrawerState({ sourceId: id, triggerEl }),
    onHoverSource: (id, rect) => ctx.setHoverState({ sourceId: id, rect }),
    onLeaveSource: () => ctx.setHoverState(null),
    suggestedAction: null,
    mentionOpen: ctx.mentionOpen,
    mentionWorkspaces: [],
    onSelectMention: () => false,
    onCloseMention: () => ctx.setMentionOpen(false),
    pastedOffer: ctx.pastedOffer,
    pastedPlainText: ctx.pastedOffer?.text,
    onConvertPastedToSource: ctx.convertPastedOffer,
    onDismissPastedOffer: () => ctx.setPastedOffer(null),
    pasteModalOpen: ctx.pasteModalOpen,
    onClosePasteModal: () => ctx.setPasteModalOpen(false),
  };
}

/** Hosts floating source hover & bubble previews shared by Home and Desktop. */
export function ContextOverlays({ ctx }: { ctx: ContextHook }) {
  return (
    <>
      <SourceHoverPreview
        source={ctx.hoverSource}
        excerpts={ctx.draftExcerpts}
        anchorRect={ctx.hoverState?.rect ?? null}
        lang={ctx.lang}
        onClose={() => ctx.setHoverState(null)}
      />
      <SourceBubblePreview
        open={Boolean(ctx.drawerSource)}
        source={ctx.drawerSource}
        excerpts={ctx.draftExcerpts}
        lang={ctx.lang}
        anchorEl={ctx.drawerState?.triggerEl ?? null}
        onClose={() => ctx.setDrawerState(null)}
        onRemoveSource={ctx.removeDraftSource}
      />
    </>
  );
}
