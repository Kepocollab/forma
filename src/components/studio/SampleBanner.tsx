import type { ContextLang } from "@/context/types";

export interface SampleBannerProps {
  lang: ContextLang;
  /** Dismisses the sample for good and returns to the clean home. */
  onClear: () => void;
}

/**
 * One quiet line above the morning briefing: the spaces on screen are a real
 * sample, fully editable, and can disappear in one gesture. It is never a
 * primary call to action, so it keeps the hairline treatment and no fill.
 */
export function SampleBanner({ lang, onClear }: SampleBannerProps) {
  const fr = lang === "fr";
  return (
    <div className="today-sample-banner" data-testid="sample-banner">
      <p>
        {fr ? "Aperçu modifiable · Tout reste sur cet appareil" : "Editable sample · Everything stays on this device"}
      </p>
      <button type="button" className="today-sample-clear forma-focus-glow forma-press min-h-11"
        data-testid="clear-sample-morning" onClick={onClear}>
        {fr ? "Effacer et partir de zéro" : "Clear & start fresh"}
      </button>
    </div>
  );
}
