import { ArrowUp, CalendarDays, Footprints, MapPin, ChartSpline, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ClipboardEvent, type CSSProperties, type DragEvent, type FormEvent } from "react";
import { FormaMark } from "@/components/FormaMark";
import {
  SourceAttachButton,
  SourceComposerBar,
  type SourceComposerBarProps,
} from "@/components/context";

export interface HomeStarter { id: string; label: string; icon?: LucideIcon; }

export interface HomeSourceProps {
  composer: Omit<SourceComposerBarProps, "isHome">;
  onPasteImageBytes: (bytes: Uint8Array, mimeType?: string, title?: string) => void;
  onOfferPlainText: (text: string) => void;
  onOpenMention: () => void;
}

export interface HomeCanvasProps {
  onSubmitPrompt: (prompt: string) => void;
  onSelectStarter: (scenarioId: string) => void;
  isStreaming?: boolean;
  recentWorkspaces?: ReadonlyArray<{ id: string; title: string }>;
  onSelectRecent?: (id: string) => void;
  sourceSlot?: HomeSourceProps;
}

export const HOME_STARTERS: ReadonlyArray<HomeStarter> = [
  { id: "running", label: "Plan a half marathon", icon: Footprints },
  { id: "cities", label: "Compare cities", icon: MapPin },
  { id: "sprint", label: "Plan my week", icon: CalendarDays },
  { id: "income", label: "Simulate income", icon: ChartSpline },
];

const MORE_STARTERS: readonly HomeStarter[] = [
  { id: "rent-vs-buy", label: "Rent vs Buy" },
  { id: "laptop", label: "Laptop Matrix" },
  { id: "subscriptions", label: "Spend Audit" },
  { id: "travel", label: "Trip Budget" },
];

