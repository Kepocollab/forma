import { ArrowUp, Square } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { StreamMode } from "@/engine/types";

export interface CommandScenario {
  id: string;
  shortLabel: string;
  tag: string;
}

export interface CommandDockProps {
  scenarios: CommandScenario[];
  activeScenarioId: string;
  onSelectScenario: (id: string) => void;
  onSubmitPrompt: (prompt: string) => void;
  isStreaming: boolean;
  onStop: () => void;
  mode?: StreamMode;
  promptMode?: "new" | "refine";
  onChangePromptMode?: (mode: "new" | "refine") => void;
  canRefine?: boolean;
}

const PLACEHOLDER_INSTANT = 'Try "Rent $2,400 vs buy $480k" or "10-day Japan trip for 2, €4500"…';
const PLACEHOLDER_INSTANT_MOBILE = "Rent vs buy, trip, sprint…";
const PLACEHOLDER_LIVE = "Describe any live interface to stream via OpenUI…";
const PLACEHOLDER_LIVE_MOBILE = "Describe any live workspace…";
const PLACEHOLDER_REFINE = 'Refine this screen (e.g. "switch to euros", "add a train option")…';
const PLACEHOLDER_REFINE_MOBILE = "Refine this screen…";

/**
 * Docked (never floating) command bar: lives in the root flex column as a
 * shrink-0 row, so it can never overlap workspace cards or toolbar buttons.
 */
export function CommandDock({
  scenarios,
  activeScenarioId,
  onSelectScenario,
  onSubmitPrompt,
  isStreaming,
  onStop,
  mode,
  promptMode,
  onChangePromptMode,
  canRefine,
}: CommandDockProps) {
  const [prompt, setPrompt] = useState("");
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 480px)").matches,
  );
  const inputRef = useRef<HTMLInputElement | null>(null);
  const pillRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const activePromptMode = promptMode ?? "new";
  const placeholder =
    activePromptMode === "refine"
      ? isMobile ? PLACEHOLDER_REFINE_MOBILE : PLACEHOLDER_REFINE
      : mode === "live"
        ? isMobile ? PLACEHOLDER_LIVE_MOBILE : PLACEHOLDER_LIVE
        : isMobile ? PLACEHOLDER_INSTANT_MOBILE : PLACEHOLDER_INSTANT;

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(max-width: 480px)");
    const onChange = (): void => setIsMobile(media.matches);
    onChange();
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const centerActive = () => {
      const el = pillRefs.current[activeScenarioId];
      if (!el || typeof el.scrollIntoView !== "function") return;
      const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ inline: "center", block: "nearest", behavior: reduce ? "auto" : "smooth" });
    };
    centerActive();
    window.addEventListener("resize", centerActive);
    return () => window.removeEventListener("resize", centerActive);
  }, [activeScenarioId]);

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const value = prompt.trim();
    if (!value || isStreaming) return;
    onSubmitPrompt(value);
    setPrompt("");
    inputRef.current?.blur();
  }

  return (
    <div className="shrink-0 border-t border-[var(--line)] bg-[var(--bg-canvas)]/95 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-md sm:px-5">
      <div className="forma-dock-shell mx-auto flex w-full max-w-[1220px] flex-col gap-1.5">
        <div
          role="group"
          aria-label="Quick scenarios"
          className="forma-scroll-x flex items-center gap-1 overflow-x-auto overscroll-contain py-0.5"
        >
          {scenarios.map((scenario) => {
            const active = scenario.id === activeScenarioId;
            return (
              <button
                key={scenario.id}
                ref={(el) => {
                  pillRefs.current[scenario.id] = el;
                }}
                type="button"
                onClick={() => onSelectScenario(scenario.id)}
                aria-pressed={active}
                className={`forma-press inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium tracking-[-0.005em] ${
                  active
                    ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                    : "bg-[var(--surface-alt)] text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`text-[12px] tabular-nums ${
                    active ? "opacity-80" : "text-[var(--signal-ink)]"
                  }`}
                >
                  {scenario.tag}
                </span>
                {scenario.shortLabel}
              </button>
            );
          })}
        </div>

        <form
          onSubmit={handleSubmit}
          className="forma-dock flex h-10 items-center gap-1 rounded-full border border-[var(--line-strong)] bg-[var(--surface)] p-1 ps-4 shadow-[var(--shadow-z2)]"
        >
          {canRefine && onChangePromptMode ? (
            <div role="group" aria-label="Prompt mode" className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-full bg-[var(--surface-alt)] p-0.5 text-[12px] font-medium">
              <button type="button" aria-pressed={activePromptMode === "new"} onClick={() => onChangePromptMode("new")} className={`forma-press inline-flex h-6 items-center rounded-full px-2 ${activePromptMode === "new" ? "bg-[var(--surface)] text-[var(--fg)] shadow-[var(--shadow-thumb)]" : "text-[var(--fg-muted)] hover:text-[var(--fg)]"}`}>New</button>
              <button type="button" aria-pressed={activePromptMode === "refine"} onClick={() => onChangePromptMode("refine")} className={`forma-press inline-flex h-6 items-center rounded-full px-2 ${activePromptMode === "refine" ? "bg-[var(--surface)] text-[var(--fg)] shadow-[var(--shadow-thumb)]" : "text-[var(--fg-muted)] hover:text-[var(--fg)]"}`}>Refine</button>
            </div>
          ) : null}
          <input
            ref={inputRef}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            type="text"
            enterKeyHint="send"
            autoComplete="off"
            spellCheck={false}
            placeholder={placeholder}
            aria-label="Describe the interface you want"
            className="h-8 min-w-0 flex-1 bg-transparent text-[16px] sm:text-[14.5px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)]"
          />

          {isStreaming ? (
            <button
              type="button"
              onClick={onStop}
              aria-label="Stop streaming"
              className="forma-press inline-flex h-8 shrink-0 items-center gap-2 rounded-full bg-[var(--surface-alt)] px-3.5 text-[12.5px] font-medium text-[var(--fg)]"
            >
              <Square size={10} strokeWidth={0} fill="currentColor" aria-hidden="true" />
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!prompt.trim()}
              aria-label="Send prompt"
              className="forma-press inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] disabled:pointer-events-none disabled:opacity-40"
            >
              <ArrowUp size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
