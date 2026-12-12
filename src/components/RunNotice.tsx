import { RotateCcw } from "lucide-react";
import { detectLang } from "@/plan/planPrompt";
import { tokenize } from "@/plan/planTokens";

const COPY = {
  fr: { text: "Génération interrompue au rechargement. Rien n’a continué pendant la fermeture.", relaunch: "Relancer", keep: "Garder ce résultat" },
  en: { text: "Generation interrupted by the reload. Nothing ran while the page was closed.", relaunch: "Run again", keep: "Keep this result" },
};

/** Honest post-reload notice: offers a relaunch or keeping the partial result, never claims progress. */
export function RunNotice({ prompt, onRelaunch, onKeep, canKeep, failed }: {
  prompt: string; onRelaunch: () => void; onKeep: () => void; canKeep: boolean; failed?: boolean;
}) {
  const copy = COPY[detectLang(tokenize(prompt))];
  return (
    <div role="status" className="forma-reveal mb-2 flex flex-wrap items-center gap-2 rounded-[14px] bg-[var(--surface-alt)] px-3 py-2 text-[12px] text-[var(--fg-muted)]">
      <span className="min-w-0 flex-1">{failed ? copy === COPY.fr ? "La demande n’a pas abouti." : "This request could not finish." : copy.text}</span>
      <button type="button" data-testid="retry-generation" onClick={onRelaunch} className="forma-press inline-flex h-8 items-center gap-1 rounded-full bg-[var(--fg)] px-2.5 font-medium text-[var(--bg-canvas)]">
        <RotateCcw size={12} strokeWidth={1.75} aria-hidden="true" />{copy.relaunch}
      </button>
      {canKeep ? (
        <button type="button" onClick={onKeep} className="forma-press h-7 rounded-full px-2.5 font-medium text-[var(--fg)] hover:bg-[var(--surface-hover)]">{copy.keep}</button>
      ) : null}
    </div>
  );
}