export function HomeCanvas({ onSubmitPrompt, onSelectStarter, isStreaming = false, recentWorkspaces, onSelectRecent, sourceSlot }: HomeCanvasProps) {
  const [prompt, setPrompt] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const query = prompt.trim().toLowerCase();
  const hasText = query.length > 0;
  const hasSources = (sourceSlot?.composer.sources.length ?? 0) > 0;
  const hasSuggested = Boolean(sourceSlot?.composer.suggestedAction && hasSources);
  const canSend = hasText || hasSources;
  const orbActive = hasText || (hasSources && !hasSuggested);
  const match = query.length >= 3 && MORE_STARTERS.find((item) => item.label.toLowerCase().startsWith(query));
  const starters = match ? [match, ...HOME_STARTERS.slice(1)] : HOME_STARTERS;

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(raf);
  }, []);

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const value = prompt.trim();
    if ((!value && !hasSources) || isStreaming) return;
    setPrompt("");
    onSubmitPrompt(value);
  }

  function handlePaste(event: ClipboardEvent<HTMLInputElement>): void {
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

  return (
    <section data-testid="forma-home-canvas" className="flex min-h-[480px] flex-col items-center justify-center px-2 py-10 text-center sm:min-h-[540px] sm:py-14">
      <span className="forma-home-mark">
        <FormaMark size={36} />
      </span>
      <h1 className="mt-5 text-balance text-[26px] font-semibold leading-tight tracking-[-0.025em] text-[var(--fg)] sm:text-[36px]">
        <span className="forma-mask-clip">
          <span className="forma-mask-roll forma-home-mask-roll">Turn any question into a tool.</span>
        </span>
      </h1>

      <form
        onSubmit={handleSubmit}
        onDragOver={(e) => { if (sourceSlot) { e.preventDefault(); setDragOver(true); } }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        className={`mt-8 w-full max-w-[600px] text-left ${dragOver ? "rounded-[26px] ring-2 ring-[var(--signal)] ring-offset-2 ring-offset-[var(--bg-canvas)]" : ""}`}
      >
        {sourceSlot ? <SourceComposerBar {...sourceSlot.composer} isHome /> : null}
        <div
          className="forma-home-prompt-wrap forma-home-in"
          data-has-text={canSend}
          style={{ "--home-delay": "120ms", "--home-dur": "380ms" } as CSSProperties}
        >
          <div className="forma-glass-bar forma-home-bar">
            {sourceSlot ? (
              <SourceAttachButton
                lang={sourceSlot.composer.lang}
                isHome
                onAddFiles={sourceSlot.composer.onAddFiles}
                onOpenPasteModal={sourceSlot.composer.onOpenPasteModal}
                onOpenWorkspaceMention={sourceSlot.composer.onOpenWorkspaceMention}
                onTrySampleBrief={sourceSlot.composer.onTrySampleBrief}
              />
            ) : null}
            <input
              ref={inputRef}
              data-testid="forma-home-input"
              value={prompt}
              onChange={(event) => {
                const next = event.target.value;
                setPrompt(next);
                if (sourceSlot && /(?:^|\s)@$/.test(next)) sourceSlot.onOpenMention();
              }}
              onPaste={handlePaste}
              type="text"
              enterKeyHint="send"
              autoComplete="off"
              spellCheck={false}
              disabled={isStreaming}
              placeholder={'Try "Plan a half marathon"'}
              aria-label="Ask Forma"
              className="h-10 min-w-0 flex-1 bg-transparent text-[15px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)]"
            />
          </div>
          <button
            type="submit"
            data-testid="forma-home-send-orb"
            data-has-text={orbActive}
            aria-label="Send prompt"
            disabled={isStreaming || !canSend}
            className={`forma-send-orb forma-press ${!orbActive && canSend ? "opacity-45" : ""}`}
          >
            <ArrowUp size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </form>

      <div className="mt-6 grid max-w-full grid-cols-2 items-center justify-center gap-1.5 sm:flex sm:flex-wrap" role="group" aria-label="Starter workspaces">
        {starters.map((starter, index) => (
          <button
            key={starter.id}
            type="button"
            data-testid={`forma-home-starter-${starter.id}`}
            onClick={() => onSelectStarter(starter.id)}
            disabled={isStreaming}
            style={{ "--home-delay": `${180 + index * 40}ms`, "--home-dur": "320ms" } as CSSProperties}
            className="forma-press forma-home-in inline-flex h-9 items-center justify-center gap-1.5 rounded-full sm:h-8 border border-[var(--line)] bg-[var(--surface-alt)] px-2.5 text-[13px] max-[360px]:px-1.5 max-[360px]:text-[12px] font-medium text-[var(--fg)] transition-colors duration-[180ms] hover:bg-[var(--surface-hover)] disabled:opacity-50"
          >
            {starter.icon && <starter.icon className="shrink-0 text-[var(--fg-muted)] max-[385px]:hidden" size={14} strokeWidth={1.7} aria-hidden="true" />}
            {starter.label}
          </button>
        ))}
      </div>

      {recentWorkspaces && recentWorkspaces.length > 0 && onSelectRecent ? (
        <div className="mt-5 flex max-w-[640px] flex-wrap items-center justify-center gap-1.5" role="group" aria-label="Recent workspaces">
          <span className="forma-home-in text-[12px] font-medium text-[var(--fg-muted)]" style={{ "--home-delay": "340ms", "--home-dur": "320ms" } as CSSProperties}>
            Recent
          </span>
          {recentWorkspaces.slice(0, 3).map((workspace, index) => (
            <button
              key={workspace.id}
              type="button"
              data-testid={`forma-home-recent-${workspace.id}`}
              aria-label={`Open ${workspace.title}`}
              onClick={() => onSelectRecent(workspace.id)}
              disabled={isStreaming}
              style={{ "--home-delay": `${340 + index * 40}ms`, "--home-dur": "320ms" } as CSSProperties}
              className="forma-press forma-home-in inline-flex h-8 max-w-[180px] items-center rounded-full border border-[var(--line)] bg-[var(--surface-alt)] px-3 text-[13px] font-medium text-[var(--fg)] transition-colors duration-[180ms] hover:bg-[var(--surface-hover)] disabled:opacity-50"
            >
              <span className="truncate">{workspace.title}</span>
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
