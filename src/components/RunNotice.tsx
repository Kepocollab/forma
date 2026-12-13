import { useRef, useState } from "react";
import { setVolatileTabDraft, tabDrafts } from "@/engine/tabDraft";
import { RotateCcw } from "lucide-react";

const COPY = {
  fr: { text: "La création s’est interrompue au rechargement.", relaunch: "Relancer", keep: "Garder ce résultat" },
  en: { text: "The page reloaded before the tool was complete.", relaunch: "Run again", keep: "Keep this result" },
};

const QUOTA_TYPES = new Set(["promotion_blocked", "rate_limited", "limit_exceeded", "insufficient_balance", "missing_api_key"]);
const QUOTA_TEXT_RE = /quota|rate limit|429|free-model|free demo limit|insufficient.?balance|promotion_blocked/i;

function isQuotaFailure(failure?: string | null, failureType?: string | null): boolean {
  return Boolean((failureType && QUOTA_TYPES.has(failureType)) || (failure && QUOTA_TEXT_RE.test(failure)));
}

function extractResetHint(failure?: string | null): string | null {
  const match = failure?.match(/resets?\s+at\s+([0-9]{1,2}:[0-9]{2}\s*UTC(?:\s*\([^)]{1,24}\))?)/i);
  return match?.[1]?.trim() ?? null;
}

function failureLabel(fr: boolean, failure?: string | null, failureType?: string | null) {
  if (/measurement did not match/i.test(failure ?? "")) return fr ? "L’IA a changé une mesure de ta demande." : "The AI changed a measurement in your request.";
  if (/save|local mirror/i.test(failure ?? "")) return fr ? "Enregistrement impossible. Sauvegarde une copie avant de fermer." : "Could not save. Back up your work before closing.";
  if (/your value|existing work|changed while/i.test(failure ?? "")) return fr ? "Il y a un conflit avec tes modifications. Ton travail est conservé." : "This conflicts with your edits. Your work was kept.";
  if (/stopped sending|stalled|timeout|timed out/i.test(failure ?? "")) return fr ? "La réponse s’est arrêtée en cours de route." : "The response stopped before it finished.";
  if (failureType === "insufficient_balance" || /insufficient.?balance|credits?/i.test(failure ?? "")) {
    return fr ? "Crédits du fournisseur IA épuisés. Connecte ta clé API ou génère en local." : "AI provider credits are exhausted. Connect your own API key or build locally.";
  }
  if (failureType === "missing_api_key") {
    return fr ? "Aucune clé API IA configurée. Connecte ta clé ou génère en local." : "No AI API key is configured. Connect your own key or build locally.";
  }
  if (failureType === "promotion_blocked" || /free-model/i.test(failure ?? "")) {
    const reset = extractResetHint(failure);
    const tail = fr ? "Connecte ta clé API ou génère en local." : "Connect your own API key or build locally.";
    if (reset) return fr ? `Quota quotidien gratuit de l’IA atteint (réinitialisation à ${reset}). ${tail}` : `Daily free AI limit reached (resets at ${reset}). ${tail}`;
    return fr ? `Quota quotidien gratuit de l’IA atteint. ${tail}` : `Daily free AI limit reached. ${tail}`;
  }
  if (isQuotaFailure(failure, failureType)) {
    return fr ? "Limite de l’IA atteinte. Patiente un instant, connecte ta clé API ou génère en local." : "The AI rate limit was reached. Wait a moment, connect your own API key, or build locally.";
  }
  if (/network|fetch|offline|could not reach/i.test(failure ?? "")) return fr ? "La connexion à l’IA a été interrompue." : "The connection to the AI was interrupted.";
  return fr ? "La demande n’a pas abouti." : "This request could not finish.";
}

type DraftOwner = { id: string; startedAt: number };

