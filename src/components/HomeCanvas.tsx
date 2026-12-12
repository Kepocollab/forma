import "@/styles/workshop.css";
import { ArrowUp } from "lucide-react";
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent } from "react";
import { getChromeCopy } from "@/components/chromeCopy";
import type { HomePreview } from "@/engine/homePreview";
import { setTabDraft, tabDrafts } from "@/engine/tabDraft";
import { WorkspaceCards } from "./studio/WorkspaceCards";
import { WorkshopMark } from "./studio/WorkshopMark";
import { captureCreationOrigin } from "./studio/creationMotion";
import type { ContextLang } from "@/context/types";
import { SourceAttachButton, SourceComposerBar, type SourceComposerBarProps } from "@/components/context";

export interface HomeSourceProps {
  issue?: string;
  clearIssue?: () => void;
  composer: Omit<SourceComposerBarProps, "isHome">;
  onPasteImageBytes: (bytes: Uint8Array, mimeType?: string, title?: string) => void;
  onOfferPlainText: (text: string) => void;
  onOpenMention: () => void;
}

export interface HomeCanvasProps {
  onSubmitPrompt: (prompt: string) => void;
  isStreaming?: boolean;
  lang?: ContextLang;
  recentWorkspaces?: readonly HomePreview[];
  onSelectRecent?: (id: string) => void;
  sourceSlot?: HomeSourceProps;
  offline?: boolean;
  onUseAI?: () => void;
}

export function HomeCanvas({ onSubmitPrompt, isStreaming = false, lang = "en", recentWorkspaces = [], onSelectRecent, sourceSlot, offline, onUseAI }: HomeCanvasProps) {
  const fr = lang === "fr";
  const returning = recentWorkspaces.length > 0;
  const [prompt, setPrompt] = useState(() => {
    const saved = tabDrafts("home").prompt;
    return typeof saved === "string" ? saved : "";
  });
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fieldRef = useRef<HTMLDivElement | null>(null);
  const copy = getChromeCopy(lang);
  const hasSources = (sourceSlot?.composer.sources.length ?? 0) > 0;
  const canSend = prompt.trim().length > 0 || hasSources;

  function updatePrompt(next: string) {
    setPrompt(next);
    setTabDraft("home", "prompt", next.trim() ? next : null);
  }

  useEffect(() => {
    if (returning || window.matchMedia("(pointer: coarse)").matches) return;
    const raf = window.requestAnimationFrame(() => {
      if (document.activeElement === document.body) inputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [returning]);

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const value = prompt.trim();
    if ((!value && !hasSources) || isStreaming) return;
    captureCreationOrigin(fieldRef.current);
    onSubmitPrompt(value);
  }

  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>): void {
    if (!sourceSlot) return;
    const files = event.clipboardData?.files;
    if (files && files.length > 0) {
      const imageFile = Array.from(files).find((f) => f.type.startsWith("image/"));
      if (imageFile) {
        event.preventDefault();
        void imageFile.arrayBuffer().then((buf) => {
          sourceSlot.onPasteImageBytes(new Uint8Array(buf), imageFile.type, imageFile.name || "Capture collée");
        });
        return;
      }
      event.preventDefault();
      sourceSlot.composer.onAddFiles(files);
      return;
    }
    const text = event.clipboardData?.getData("text/plain") ?? "";
    if (text.trim().length >= 24 || text.includes("\n")) {
      sourceSlot.onOfferPlainText(text);
    }
  }

  function handleDrop(event: DragEvent<HTMLFormElement>): void {
    if (!sourceSlot) return;
    event.preventDefault();
    setDragOver(false);
    if (event.dataTransfer.files.length > 0) {
      sourceSlot.composer.onAddFiles(event.dataTransfer.files);
      return;
    }
    const text = event.dataTransfer.getData("text/plain").trim();
    if (text) sourceSlot.composer.onPasteTextAsSource(text);
  }

  const placeholder = hasSources ? copy.placeholderHomeAttached : fr ? "Écris ta demande…" : "Write your request…";
  return <section data-testid="forma-home-canvas" data-has-sources={hasSources} data-returning={returning} className="fs-home">
    <div className="fs-workshop">
      <div className="fs-workshop-heading">
        <h1>{returning ? fr ? "Mes espaces" : "My spaces" : copy.homeHeading}</h1>
        {!returning && <p>{fr ? "Décris ton besoin. Ajuste le résultat directement." :
          "Describe what you need, then shape it directly."}</p>}
      </div>
      {!returning && <WorkshopMark/>}
    <form className="fs-compose" data-over={dragOver} onSubmit={handleSubmit}
      onDragOver={event => { if (sourceSlot) { event.preventDefault(); setDragOver(true); } }}
      onDragLeave={() => setDragOver(false)} onDrop={handleDrop}>
      {sourceSlot && <SourceComposerBar {...sourceSlot.composer} isHome
        suggestedAction={null}
        onConvertPastedToSource={() => {
          const pasted = sourceSlot.composer.pastedPlainText;
          if (pasted) updatePrompt(prompt.replace(pasted.replace(/\r\n?/g, "\n"), "").trim());
          sourceSlot.composer.onConvertPastedToSource?.();
        }}/>}
      <div className="forma-home-prompt-wrap" data-has-text={canSend}>
        <div ref={fieldRef} className="forma-glass-bar forma-home-bar">
          {sourceSlot && <SourceAttachButton lang={lang} isHome onAddFiles={sourceSlot.composer.onAddFiles}
            onOpenPasteModal={sourceSlot.composer.onOpenPasteModal} onOpenWorkspaceMention={sourceSlot.composer.onOpenWorkspaceMention}/>}
          <textarea ref={inputRef} rows={1} data-testid="forma-home-input" value={prompt} maxLength={2000}
            onChange={(event) => {
              const next = event.target.value;
              updatePrompt(next);
              if (sourceSlot?.issue) sourceSlot.clearIssue?.();
              if (sourceSlot && /(?:^|\s)@$/.test(next)) sourceSlot.onOpenMention();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault(); e.currentTarget.form?.requestSubmit();
              }
            }}
            onPaste={handlePaste} enterKeyHint="send" autoComplete="off" disabled={isStreaming}
            placeholder={placeholder} aria-label={copy.askForma}/>
        </div>
        <button type="submit" data-testid="forma-home-send-orb" data-has-text={canSend} aria-label={copy.sendPrompt}
          disabled={isStreaming || !canSend} className="forma-send-orb forma-press">
          <ArrowUp size={19} strokeWidth={2} aria-hidden="true"/>
        </button>
      </div>

      {sourceSlot?.issue && <p role="status" data-testid="source-issue" className="fs-issue">{sourceSlot.issue}</p>}
    </form>
      {offline && <div className="fs-offline">
        <span>{fr ? "Hors ligne" : "Offline"}</span>
        <button type="button" className="forma-press" onClick={onUseAI}>{fr ? "Reprendre avec l’IA" : "Resume with AI"}</button>
      </div>}
    </div>
    {!hasSources && <WorkspaceCards cards={recentWorkspaces} fr={fr} onOpen={onSelectRecent}/>}
  </section>;
}
