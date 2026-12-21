/**
 * Local source pipeline for the native overlay's Trait chat prompt.
 * Mirrors the web HomeCanvas sourceSlot without any engine/session dependency:
 * every file, pasted text/image and sample brief stays in memory on this device.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { HomeSourceProps } from "@/components/HomeCanvas";
import type { SourceComposerBarProps } from "@/components/context";
import type { ContextLang, LocalSource, SourceExcerpt } from "@/context/types";
import type { ImportedSourceResult } from "@/context/sources";

let sourcesModPromise: Promise<typeof import("@/context/sources")> | null = null;
const loadSourcesModule = (): Promise<typeof import("@/context/sources")> =>
  (sourcesModPromise ??= import("@/context/sources"));

export const NATIVE_SOURCE_OWNER = "native-desktop";

export interface NativePasteMeta {
  title?: string;
  author?: string;
}

export interface NativeSourceCollections {
  sources: LocalSource[];
  excerpts: SourceExcerpt[];
}

export interface NativeSourcePreview {
  source: LocalSource;
  rect: DOMRect;
}

export interface NativeSourceSlot extends HomeSourceProps {
  onFiles: (files: File[]) => void;
}

export interface NativeSources {
  /** Drop-in sourceSlot for DesktopCompanion / LiquidPromptMorph. */
  slot: NativeSourceSlot;
  pasteOpen: boolean;
  closePaste: () => void;
  preview: NativeSourcePreview | null;
  closePreview: () => void;
}

const EMPTY_COLLECTIONS: NativeSourceCollections = { sources: [], excerpts: [] };
const EMPTY_MENTIONS: SourceComposerBarProps["mentionWorkspaces"] = [];
const NOOP = (): void => undefined;
const DECLINE_MENTION = (): boolean => false;

export function appendNativeSource(
  collections: NativeSourceCollections,
  result: ImportedSourceResult,
): NativeSourceCollections {
  return {
    sources: [...collections.sources, result.source],
    excerpts: [...collections.excerpts, ...result.excerpts],
  };
}

export function removeNativeSource(
  collections: NativeSourceCollections,
  sourceId: string,
): NativeSourceCollections {
  const sources = collections.sources.filter((source) => source.id !== sourceId);
  if (sources.length === collections.sources.length) return collections;
  return {
    sources,
    excerpts: collections.excerpts.filter((excerpt) => excerpt.sourceId !== sourceId),
  };
}

export async function createNativePastedText(
  rawText: string,
  meta: NativePasteMeta | undefined,
  lang: ContextLang,
): Promise<ImportedSourceResult> {
  const { createPastedTextSource } = await loadSourcesModule();
  const fr = lang === "fr";
  return createPastedTextSource({
    ownerWorkspaceId: NATIVE_SOURCE_OWNER,
    title: meta?.title?.trim() || (fr ? "Texte collé" : "Pasted text"),
    rawText: meta?.author ? `${meta.author}\n${rawText}` : rawText,
    retention: "memory",
  });
}

export async function createNativeSampleBrief(lang: ContextLang): Promise<ImportedSourceResult> {
  const { getSampleLaunchBrief, createPastedTextSource } = await loadSourcesModule();
  return createPastedTextSource({
    ownerWorkspaceId: NATIVE_SOURCE_OWNER,
    title: lang === "fr" ? "Brief lancement (exemple)" : "Launch brief (sample)",
    rawText: getSampleLaunchBrief(lang),
    retention: "memory",
  });
}

export async function createNativePastedImage(
  bytes: Uint8Array,
  mimeType?: string,
  title?: string,
): Promise<ImportedSourceResult> {
  const { createPastedImageSource } = await loadSourcesModule();
  return createPastedImageSource({
    ownerWorkspaceId: NATIVE_SOURCE_OWNER, bytes, mimeType, title, retention: "memory",
  });
}

