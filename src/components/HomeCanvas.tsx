import { ArrowUp, CalendarDays, Footprints, MapPin, ChartSpline, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent } from "react";
import { getChromeCopy } from "@/components/chromeCopy";
import { quickStart } from "@/engine/quickStart";
import type { HomePreview, EverydayTool } from "@/engine/homePreview";
import type { StreamMode } from "@/engine/types";
import type { ManualProject } from "@/plan/manualProject";
import { LaunchTrial } from "./studio/LaunchTrial";
import { ToolShortcuts, WorkspaceCards } from "./studio/WorkspaceCards";
import { PromptMode } from "./studio/PromptMode";
import { EnterQuotes } from "./studio/EnterQuotes";
import type { ContextLang } from "@/context/types";
import {
  SourceAttachButton,
  SourceComposerBar,
  type SourceComposerBarProps,
} from "@/components/context";

export interface HomeStarter { id: string; label: string; icon?: LucideIcon; }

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
  onSelectStarter: (scenarioId: string) => void;
  isStreaming?: boolean;
  lang?: ContextLang;
  recentWorkspaces?: readonly HomePreview[];
  onCreate?: (id: EverydayTool) => void;
  onOpenTrial?: (project: ManualProject) => void;
  onCompareManual?: (csv: string, goal: string) => void;
  mode?: StreamMode;
  chooseMode?: (mode: StreamMode) => void;
  onSelectRecent?: (id: string) => void;
  sourceSlot?: HomeSourceProps;
}

export const HOME_STARTERS: ReadonlyArray<HomeStarter> = [
  { id: "running", label: "Plan a half marathon", icon: Footprints },
  { id: "cities", label: "Compare cities", icon: MapPin },
  { id: "sprint", label: "Plan my week", icon: CalendarDays },
  { id: "income", label: "Simulate income", icon: ChartSpline },
];

const FR_LABELS: Record<string, string> = {
  running: "Préparer un semi-marathon", cities: "Comparer des villes", sprint: "Planifier ma semaine", income: "Simuler mes revenus",
  "rent-vs-buy": "Louer ou acheter", laptop: "Comparer des ordinateurs", subscriptions: "Examiner mes dépenses", travel: "Budget de voyage",
};

const MORE_STARTERS: readonly HomeStarter[] = [
  { id: "rent-vs-buy", label: "Rent vs Buy" },
  { id: "laptop", label: "Laptop Matrix" },
  { id: "subscriptions", label: "Spend Audit" },
  { id: "travel", label: "Trip Budget" },
];

