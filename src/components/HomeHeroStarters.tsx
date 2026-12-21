import { useEffect, useState, type CSSProperties, type JSX } from "react";
import { Lasso, Link2, PenLine } from "lucide-react";
import type { ContextLang } from "@/context/types";
import { useChipStripFlip } from "@/components/context/chipTrayMotion";
import { inkCssVar } from "@/components/creations/SavedFolderIcon";
import { dispatchOpenCreation, useSavedCreations } from "@/storage/savedCreations";

const RECENT_EXIT_MS = 240;
const prefersReducedMotion = (): boolean => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export type HomeStarterActionId = "trace" | "link" | "notebook";

export interface HomeStarterItem {
  readonly id: HomeStarterActionId;
  readonly label: string;
  readonly prompt?: string;
}

export const HOME_STARTER_ITEMS: Readonly<Record<ContextLang, readonly HomeStarterItem[]>> = {
  en: [
    { id: "trace", label: "Try Trace" },
    { id: "link", label: "Link Trait" },
    { id: "notebook", label: "Write me a notebook", prompt: "Write me a notebook" },
  ],
  fr: [
    { id: "trace", label: "Tester Tracé" },
    { id: "link", label: "Lier Trait" },
    { id: "notebook", label: "Écris-moi un carnet", prompt: "Écris-moi un carnet" },
  ],
};

export const HOME_STARTER_PROMPTS: Readonly<Record<ContextLang, readonly string[]>> = {
  en: ["Write me a notebook"],
  fr: ["Écris-moi un carnet"],
};

export function HomeHeroHeader({ lang, hidden = false }: { lang: ContextLang; hidden?: boolean }): JSX.Element {
  const fr = lang === "fr";
  return (
    <header className="fm-home-hero" data-testid="forma-home-hero" aria-hidden={hidden ? true : undefined} inert={hidden ? true : undefined}>
      <h1 className="fm-home-headline">
        {fr ? "Une invite, un micro-outil vivant." : "Turn a prompt into a live micro-app."}
      </h1>
      <p className="fm-home-subhead">
        {fr
          ? "Demande, entoure ou relie — obtiens un micro-outil cliquable à garder, pas un mur de texte."
          : "Ask, circle, or link — get a live micro-app you can click and keep, not a wall of chat text."}
      </p>
    </header>
  );
}

export interface HomeStarterChipsProps {
  lang: ContextLang;
  disabled?: boolean;
  hidden?: boolean;
  onSelect: (prompt: string) => void;
  onTryTrace?: () => void;
  onLinkTrait?: () => void;
}

export function HomeStarterChips({
  lang, disabled = false, hidden = false, onSelect, onTryTrace, onLinkTrait,
}: HomeStarterChipsProps): JSX.Element {
  const fr = lang === "fr";
  const items = HOME_STARTER_ITEMS[lang];
  const handleClick = (item: HomeStarterItem): void => {
    if (item.id === "trace") { onTryTrace?.(); return; }
    if (item.id === "link") { onLinkTrait?.(); return; }
    if (item.prompt) onSelect(item.prompt);
  };
  return (
    <div
      className="fm-home-starters"
      role="group"
      aria-label={fr ? "Actions rapides" : "Quick actions"}
      data-testid="forma-starter-chips"
      aria-hidden={hidden ? true : undefined}
      inert={hidden ? true : undefined}
    >
      {items.map((item, index) => {
        const Icon = item.id === "trace" ? Lasso : item.id === "link" ? Link2 : PenLine;
        return (
          <button
            key={item.id}
            type="button"
            className="fm-starter-chip"
            data-testid="forma-starter-chip"
            data-starter-id={item.id}
            style={{ "--chip-i": index } as CSSProperties}
            disabled={disabled}
            onClick={() => handleClick(item)}
          >
            <Icon size={13} strokeWidth={1.85} className="fm-starter-chip-arrow" aria-hidden="true" />
            <span className="fm-starter-chip-label">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function HomeRecentCreations({ lang, disabled = false, hidden = false }: { lang: ContextLang; disabled?: boolean; hidden?: boolean }): JSX.Element {
  const items = useSavedCreations();
  const hasItems = items.length > 0;
  const [mounted, setMounted] = useState(() => items.slice(0, 3));
  const [open, setOpen] = useState(() => hasItems);

  useEffect(() => {
    if (hasItems) {
      setMounted(items.slice(0, 3));
      if (prefersReducedMotion()) { setOpen(true); return; }
      const raf = window.requestAnimationFrame(() => setOpen(true));
      return () => window.cancelAnimationFrame(raf);
    }
    setOpen(false);
    if (prefersReducedMotion()) {
      setMounted((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    const timer = window.setTimeout(() => setMounted((prev) => (prev.length === 0 ? prev : [])), RECENT_EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [hasItems, items]);

  const recentFlipRef = useChipStripFlip(mounted.map((item) => item.id).join("|"));
  const fr = lang === "fr";
  const isInert = hidden || !open;
  return (
    <div className="fm-home-recent-wrap" data-open={open ? "true" : "false"} aria-hidden={isInert ? true : undefined} inert={isInert ? true : undefined}>
      <div className="fm-home-recent-inner">
        {mounted.length > 0 && (
          <div
            className="fm-home-recent"
            role="group"
            aria-label={fr ? "Créations récentes" : "Recent creations"}
            data-testid="forma-home-recent"
          >
            <span className="fm-recent-label">{fr ? "Récents" : "Recent"}</span>
            <div ref={recentFlipRef} className="fm-recent-list">
              {mounted.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-flip-id={item.id}
                  className="fm-recent-pill"
                  data-testid="forma-recent-item"
                  style={{ "--recent-ink": inkCssVar(item.ink) } as CSSProperties}
                  disabled={disabled}
                  title={item.title}
                  onClick={(e) => dispatchOpenCreation(item, e.currentTarget.getBoundingClientRect())}
                >
                  <span className="fm-recent-title">{item.title}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
