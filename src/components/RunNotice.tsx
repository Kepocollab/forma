import { RotateCcw } from "lucide-react";
import { detectLang } from "@/plan/planPrompt";
import { tokenize } from "@/plan/planTokens";

const COPY = {
  fr: { text: "Génération interrompue au rechargement. Rien n’a continué pendant la fermeture.", relaunch: "Relancer", keep: "Garder ce résultat" },
  en: { text: "Generation interrupted by the reload. Nothing ran while the page was closed.", relaunch: "Run again", keep: "Keep this result" },
};

function failureLabel(fr: boolean, failure?: string | null) {
  if (/save|local mirror/i.test(failure ?? "")) return fr ? "Enregistrement impossible. La version précédente est conservée." : "Could not save. The previous version was kept.";
  if (/your value|existing work|changed while/i.test(failure ?? "")) return fr ? "Il y a un conflit avec tes modifications. Ton travail est conservé." : "This conflicts with your edits. Your work was kept.";
  if (/stopped sending|stalled|timeout/i.test(failure ?? "")) return fr ? "Le flux s’est arrêté avant la fin." : "The stream stalled before finishing.";
  return fr ? "La demande n’a pas abouti." : "This request could not finish.";
}

/** Honest post-reload notice: offers a relaunch or keeping the partial result, never claims progress. */
export function RunNotice({ prompt, lang, onRelaunch, onKeep, canKeep, failed, failure, stopped, onEdit }: {
  prompt: string; lang?: "fr" | "en"; onEdit?: () => void; onRelaunch: () => void; onKeep: () => void; canKeep: boolean; failed?: boolean; failure?: string | null; stopped?: boolean;
}) {
  const copy = COPY[lang ?? detectLang(tokenize(prompt))];
  return (
    <div role="status" className="forma-reveal mb-2 flex flex-wrap items-center gap-2 rounded-[14px] bg-[var(--surface-alt)] px-3 py-2 text-[12px] text-[var(--fg-muted)]">
      <span className="min-w-0 flex-1">{failed ? failureLabel(copy === COPY.fr, failure) : stopped ? copy === COPY.fr ? "Génération arrêtée." : "Generation stopped." : copy.text}</span>
      <button type="button" data-testid="retry-generation" onClick={onRelaunch} className="forma-press inline-flex h-8 items-center gap-1 rounded-full bg-[var(--fg)] px-2.5 font-medium text-[var(--bg-canvas)]">
        <RotateCcw size={12} strokeWidth={1.75} aria-hidden="true" />{copy.relaunch}
      </button>
      {onEdit && <button type="button" className="forma-press fs-inline-retry" onClick={onEdit}>{copy === COPY.fr ? "Modifier la demande" : "Edit request"}</button>}
      {canKeep ? (
        <button type="button" onClick={onKeep} className="forma-press h-7 rounded-full px-2.5 font-medium text-[var(--fg)] hover:bg-[var(--surface-hover)]">{copy.keep}</button>
      ) : null}
    </div>
  );
}