export function HomeCanvas({ onSubmitPrompt, onSelectStarter, isStreaming = false, lang = "en", recentWorkspaces = [], onSelectRecent, sourceSlot, onCreate, onOpenTrial, onCompareManual, mode = "instant", chooseMode }: HomeCanvasProps) {
  const [quotes, setQuotes] = useState(false);
  const fr = lang === "fr";
  const returning = recentWorkspaces.length > 0;
  const [prompt, setPrompt] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const copy = getChromeCopy(lang);
  const query = prompt.trim().toLowerCase();
  const hasText = query.length > 0;
  const hasSources = (sourceSlot?.composer.sources.length ?? 0) > 0;
  const canSend = hasText || hasSources;
  const match = query.length >= 3 && MORE_STARTERS.find(item =>
    item.label.toLowerCase().startsWith(query) || (fr && FR_LABELS[item.id]?.toLowerCase().startsWith(query)));
  const starters = match ? [match, ...HOME_STARTERS.slice(1)] : HOME_STARTERS;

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
    const shortcut = hasSources ? undefined : quickStart(value);
    if (shortcut) { setPrompt(""); open(shortcut); return; }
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

  const placeholder = hasSources ? copy.placeholderHomeAttached : quotes ? fr ? "Colle tes devis ici" : "Paste your quotes"
    : copy.placeholderHomeDefault;
  const [shortHint, setShortHint] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 430px)").matches);
  useEffect(() => {
    const screen = window.matchMedia("(max-width: 430px)");
    const change = () => setShortHint(screen.matches);
    screen.addEventListener("change", change);
    return () => screen.removeEventListener("change", change);
  }, []);
  const hint = shortHint && !hasSources && !quotes ? fr ? "Une idée ou un fichier" : "A task or file" : placeholder;
  const open = (id: EverydayTool) => {
    sourceSlot?.clearIssue?.();
    if (id === "quotes") setQuotes(true);
    else onCreate?.(id);
  };
  const fresh = !returning && !!onOpenTrial;
  const disclosure = useRef<HTMLDetailsElement>(null);
  function closeShortcuts() {
    if (disclosure.current) disclosure.current.open = false;
  }
  return <section data-trial={fresh} data-testid="forma-home-canvas" data-has-sources={hasSources} data-returning={returning} className="fs-home">
    <h1>{quotes ? fr ? "Comparer des devis" : "Compare quotes" : returning ? fr ? "Mes espaces" : "My spaces" : copy.homeHeading}</h1>
    <form className="fs-compose" data-over={dragOver} onSubmit={handleSubmit}
      onDragOver={event => { if (sourceSlot) { event.preventDefault(); setDragOver(true); } }}
      onDragLeave={() => setDragOver(false)} onDrop={handleDrop}>
      {sourceSlot && <SourceComposerBar {...sourceSlot.composer} isHome
        onTriggerSuggestedAction={() => onSubmitPrompt(prompt.trim())}
        onConvertPastedToSource={() => {
          const pasted = sourceSlot.composer.pastedPlainText;
          if (pasted) setPrompt(s => s.replace(pasted.replace(/\r\n?/g, "\n"), "").trim());
          sourceSlot.composer.onConvertPastedToSource?.();
        }}/>}
      <div className="forma-home-prompt-wrap" data-has-text={canSend}>
        <div className="forma-glass-bar forma-home-bar">
          {sourceSlot && <SourceAttachButton lang={lang} isHome onAddFiles={sourceSlot.composer.onAddFiles}
            onOpenPasteModal={sourceSlot.composer.onOpenPasteModal} onOpenWorkspaceMention={sourceSlot.composer.onOpenWorkspaceMention}
            onTrySampleBrief={sourceSlot.composer.onTrySampleBrief}/>}
          <textarea ref={inputRef} rows={1} data-testid="forma-home-input" value={prompt}
            onChange={(event) => {
              const next = event.target.value;
              setPrompt(next);
              if (sourceSlot?.issue) sourceSlot.clearIssue?.();
              if (sourceSlot && /(?:^|\s)@$/.test(next)) sourceSlot.onOpenMention();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault(); e.currentTarget.form?.requestSubmit();
              }
            }}
            onPaste={handlePaste} enterKeyHint="send" autoComplete="off" disabled={isStreaming}
            placeholder={hint} aria-label={copy.askForma}/>
        </div>
        <button type="submit" data-testid="forma-home-send-orb" data-has-text={canSend} aria-label={copy.sendPrompt}
          disabled={isStreaming || !canSend} className="forma-send-orb forma-press">
          <ArrowUp size={19} strokeWidth={2} aria-hidden="true"/>
        </button>
      </div>

      {sourceSlot?.issue && <p role="status" data-testid="source-issue" className="fs-issue">{sourceSlot.issue}</p>}
    </form>
    <div className="fs-options">
      <PromptMode mode={mode} choose={chooseMode} fr={fr}/>
      {!hasSources && !quotes && <details ref={disclosure} className="fs-examples"
        onKeyDown={event => {
          if (event.key === "Escape" && event.currentTarget.open) {
            event.preventDefault();
            closeShortcuts();
            event.currentTarget.querySelector("summary")?.focus();
          }
        }}>
        <summary data-testid="show-examples">{fr ? "Créer sans écrire" : "Create without typing"}</summary>
        <div className="fs-shortcuts">
          <ToolShortcuts fr={fr} onCreate={id => { closeShortcuts(); open(id); }}/>
          <div className="fs-samples" role="group" aria-label={fr ? "Exemples" : "Examples"}>
            {starters.map(starter => <button key={starter.id} type="button" className="forma-press"
              disabled={isStreaming} data-testid={`forma-home-starter-${starter.id}`} onClick={() => onSelectStarter(starter.id)}>
              {starter.icon && <starter.icon size={14} strokeWidth={1.7} aria-hidden/>}
              {fr ? FR_LABELS[starter.id] : starter.label}
            </button>)}
          </div>
        </div>
      </details>}
    </div>
    {!hasSources && (quotes && onCompareManual
      ? <EnterQuotes fr={fr} compare={onCompareManual} cancel={() => { setQuotes(false); inputRef.current?.focus(); }}/>
      : <WorkspaceCards cards={recentWorkspaces} fr={fr} onOpen={onSelectRecent}/>)}
    {fresh && <LaunchTrial key={lang} lang={lang} onOpen={onOpenTrial}
      visible={!canSend && !quotes && !sourceSlot?.issue && mode === "instant" && !isStreaming}/>}
  </section>;
}
