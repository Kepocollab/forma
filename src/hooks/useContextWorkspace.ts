import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  getSampleLaunchBrief,
  createPastedImageSource,
  createPastedTextSource,
  importLocalFile,
  type ImportedSourceResult,
} from "@/context/sources";
import { revokeTrackedObjectUrl } from "@/context/sources/mediaUtils";
import type { ContextLang, LocalSource, SourceExcerpt } from "@/context/types";
import { composerDrafts, type PasteOffer } from "@/engine/composerDrafts";

const DRAFT_OWNER = "home";

function initialLang(): ContextLang {
  try {
    if (typeof window !== "undefined" && window.location?.search) {
      const param = new URLSearchParams(window.location.search).get("lang")?.trim().toLowerCase();
      if (param === "fr" || param === "en") return param;
    }
    const saved = typeof localStorage !== "undefined" ? localStorage.getItem("forma-language") : null;
    if (saved === "fr" || saved === "en") return saved;
  } catch { /* session only */ }
  return "en";
}

export function useContextWorkspace(notify: (message: string) => void) {
  const [lang, setLang] = useState<ContextLang>(initialLang);
  const langRef = useRef(lang);
  langRef.current = lang;

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const onLangSync = (event: Event) => {
      const next = (event as CustomEvent<{ lang?: unknown } | undefined>).detail?.lang;
      if (next === "fr" || next === "en") {
        setLang(next);
        try { localStorage.setItem("forma-language", next); } catch { /* session only */ }
      }
    };
    window.addEventListener("forma:lang-sync", onLangSync);
    return () => window.removeEventListener("forma:lang-sync", onLangSync);
  }, []);
  const [draftSources, setDraftSources] = useState<LocalSource[]>([]);
  const [draftExcerpts, setDraftExcerpts] = useState<SourceExcerpt[]>([]);
  const [sourceIssue, setSourceIssue] = useState("");
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [hoverState, setHoverState] = useState<{ sourceId: string; rect: DOMRect } | null>(null);
  const [drawerState, setDrawerState] = useState<{ sourceId: string; triggerEl?: HTMLElement | null } | null>(null);
  const pastedOffer = useSyncExternalStore(composerDrafts.subscribe, () => composerDrafts.offer(DRAFT_OWNER), () => null);
  const setPastedOffer = useCallback((value: PasteOffer | null) => composerDrafts.setOffer(DRAFT_OWNER, value), []);

  const clearIssue = useCallback(() => setSourceIssue(""), []);

  const appendDraft = useCallback(({ source, excerpts }: ImportedSourceResult) => {
    setSourceIssue("");
    setDraftSources((prev) => [...prev, source]);
    setDraftExcerpts((prev) => [...prev, ...excerpts]);
  }, []);

  const onAddFiles = useCallback((files: FileList) => {
    const items = Array.from(files);
    if (!items.length) return;
    void (async () => {
      for (const file of items) {
        try {
          const result = await importLocalFile(file, "draft", "memory", langRef.current);
          appendDraft(result);
        } catch {
          const message = langRef.current === "fr" ? "Impossible de lire ce fichier." : "Could not read this file.";
          setSourceIssue(message);
          notify(message);
        }
      }
    })();
  }, [appendDraft, notify]);

  const onPasteTextAsSource = useCallback((text: string, meta?: { title?: string; author?: string }) => {
    const result = createPastedTextSource({
      ownerWorkspaceId: "draft",
      title: meta?.title,
      rawText: meta?.author ? `${meta.author}\n${text}` : text,
    });
    appendDraft(result);
    return true;
  }, [appendDraft]);

  const onPasteImageBytes = useCallback((bytes: Uint8Array, mimeType?: string, title?: string) => {
    appendDraft(createPastedImageSource({ ownerWorkspaceId: "draft", bytes, mimeType, title }));
  }, [appendDraft]);

  const onTrySampleBrief = useCallback(() => {
    const activeLang = langRef.current;
    const result = createPastedTextSource({
      ownerWorkspaceId: "draft",
      title: activeLang === "fr" ? "Brief lancement (exemple)" : "Launch brief (sample)",
      rawText: getSampleLaunchBrief(activeLang),
    });
    setSourceIssue("");
    setDraftSources([result.source]);
    setDraftExcerpts(result.excerpts);
  }, []);

  const removeDraftSource = useCallback((id: string) => {
    setSourceIssue("");
    setDraftSources((prev) => prev.filter((source) => source.id !== id));
    setDraftExcerpts((prev) => prev.filter((excerpt) => excerpt.sourceId !== id));
    setDrawerState((prev) => (prev?.sourceId === id ? null : prev));
    setHoverState((prev) => (prev?.sourceId === id ? null : prev));
  }, []);

  const clearDraftSources = useCallback(() => {
    setSourceIssue("");
    setDraftSources((prev) => {
      for (const source of prev) revokeTrackedObjectUrl(source.objectUrl);
      return [];
    });
    setDraftExcerpts([]);
    setDrawerState(null);
    setHoverState(null);
  }, []);

  const convertPastedOffer = useCallback(() => {
    if (!pastedOffer || composerDrafts.offer(DRAFT_OWNER) !== pastedOffer) return false;
    onPasteTextAsSource(pastedOffer.text);
    return composerDrafts.takeOffer(DRAFT_OWNER, pastedOffer);
  }, [onPasteTextAsSource, pastedOffer]);

  const toggleLanguage = useCallback(() => {
    setLang((prev) => {
      const next: ContextLang = prev === "fr" ? "en" : "fr";
      try { localStorage.setItem("forma-language", next); } catch { /* session only */ }
      return next;
    });
  }, []);

  const hoverSource = hoverState ? (draftSources.find((s) => s.id === hoverState.sourceId) ?? null) : null;
  const drawerSource = drawerState ? (draftSources.find((s) => s.id === drawerState.sourceId) ?? null) : null;

  return {
    lang,
    toggleLanguage,
    draftSources,
    draftExcerpts,
    sourceIssue,
    clearIssue,
    pasteModalOpen,
    setPasteModalOpen,
    mentionOpen,
    setMentionOpen,
    pastedOffer,
    setPastedOffer,
    convertPastedOffer,
    hoverState,
    setHoverState,
    hoverSource,
    drawerState,
    setDrawerState,
    drawerSource,
    onAddFiles,
    onPasteTextAsSource,
    onPasteImageBytes,
    onTrySampleBrief,
    removeDraftSource,
    clearDraftSources,
  };
}
