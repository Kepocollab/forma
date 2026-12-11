import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";

export interface CodeStreamProps {
  code: string;
  isStreaming: boolean;
  /** Zero-based line indexes patched in place by `mergeStatements`. */
  highlightedLines?: ReadonlySet<number>;
}

const TOKEN_RE = /(\$[A-Za-z_][\w.]*|@[A-Za-z_][\w]*|\broot\b|"[^"]*")/g;

function renderLine(line: string): ReactNode[] {
  return line.split(TOKEN_RE).map((part, index) => {
    if (!part) return null;
    if (part === "root") {
      return (
        <span key={index} className="font-medium text-[var(--fg)]">
          {part}
        </span>
      );
    }
    if (part.startsWith("$")) {
      return (
        <span key={index} className="text-[var(--signal-ink)]">
          {part}
        </span>
      );
    }
    if (part.startsWith("@")) {
      return (
        <span key={index} className="font-medium text-[var(--positive)]">
          {part}
        </span>
      );
    }
    if (part.startsWith('"')) {
      return (
        <span key={index} className="text-[var(--fg-muted)]">
          {part}
        </span>
      );
    }
    return part;
  });
}

export function CodeStream({ code, isStreaming, highlightedLines }: CodeStreamProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const followRef = useRef(true);
  const wasStreamingRef = useRef(false);
  const lines = code.trim().length > 0 ? code.split("\n") : [];

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (isStreaming) {
      wasStreamingRef.current = true;
      if (followRef.current && el.scrollHeight > el.clientHeight) el.scrollTop = el.scrollHeight;
      return;
    }
    // Stream end: keep the user's position; only settle at the bottom if already following it.
    if (wasStreamingRef.current) {
      wasStreamingRef.current = false;
      if (followRef.current) el.scrollTop = el.scrollHeight;
    }
  }, [code, isStreaming]);

  function handleScroll(): void {
    const el = scrollRef.current;
    if (!el) return;
    followRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  }

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      style={{ "--surface": "var(--surface-alt)" } as CSSProperties}
      className="forma-mono forma-scroll-shadows min-h-0 flex-1 overflow-auto overscroll-contain rounded-[14px] bg-[var(--surface-alt)] py-3.5 text-[12px] leading-[1.8] text-[var(--fg)]"
    >
      {lines.length === 0 ? (
        <p className="px-4 text-[12px] text-[var(--fg-muted)]">
          Waiting for the first OpenUI Lang line…
        </p>
      ) : (
        lines.map((line, index) => (
          <div key={index} className="flex w-max min-w-full">
            <span
              aria-hidden="true"
              className="sticky left-0 w-10 shrink-0 select-none bg-[var(--surface-alt)] pr-2.5 text-right text-[12px] tabular-nums text-[var(--fg-muted)]"
            >
              {index + 1}
            </span>
            <span
              className={`min-w-0 whitespace-pre pr-4 ${
                highlightedLines?.has(index) ? "forma-line-patched" : ""
              }`}
            >
              {line.length > 0 ? renderLine(line) : "\u00A0"}
              {isStreaming && index === lines.length - 1 ? (
                <span
                  aria-hidden="true"
                  className="forma-caret ml-0.5 inline-block h-[13px] w-[5px] translate-y-[2px] rounded-[1px] bg-[var(--signal)]"
                />
              ) : null}
            </span>
          </div>
        ))
      )}
    </div>
  );
}