export function useNativeSources(lang: ContextLang): NativeSources {
  const [collections, setCollections] = useState<NativeSourceCollections>(EMPTY_COLLECTIONS);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [issue, setIssue] = useState<string | undefined>(undefined);
  const [previewAnchor, setPreviewAnchor] = useState<{ sourceId: string; rect: DOMRect } | null>(null);
  const langRef = useRef(lang);
  langRef.current = lang;
  const aliveRef = useRef(true);
  const collectionsRef = useRef(collections);
  collectionsRef.current = collections;

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      const urls = collectionsRef.current.sources.map((source) => source.objectUrl).filter((url): url is string => Boolean(url));
      if (urls.length === 0) return;
      void loadSourcesModule().then((mod) => {
        for (const url of urls) mod.revokeTrackedObjectUrl(url);
      });
    };
  }, []);

  const appendResult = useCallback((result: ImportedSourceResult) => {
    if (!aliveRef.current) return;
    setIssue(undefined);
    setCollections((previous) => appendNativeSource(previous, result));
  }, []);

  const addFiles = useCallback(async (files: FileList | readonly File[]): Promise<void> => {
    const list = Array.from(files as ArrayLike<File>);
    if (list.length === 0) return;
    setIssue(undefined);
    const { importLocalFile } = await loadSourcesModule();
    for (const file of list) {
      try {
        const result = await importLocalFile(file, NATIVE_SOURCE_OWNER, "memory", langRef.current);
        if (!aliveRef.current) return;
        appendResult(result);
      } catch {
        if (!aliveRef.current) return;
        setIssue(langRef.current === "fr" ? "Impossible de lire ce fichier." : "Could not read this file.");
      }
    }
  }, [appendResult]);

  const onPasteTextAsSource = useCallback((text: string, meta?: NativePasteMeta) => {
    void createNativePastedText(text, meta, langRef.current).then(appendResult);
  }, [appendResult]);

  const onTrySampleBrief = useCallback(() => {
    void createNativeSampleBrief(langRef.current).then(appendResult);
  }, [appendResult]);

  const onOpenPasteModal = useCallback(() => setPasteOpen(true), []);
  const closePaste = useCallback(() => setPasteOpen(false), []);
  const onPasteImageBytes = useCallback((bytes: Uint8Array, mimeType?: string, title?: string) => {
    void createNativePastedImage(bytes, mimeType, title).then(appendResult);
  }, [appendResult]);
  const onRemoveSource = useCallback((id: string) => {
    setCollections((previous) => removeNativeSource(previous, id));
    setPreviewAnchor((previous) => (previous?.sourceId === id ? null : previous));
  }, []);
  const onInspectSource = useCallback((id: string, triggerEl?: HTMLElement | null) => {
    const rect = triggerEl?.getBoundingClientRect();
    if (rect) setPreviewAnchor({ sourceId: id, rect });
  }, []);
  const onHoverSource = useCallback((id: string, rect: DOMRect) => setPreviewAnchor({ sourceId: id, rect }), []);
  const onLeaveSource = useCallback(() => setPreviewAnchor(null), []);
  const closePreview = useCallback(() => setPreviewAnchor(null), []);
  const clearIssue = useCallback(() => setIssue(undefined), []);
  const clearSources = useCallback(() => {
    const urls = collectionsRef.current.sources.map((s) => s.objectUrl).filter((u): u is string => Boolean(u));
    if (urls.length > 0) void loadSourcesModule().then((m) => { for (const u of urls) m.revokeTrackedObjectUrl(u); });
    setIssue(undefined);
    setCollections(EMPTY_COLLECTIONS);
    setPreviewAnchor(null);
  }, []);

  const composer = useMemo<Omit<SourceComposerBarProps, "isHome">>(() => ({
    sources: collections.sources,
    excerpts: collections.excerpts,
    lang,
    onAddFiles: addFiles,
    onPasteTextAsSource,
    onOpenPasteModal,
    onOpenWorkspaceMention: NOOP,
    onTrySampleBrief,
    onRemoveSource,
    onInspectSource,
    onHoverSource,
    onLeaveSource,
    suggestedAction: null,
    mentionOpen: false,
    mentionWorkspaces: EMPTY_MENTIONS,
    onSelectMention: DECLINE_MENTION,
    onCloseMention: NOOP,
    pastedOffer: null,
  }), [
    collections, lang, addFiles, onPasteTextAsSource, onOpenPasteModal, onTrySampleBrief,
    onRemoveSource, onInspectSource, onHoverSource, onLeaveSource,
  ]);

  const slot = useMemo<NativeSourceSlot>(() => ({
    issue,
    clearIssue,
    onClearSources: clearSources,
    onWorkingCopy: NOOP,
    composer,
    onPasteImageBytes,
    onOfferPlainText: NOOP,
    onOpenMention: NOOP,
    onFiles: (files: File[]) => { void addFiles(files); },
  }), [issue, clearIssue, clearSources, composer, onPasteImageBytes, addFiles]);

  const preview = useMemo<NativeSourcePreview | null>(() => {
    if (!previewAnchor) return null;
    const source = collections.sources.find((item) => item.id === previewAnchor.sourceId);
    return source ? { source, rect: previewAnchor.rect } : null;
  }, [collections.sources, previewAnchor]);

  return { slot, pasteOpen, closePaste, preview, closePreview };
}
