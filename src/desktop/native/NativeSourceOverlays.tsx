/**
 * Floating source overlays for the native overlay's Trait chat:
 * the pasted-excerpt modal (above the dock and companion) and the calm
 * chip preview card. Both stay local to the desktop host portal.
 */
import { useEffect } from "react";
import { PasteExcerptModal, SourceHoverPreview } from "@/components/context";
import { usePanelPresence } from "@/components/studio/Popup";
import type { ContextLang, SourceExcerpt } from "@/context/types";
import type { NativePasteMeta, NativeSourcePreview } from "./useNativeSources";

export interface NativeSourceOverlaysProps {
  lang: ContextLang;
  pasteOpen: boolean;
  onClosePaste: () => void;
  onPasteText: (text: string, meta?: NativePasteMeta) => void;
  preview: NativeSourcePreview | null;
  excerpts: readonly SourceExcerpt[];
  onClosePreview: () => void;
}

export function NativeSourceOverlays({
  lang, pasteOpen, onClosePaste, onPasteText, preview, excerpts, onClosePreview,
}: NativeSourceOverlaysProps) {
  const previewOpen = Boolean(preview);
  const pastePresent = usePanelPresence(pasteOpen, 220);
  useEffect(() => {
    if (!previewOpen) return;
    const dismiss = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('[data-testid="source-hover-preview"]')) return;
      onClosePreview();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onClosePreview();
    };
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [previewOpen, onClosePreview]);

  return (
    <>
      <SourceHoverPreview
        source={preview?.source ?? null}
        excerpts={excerpts}
        anchorRect={preview?.rect ?? null}
        lang={lang}
        onClose={onClosePreview}
      />
      {pastePresent ? (
        <div data-testid="native-paste-layer" style={{ position: "fixed", inset: 0, zIndex: 210, pointerEvents: pasteOpen ? "auto" : "none" }}>
          <PasteExcerptModal open={pasteOpen} lang={lang} onClose={onClosePaste} onSubmit={onPasteText} />
        </div>
      ) : null}
    </>
  );
}
