import type { JSX } from "react";
import type { ContextLang } from "@/context/types";
import { dispatchOpenCreation, useSavedCreations } from "@/storage/savedCreations";

export const HOME_STARTER_PROMPTS: Readonly<Record<ContextLang, readonly string[]>> = {
  en: [
    "Split a $78.10 dinner between 4 friends with editable names",
    "Daily focus & habit dashboard for this week",
    "Plan my 3 priorities for tomorrow with time blocks",
  ],
  fr: [
    "Partage une addition de 78,10 € entre 4 amis avec prénoms modifiables",
    "Tableau d'habitudes et focus de la semaine",
    "Planifie mes 3 priorités de demain par créneaux",
  ],
};

export function HomeHeroHeader({ lang }: { lang: ContextLang }): JSX.Element {
  const fr = lang === "fr";
  return (
    <header className="fm-home-hero" data-testid="forma-home-hero">
      <h1 className="fm-home-headline">
        {fr ? "Une invite, un micro-outil vivant." : "Turn a prompt into a live micro-app."}
      </h1>
      <p className="fm-home-subhead">
        {fr
          ? "Demande une fois, obtiens un micro-outil cliquable à garder — pas un mur de texte."
          : "Ask once, get a live micro-app you can click and keep — not a wall of chat text."}
      </p>
    </header>
  );
}

export interface HomeStarterChipsProps {
  lang: ContextLang;
  disabled?: boolean;
  onSelect: (prompt: string) => void;
}

export function HomeStarterChips({ lang, disabled = false, onSelect }: HomeStarterChipsProps): JSX.Element {
  const fr = lang === "fr";
  const prompts = HOME_STARTER_PROMPTS[lang];
  return (
    <div
      className="fm-home-starters"
      role="group"
      aria-label={fr ? "Exemples d'invites" : "Starter prompts"}
      data-testid="forma-starter-chips"
    >
      {prompts.map((prompt) => (
        <button
          key={prompt}
          type="button"
          className="fm-starter-chip"
          data-testid="forma-starter-chip"
          disabled={disabled}
          onClick={() => onSelect(prompt)}
        >
          {prompt}
        </button>
      ))}
    </div>
  );
}

export function HomeRecentCreations({ lang, disabled = false }: { lang: ContextLang; disabled?: boolean }): JSX.Element | null {
  const items = useSavedCreations();
  if (items.length === 0) return null;
  const fr = lang === "fr";
  const recent = items.slice(0, 3);
  return (
    <div
      className="fm-home-recent"
      role="group"
      aria-label={fr ? "Créations récentes" : "Recent creations"}
      data-testid="forma-home-recent"
    >
      <span className="fm-recent-label">{fr ? "Récents" : "Recent"}</span>
      <div className="fm-recent-list">
        {recent.map((item) => (
          <button
            key={item.id}
            type="button"
            className="fm-recent-pill"
            data-testid="forma-recent-item"
            disabled={disabled}
            title={item.title}
            onClick={(e) => dispatchOpenCreation(item, e.currentTarget.getBoundingClientRect())}
          >
            <span className="fm-recent-title">{item.title}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
