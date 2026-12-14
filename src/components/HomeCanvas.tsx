import "@/styles/workshop.css";
import "@/styles/workIndex.css";
import "@/styles/listReturn.css";
import { ArrowUp, Table2 } from "lucide-react";
import { useEffect, useId, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type CSSProperties, type DragEvent, type FormEvent, type ReactNode } from "react";
import { singleWorkingSelection } from "@/context/impact/tableRequest";
import { quickStart } from "@/engine/quickStart";
import { homeDialChips } from "@/engine/homeChips";
import { getChromeCopy } from "@/components/chromeCopy";
import { BlankTools } from "./studio/BlankTools";
import { EnterQuotes } from "./studio/EnterQuotes";
import type { HomePreview, EverydayTool } from "@/engine/homePreview";
import type { StarterToolId } from "@/engine/starterTools";
import { setTabDraft, setVolatileTabDraft, isVolatileTabDraft, tabDrafts } from "@/engine/tabDraft";
import { preparePasteOffer, stripPastedOffer, withoutAt, type PasteOffer } from "@/engine/composerDrafts";
import { WorkspaceCards } from "./studio/WorkspaceCards";
import { WorkshopMark } from "./studio/WorkshopMark";
import { QuickMagicStrip } from "./studio/QuickMagicStrip";
import { IntentChips } from "./studio/IntentChips";
import { IntentLayer } from "./studio/IntentLayer";
import { IntentPreview } from "./studio/IntentPreview";
import type { ContextLang } from "@/context/types";
import { SourceAttachButton, SourceComposerBar, type SourceComposerBarProps } from "@/components/context";
import { meaningfulClipboardText } from "@/context/sources/textReader";
import { useLayoutContinuity } from "@/hooks/useLayoutContinuity";

export interface HomeSourceProps {
  issue?: string;
  onWorkingCopy?: (preserveDraft: boolean) => void;
  clearIssue?: () => void;
  composer: Omit<SourceComposerBarProps, "isHome">;
  onPasteImageBytes: (bytes: Uint8Array, mimeType?: string, title?: string) => void;
  onOfferPlainText: (offer: PasteOffer | null) => void;
  onOpenMention: () => void;
}

export interface HomeCanvasProps {
  onSubmitPrompt: (prompt: string) => void;
  isStreaming?: boolean;
  lang?: ContextLang;
  recentWorkspaces?: readonly HomePreview[];
  onSelectRecent?: (id: string) => void;
  onRemoveRecent?: (id: string) => void;
  sourceSlot?: HomeSourceProps;
  offline?: boolean;
  onUseAI?: () => void;
  onCreate?: (id: EverydayTool | StarterToolId) => void;
  onCompareManual?: (csv: string, goal: string) => void;
  openQuotesKey?: number;
  /** Morning briefing that replaces the returning "My spaces" heading. */
  todaySlot?: ReactNode;
  /** First-run invitation to open an example morning. */
  exampleSlot?: ReactNode;
}

