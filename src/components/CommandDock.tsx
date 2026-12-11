import { ArrowUp, Square } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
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
}

const PLACEHOLDER_INSTANT = "Ask for a simulator, comparison, or weekly plan…";
const PLACEHOLDER_LIVE = "Describe any custom interface for Live OpenUI Gateway…";

export function CommandDock({
  scenarios,
  activeScenarioId,
  onSelectScenario,
  onSubmitPrompt,
  isStreaming,
  onStop,
  mode,
}: CommandDockProps) {
  const [prompt, setPrompt] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const value = prompt.trim();
    if (!value || isStreaming) return;
    onSubmitPrompt(value);
    setPrompt("");
    inputRef.current?.focus();
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t from-[var(--bg-canvas)] via-[var(--bg-canvas)]/92 to-transparent px-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-6 sm:px-4 sm:pt-8">
      <div className="forma-dock-shell pointer-events-auto mx-auto w-full max-w-[760px]">
        <div className="mb-2 flex justify-center">
          <div
            role="group"
            aria-label="Quick scenarios"
            className="forma-scroll-x flex w-max max-w-full snap-x gap-1.5 overflow-x-auto overscroll-contain px-2 py-1.5 scroll-px-2"
          >
            {scenarios.map((scenario) => {
              const active = scenario.id === activeScenarioId;
              return (
                <button
                  key={scenario.id}
                  type="button"
                  onClick={() => onSelectScenario(scenario.id)}
                  aria-pressed={active}
                  className={`forma-press inline-flex h-8 shrink-0 snap-start items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-medium tracking-[-0.005em] ${
                    active
                      ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                      : "bg-[var(--surface-alt)] text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
                  }`}
                >
                  <span
                    className={`forma-mono text-[10px] tabular-nums ${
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
        </div>

        <form
          onSubmit={handleSubmit}
          className="forma-dock flex items-center gap-1 rounded-full border border-[var(--line-strong)] bg-[var(--surface)] p-1.5 ps-4 shadow-[var(--shadow-dock)]"
        >
          <input
            ref={inputRef}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            type="text"
            enterKeyHint="send"
            autoComplete="off"
            spellCheck={false}
            placeholder={mode === "live" ? PLACEHOLDER_LIVE : PLACEHOLDER_INSTANT}
            aria-label="Describe the interface you want"
            className="h-10 min-w-0 flex-1 bg-transparent text-[14.5px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)] sm:text-[15px]"
          />

          {isStreaming ? (
            <button
              type="button"
              onClick={onStop}
              aria-label="Stop streaming"
              className="forma-press inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-[var(--surface-alt)] px-4 text-[13px] font-medium text-[var(--fg)]"
            >
              <Square
                size={11}
                strokeWidth={0}
                fill="currentColor"
                aria-hidden="true"
              />
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!prompt.trim()}
              aria-label="Send prompt"
              className="forma-press inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] disabled:pointer-events-none disabled:opacity-40"
            >
              <ArrowUp size={17} strokeWidth={2} aria-hidden="true" />
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
