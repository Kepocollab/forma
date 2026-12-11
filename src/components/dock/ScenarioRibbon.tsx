import { useEffect, useRef } from "react";
import type { CommandScenario } from "@/components/CommandDock";

export interface ScenarioRibbonProps {
  scenarios: CommandScenario[];
  activeScenarioId: string;
  onSelectScenario: (id: string) => void;
}

/**
 * Six one-click scenario pills in a single compact scrollable row.
 * The active pill keeps a quiet tonal surface (never solid accent) so it
 * never competes with the surface primary CTA or the capsule Send orb.
 */
export function ScenarioRibbon({ scenarios, activeScenarioId, onSelectScenario }: ScenarioRibbonProps) {
  const pillRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const railRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = railRef.current;
    if (!el) return;
    const sync = (): void => {
      el.style.setProperty("--fade-l", el.scrollLeft > 2 ? "24px" : "0px");
      el.style.setProperty("--fade-r", el.scrollLeft + el.clientWidth < el.scrollWidth - 2 ? "24px" : "0px");
    };
    sync();
    el.addEventListener("scroll", sync, { passive: true });
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    observer?.observe(el);
    return () => {
      el.removeEventListener("scroll", sync);
      observer?.disconnect();
    };
  }, []);

  useEffect(() => {
    const centerActive = (): void => {
      const el = pillRefs.current[activeScenarioId];
      if (!el || typeof el.scrollIntoView !== "function") return;
      const reduce =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({
        inline: "center",
        block: "nearest",
        behavior: reduce ? "auto" : "smooth",
      });
    };
    centerActive();
    window.addEventListener("resize", centerActive);
    return () => window.removeEventListener("resize", centerActive);
  }, [activeScenarioId]);

  return (
    <div
      ref={railRef}
      role="group"
      aria-label="Quick scenarios"
      className="forma-scroll-x forma-fade-rail w-full overflow-x-auto overscroll-contain"
    >
      <div className="mx-auto flex w-max items-center gap-1 px-0.5 py-0.5">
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
              className={`forma-press inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[13px] font-medium tracking-[-0.005em] ${
                active
                  ? "border-[var(--line-strong)] bg-[var(--surface)] text-[var(--fg)] shadow-[var(--shadow-thumb)]"
                  : "border-transparent bg-[var(--surface-alt)] text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
              }`}
            >
              <span
                aria-hidden="true"
                className={`text-[12px] tabular-nums ${
                  active ? "opacity-70" : "text-[var(--signal-ink)]"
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
  );
}