export function HomeCanvas({
  onSubmitPrompt, isStreaming = false, lang = "en", recentWorkspaces = [],
  onSelectRecent, onRemoveRecent, sourceSlot, offline, onUseAI, onCreate, onCompareManual, openQuotesKey = 0, todaySlot, exampleSlot,
}: HomeCanvasProps) {
  const fr = lang === "fr";
  const returning = recentWorkspaces.length > 0;
  const requestId = useId();
  const [prompt, setPrompt] = useState(() => {
    const saved = tabDrafts("home").prompt;
    return typeof saved === "string" ? saved : "";
  });
  const [quotes, setQuotes] = useState(false);
  const [caret, setCaret] = useState<number>();
  const [turn, setTurn] = useState<string>();
  const lastOffline = useRef(offline);
  const [dragOver, setDragOver] = useState(false);
  const homeRef = useRef<HTMLElement | null>(null);
  useLayoutContinuity(homeRef);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const dialDraggingRef = useRef(false);
  const copy = getChromeCopy(lang);
  const hasSources = (sourceSlot?.composer.sources.length ?? 0) > 0;
  const canSend = prompt.trim().length > 0 || hasSources;
  const tableCopy = sourceSlot?.onWorkingCopy && !isStreaming && turn === undefined &&
    singleWorkingSelection(sourceSlot.composer.sources, sourceSlot.composer.excerpts);

  useEffect(() => {
    if (openQuotesKey > 0 && onCompareManual) setQuotes(true);
  }, [openQuotesKey, onCompareManual]);

  const volatilePrompt = useRef(isVolatileTabDraft("home", "prompt"));
  function updatePrompt(next: string) {
    setPrompt(next); setTurn(undefined);
    if (!next) volatilePrompt.current = false;
    const write = volatilePrompt.current ? setVolatileTabDraft : setTabDraft;
    write("home", "prompt", next.trim() ? next : null);
    const offer = sourceSlot?.composer.pastedOffer;
    if (sourceSlot && offer && offer.after !== next) sourceSlot.onOfferPlainText(null);
  }
  useEffect(() => {
    if (returning || window.matchMedia("(pointer: coarse)").matches) return;
    const raf = window.requestAnimationFrame(() => { if (document.activeElement === document.body) inputRef.current?.focus({ preventScroll: true }); });
    return () => window.cancelAnimationFrame(raf);
  }, [returning]);
  useEffect(() => {
    const field = inputRef.current;
    if (!field || returning) return;
    const syncCaret = () => { if (!dialDraggingRef.current && document.activeElement === field) setCaret(field.selectionStart); };
    document.addEventListener("selectionchange", syncCaret); field.addEventListener("select", syncCaret);
    return () => { document.removeEventListener("selectionchange", syncCaret); field.removeEventListener("select", syncCaret); };
  }, [returning, quotes]);
  useEffect(() => { if (lastOffline.current !== offline) { lastOffline.current = offline; sourceSlot?.clearIssue?.(); } }, [offline, sourceSlot]);

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const value = prompt.trim();
    if ((!value && !hasSources) || isStreaming || turn !== undefined) return;
    window.dispatchEvent(new CustomEvent("forma:rgb-pulse"));
    const blank = offline && !hasSources && quickStart(value);
    if (blank && onCreate && (blank !== "quotes" || onCompareManual)) {
      sourceSlot?.clearIssue?.(); updatePrompt("");
      if (blank === "quotes") setQuotes(true); else onCreate(blank);
      return;
    }
    onSubmitPrompt(value);
  }

  function magicPrompt(prompt: string): void {
    updatePrompt("");
    sourceSlot?.clearIssue?.();
    window.dispatchEvent(new CustomEvent("forma:rgb-pulse"));
    onSubmitPrompt(prompt);
  }

  function handlePaste(event: ReactClipboardEvent<HTMLTextAreaElement>): void {
    if (!sourceSlot) return;
    const data = event.clipboardData;
    const text = meaningfulClipboardText(data.getData("text/plain"), data.getData("text/html"));
    if (!text && data.files.length > 0) { event.preventDefault(); sourceSlot.composer.onAddFiles(data.files); return; }
    if (!text) return;
    volatilePrompt.current = true;
    const field = event.currentTarget;
    sourceSlot.onOfferPlainText(preparePasteOffer(text, field.value, field.selectionStart, field.selectionEnd, { multiline: true, maxLength: field.maxLength }));
  }

  // A multi-line email, table or list pasted anywhere on the Home desk becomes a ready source pill.
  // Editable fields, open dialogs and other screens are never hijacked.
  const pasteAsSource = sourceSlot?.composer.onPasteTextAsSource;
  useEffect(() => {
    if (!pasteAsSource) return;
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as Element | null;
      if (!homeRef.current?.getClientRects().length || event.defaultPrevented ||
        target?.closest("input, textarea, select, [contenteditable], [role='textbox']") ||
        document.querySelector("dialog[open], [role='dialog'], [aria-modal='true']")) return;
      const data = event.clipboardData;
      const text = data ? meaningfulClipboardText(data.getData("text/plain"), data.getData("text/html")) : "";
      if (!/(?:\n|\r|\t)/.test(text) || text.trim().length < 12) return;
      event.preventDefault();
      pasteAsSource(text);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [pasteAsSource]);

  function handleDrop(event: DragEvent<HTMLFormElement>): void {
    if (!sourceSlot) return;
    event.preventDefault(); setDragOver(false);
    if (event.dataTransfer.files.length > 0) { sourceSlot.composer.onAddFiles(event.dataTransfer.files); return; }
    const text = event.dataTransfer.getData("text/plain").trim();
    if (text) sourceSlot.composer.onPasteTextAsSource(text);
  }

  function cancelQuotes() {
    setQuotes(false);
    window.requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-testid=open-blank-tools]")?.focus());
  }

  if (quotes && onCompareManual) {
    return (
      <section className="fs-home" data-testid="forma-home-canvas" data-returning="true" data-has-sources={hasSources}
        onKeyDown={(e) => { if (e.key === "Escape" && !e.nativeEvent.isComposing && !e.defaultPrevented) cancelQuotes(); }}>
        <div className="relative z-[1]">
          <h1>{fr ? "Comparer des devis" : "Compare quotes"}</h1>
          <EnterQuotes fr={fr} compare={onCompareManual} cancel={cancelQuotes} />
          {sourceSlot?.issue && <p role="status" data-testid="source-issue" className="fs-issue">{sourceSlot.issue}</p>}
        </div>
      </section>
    );
  }

  const placeholder = hasSources ? copy.placeholderHomeAttached
    : returning ? (fr ? "Mettre à jour un espace ou créer un outil…" : "Update a space or create a new tool…")
      : fr ? "Écris ta demande…" : "Write your request…";
  return (
    <section ref={homeRef} data-testid="forma-home-canvas" data-has-sources={hasSources} data-returning={returning} className="fs-home">
      <div className="fs-workshop relative z-[1]">
        <div className="fs-home-inputs">
          <div className="fs-workshop-heading">
            {returning && todaySlot ? todaySlot : (
              <h1>
                <span className="forma-mask-clip">
                  <span className="forma-home-mask-roll">{returning ? (fr ? "Mes espaces" : "My spaces") : copy.homeHeading}</span>
                </span>
              </h1>
            )}
            {!returning && (
              <p>
                {fr ? "Écris-le comme tu le dirais. L’outil prend forme pendant que tu tapes."
                  : "Write it the way you'd say it. The tool takes shape as you type."}
              </p>
            )}
          </div>
          <div className="fs-request-frame">
            <form className="fs-compose" data-over={dragOver} onSubmit={handleSubmit}
              onDragOver={(event) => { if (sourceSlot) { event.preventDefault(); setDragOver(true); } }}
              onDragLeave={() => setDragOver(false)} onDrop={handleDrop}>
              {sourceSlot && <SourceComposerBar {...sourceSlot.composer} isHome
                onSelectMention={(id, facts) => {
                  const added = sourceSlot.composer.onSelectMention(id, facts);
                  if (added && withoutAt(prompt) !== prompt) updatePrompt(withoutAt(prompt));
                  return added;
                }}
                fileAction={tableCopy && <button type="button" data-testid="open-working-table" className="fs-copy-table forma-press"
                  onClick={() => sourceSlot.onWorkingCopy?.(!!prompt.trim())}
                  aria-description={fr ? "Copie modifiable des colonnes cochées dans un nouvel espace. Fichier d’origine intact."
                    : "An editable copy of checked columns in a new space. Your original file stays unchanged."}>
                  <Table2 size={15} aria-hidden="true" />{fr ? "Ouvrir sans IA" : "Open without AI"}
                </button>}
                suggestedAction={null}
                onConvertPastedToSource={() => {
                  const rest = stripPastedOffer(prompt, sourceSlot.composer.pastedOffer);
                  if (rest === null || sourceSlot.composer.onConvertPastedToSource?.() !== true) return false;
                  updatePrompt(rest); return true;
                }} />}
              {returning && <label htmlFor={requestId} className="fs-new-request-label">{fr ? "Nouvelle demande" : "New request"}</label>}
              <div className="forma-home-prompt-wrap" data-has-text={canSend}>
                <div className="forma-glass-bar forma-home-bar forma-focus-glow forma-bar-unroll">
                  {sourceSlot && <SourceAttachButton lang={lang} isHome onAddFiles={sourceSlot.composer.onAddFiles}
                    onOpenPasteModal={sourceSlot.composer.onOpenPasteModal} onOpenWorkspaceMention={sourceSlot.composer.onOpenWorkspaceMention} />}
                  {!returning && <IntentLayer text={turn ?? prompt} textareaRef={inputRef} lang={lang} />}
                  <textarea id={returning ? requestId : undefined} ref={inputRef} rows={1} data-testid="forma-home-input" value={turn ?? prompt} maxLength={2000}
                    onPointerUp={(event) => { if (!dialDraggingRef.current) setCaret(event.currentTarget.selectionStart); }}
                    onKeyUp={(event) => { if (!dialDraggingRef.current) setCaret(event.currentTarget.selectionStart); }}
                    onChange={(event) => {
                      if (!dialDraggingRef.current) setCaret(event.currentTarget.selectionStart);
                      const next = event.target.value; updatePrompt(next);
                      if (sourceSlot?.issue) sourceSlot.clearIssue?.();
                      if (sourceSlot && /(?:^|\s)@$/.test(next)) sourceSlot.onOpenMention();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); }
                    }}
                    onPaste={handlePaste} enterKeyHint="send" autoComplete="off" disabled={isStreaming}
                    placeholder={placeholder} aria-label={returning ? undefined : copy.askForma} />
                </div>
                <button type="submit" data-testid="forma-home-send-orb" data-has-text={canSend} aria-label={copy.sendPrompt}
                  disabled={isStreaming || !canSend || turn !== undefined} className="forma-send-orb forma-send-spin forma-orb-arrive forma-press">
                  <ArrowUp size={19} strokeWidth={2.1} aria-hidden="true" />
                </button>
              </div>
              {returning && !isStreaming && !hasSources && <QuickMagicStrip fr={fr} onCreate={onCreate} onSubmitPrompt={magicPrompt} />}
              {!returning && <IntentChips text={turn ?? prompt} lang={lang} textareaRef={inputRef}
                onSelectToken={(start, end) => { inputRef.current?.focus({ preventScroll: true }); inputRef.current?.setSelectionRange(start, end); setCaret(start); }} />}
              {sourceSlot?.issue && <p role="status" data-testid="source-issue" className="fs-issue">{sourceSlot.issue}</p>}
            </form>
            {!returning && !isStreaming && (
              <div className="forma-home-stagger mt-2.5 flex flex-wrap items-center gap-1.5" style={{ "--stagger-index": 4 } as CSSProperties}>
                {homeDialChips(lang).map((chip, i) => (
                  <button key={chip} type="button" data-testid={`home-dial-chip-${i}`}
                    onClick={() => { updatePrompt(chip); setCaret(chip.length); sourceSlot?.clearIssue?.(); inputRef.current?.focus({ preventScroll: true }); }}
                    className="forma-press forma-focus-glow min-h-10 cursor-pointer rounded-full border border-[var(--line)] bg-[var(--surface-alt)] px-3 py-1 text-[12px] font-medium leading-4 text-[var(--fg-muted)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--fg)] [@media(pointer:coarse)]:min-h-11">
                    {chip}
                  </button>
                ))}
              </div>
            )}
            {onCreate && onCompareManual && !isStreaming && (
              <div className="forma-home-stagger" style={{ "--stagger-index": 4 } as CSSProperties}>
                <BlankTools fr={fr} onCreate={(id) => { sourceSlot?.clearIssue?.(); if (id === "quotes") setQuotes(true); else onCreate(id); }} />
              </div>
            )}
            {!returning && !isStreaming && exampleSlot}
            {offline && (
              <div className="fs-offline forma-home-stagger" style={{ "--stagger-index": 4 } as CSSProperties}>
                <span>{fr ? "Hors ligne" : "Offline"}</span>
                <button type="button" className="forma-press" onClick={onUseAI}>{fr ? "Revenir en ligne" : "Go back online"}</button>
              </div>
            )}
          </div>
        </div>
        {!returning && (
          <IntentPreview text={turn ?? prompt} lang={lang} fallback={
            <WorkshopMark fr={fr} interrupted={!!sourceSlot?.issue} phrase={prompt} caret={caret}
              onDragChange={(dragging) => { dialDraggingRef.current = dragging; }}
              onPreview={setTurn} onAdjust={(next, pos) => { updatePrompt(next); setCaret(pos); sourceSlot?.clearIssue?.(); }} />
          } />
        )}
      </div>
      <WorkspaceCards cards={recentWorkspaces} fr={fr} onOpen={onSelectRecent} onRemove={onRemoveRecent} />
    </section>
  );
}