function EditRequest({ owner, prompt, fr, submit, retry, demoteRetry }: {
  owner?: DraftOwner; prompt: string; fr: boolean; submit: (text: string) => void;
  retry: () => void; demoteRetry?: boolean;
}) {
  const field = "retryPrompt";
  const edit = useRef<HTMLButtonElement>(null);
  const draft = owner && tabDrafts(owner.id)[field];
  const pending = draft && typeof draft === "object" && "at" in draft && draft.at === owner?.startedAt &&
    "text" in draft && typeof draft.text === "string" ? draft.text : null;
  const [text,setText] = useState<string | null>(null);
  const forget = () => { if (owner) setVolatileTabDraft(owner.id,field,null); };
  function cancel() {
    forget();
    setText(null);
    requestAnimationFrame(() => edit.current?.focus());
  }
  const label = fr ? "Modifier la demande" : "Edit request";
  if (text === null) return <>
    {pending === null && <button type="button" data-testid="retry-generation" onClick={retry} className={`forma-press fs-inline-retry${demoteRetry ? "" : " fs-accent-action"}`}>
      <RotateCcw size={14} strokeWidth={1.75} aria-hidden="true"/>{fr ? COPY.fr.relaunch : COPY.en.relaunch}
    </button>}
    <button type="button" ref={edit} className={`forma-press fs-inline-retry${pending !== null && !demoteRetry ? " fs-accent-action" : ""}`}
      onClick={() => setText(pending ?? prompt)}>{pending === null ? label : fr ? "Reprendre ma correction" : "Continue editing"}</button>
  </>;

  return <form className="fs-revision" onSubmit={e => {
    e.preventDefault();
    if (!text.trim() || text.trim().length > 2000) return;
    forget();
    submit(text);
  }} onKeyDown={e => {
    if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
    e.preventDefault(); e.stopPropagation(); cancel();
  }}>
    <textarea data-testid="retry-prompt" autoFocus onFocus={e => {
        const field = e.currentTarget;
        if (field.selectionStart === 0 && field.selectionEnd === 0) field.setSelectionRange(field.value.length,field.value.length);
      }} rows={3} maxLength={2000} dir="auto" aria-label={label}
      value={text} onChange={e => {
        const next = e.currentTarget.value;
        setText(next);
        if (owner) setVolatileTabDraft(owner.id,field,next === prompt ? null : { at:owner.startedAt, text:next });
      }}/>
    <button type="submit" className="forma-press fs-inline-retry fs-accent-action" disabled={!text.trim() || text.trim().length > 2000}>
      {fr ? "Envoyer à l’IA" : "Send to AI"}
    </button>
    <button type="button" className="forma-press fs-inline-retry" onClick={cancel}>{fr ? "Annuler" : "Cancel"}</button>
  </form>;
}

/** Recover exactly the failed request. A completed or partial surface stays available in place. */
export function RunNotice({ prompt, lang, owner, onRelaunch, onKeep, canKeep, failed, failure, failureType, stopped, preserved, onEdit, onConnectKey, onBuildLocal }: {
  prompt: string; lang?: "fr" | "en"; owner?: DraftOwner; onEdit?: (text:string) => void;
  onRelaunch: () => void; onKeep: () => void; canKeep: boolean; failed?: boolean; failure?: string | null; failureType?: string | null;
  stopped?: boolean; preserved?: boolean; onConnectKey?: () => void; onBuildLocal?: () => void;
}) {
  const copy = COPY[lang ?? "en"];
  const fr = copy === COPY.fr;
  const status = failed ? failureLabel(fr, failure, failureType) : stopped ? fr ? "Génération arrêtée." : "Generation stopped." : copy.text;
  const quota = Boolean(failed && isQuotaFailure(failure, failureType));
  const demoteRetry = quota && Boolean(onBuildLocal || onConnectKey);
  return (
    <div data-testid="run-recovery" className="fs-recovery" data-revisable={!!onEdit || undefined}>
      <div className="fs-recovery-copy">
        {onEdit && <strong>{fr ? "Ta demande est toujours là." : "Your request is still here."}</strong>}
        <span role="status">{status}</span>
        {canKeep && <p>{preserved
          ? fr ? "La version précédente est toujours affichée." : "The previous version is still shown."
          : fr ? "Le résultat affiché est partiel." : "The result shown is partial."}</p>}
      </div>
      {quota && onBuildLocal && (
        <button type="button" data-testid="build-local-fallback" onClick={onBuildLocal} className="forma-press fs-inline-retry fs-accent-action">
          {fr ? "Générer en local" : "Build locally"}
        </button>
      )}
      {quota && onConnectKey && (
        <button type="button" data-testid="connect-api-key-fallback" onClick={onConnectKey} className={onBuildLocal ? "forma-press fs-inline-retry" : "forma-press fs-inline-retry fs-accent-action"}>
          {fr ? "Connecter une clé API" : "Connect API key"}
        </button>
      )}
      {onEdit ? <EditRequest owner={owner} prompt={prompt} fr={fr} submit={onEdit} retry={onRelaunch} demoteRetry={demoteRetry}/> :
        <button type="button" data-testid="retry-generation" onClick={onRelaunch} className={`forma-press fs-inline-retry${demoteRetry ? "" : " fs-accent-action"}`}>
          <RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />{copy.relaunch}
        </button>}
      {canKeep && <button type="button" onClick={onKeep} className="forma-press fs-inline-retry">
        {preserved ? fr ? "Garder cette version" : "Keep this version" : copy.keep}
      </button>}
    </div>
  );
}
