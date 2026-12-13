import { Check, X } from "lucide-react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { ContextLang, RemoteConsentItem, RemoteConsentRequest } from "@/context/types";

export interface RemoteConsentModalProps {
  request: RemoteConsentRequest | null;
  lang: ContextLang;
  onRefuseLocal: () => void;
  onApproveSelection: (selectedItemIds: string[]) => void;
}

const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])';

function itemKindLabel(kind: RemoteConsentItem["kind"], lang: ContextLang): string {
  const fr = lang === "fr";
  if (kind === "prompt") return fr ? "Demande" : "Prompt";
  if (kind === "excerpt") return fr ? "Extrait" : "Excerpt";
  return fr ? "État" : "State";
}

export function RemoteConsentModal({
  request,
  lang,
  onRefuseLocal,
  onApproveSelection,
}: RemoteConsentModalProps) {
  const fr = lang === "fr";
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const refuse = useEffectEvent(onRefuseLocal);
  useLayoutEffect(() => {
    if (!request) return;
    setSelectedIds(new Set(request.items.filter((i) => i.included).map((i) => i.id)));
  }, [request]);

  useEffect(() => {
    if (!request) return;
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.querySelector("button")?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        refuse();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const nodes = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => el.getClientRects().length > 0,
      );
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (!dialogRef.current.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      prev?.focus({ preventScroll: true });
    };
  }, [request]);

  if (!request) return null;

  function toggleItem(id: string): void {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const chosenCount = selectedIds.size;
  const variant = request.intent === "variant";
  const retry = request.intent === "retry";
  const heading = variant ? fr ? "Créer un autre espace ?" : "Create a separate workspace?"
    : retry ? fr ? "Réessayer ici ?" : "Retry here?"
    : fr ? "Qu’envoyer à l’IA ?" : "What should the AI receive?";
  const help = variant ? fr ? "L’original reste intact. Le nouvel espace part des éléments cochés."
    : "The original stays intact. The new workspace starts from the checked items."
    : retry ? fr ? "Relis la demande avant de la renvoyer." : "Review your request before sending it again."
    : fr ? "Seul le texte sous les titres cochés sera envoyé." : "Only the text below the headings you check will be sent.";

  return <div className="fixed inset-0 z-[75] flex items-end justify-center p-2 sm:items-center sm:p-6">
    <button type="button" aria-hidden="true" tabIndex={-1} onClick={onRefuseLocal}
      className="forma-scrim forma-backdrop-scrim absolute inset-0 cursor-default" />
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="fc-consent-title"
      aria-describedby="fc-consent-effect fc-consent-destination" data-testid="remote-consent-modal"
      className="fc-modal fc-review">
      <header>
        <button type="button" onClick={onRefuseLocal} aria-label={fr ? "Fermer" : "Close"} className="forma-press forma-ghost">
          <X size={17} aria-hidden="true" />
        </button>
        <h2 id="fc-consent-title">{heading}</h2>
        <p id="fc-consent-effect">{help}</p>
      </header>
      <div className="fc-review-selection">
        {request.items.map(item => {
          const checked = selectedIds.has(item.id);
          const name = item.kind === "excerpt" ? item.label : itemKindLabel(item.kind, lang);
          return <label key={item.id} className="fc-consent-item" data-testid={`consent-item-${item.id}`} data-checked={checked}>
            <input type="checkbox" checked={checked} onChange={() => toggleItem(item.id)} className="fc-checkbox-input" />
            <span className="fc-checkbox-box" data-checked={checked} aria-hidden="true">
              {checked ? <Check size={11} strokeWidth={2.5} /> : null}
            </span>
            <span className="min-w-0 flex-1">
              <span className="fc-review-label">{name}</span>
              <span className="fc-review-text" data-columns={item.columns || undefined}>{item.preview}</span>
            </span>
          </label>;
        })}
      </div>
      <footer>
        <div className="fc-review-destination">
          <span id="fc-consent-destination" data-testid="consent-destination">
            <span className="sr-only">{fr ? "Destination : " : "Destination: "}</span>{request.destination}
          </span>
          <span role="status">{chosenCount}/{request.items.length}<span className="sr-only">{fr ? " à envoyer" : " to send"}</span></span>
        </div>
        <div className="fc-review-actions">
          <button type="button" data-testid="consent-refuse-btn" onClick={onRefuseLocal} className="forma-press">
            {fr ? "Annuler" : "Cancel"}
          </button>
          <button type="button" data-testid="consent-approve-btn" disabled={!chosenCount}
            onClick={() => onApproveSelection([...selectedIds])} className="fc-btn-primary forma-press">
            {retry ? fr ? "Renvoyer ici" : "Send again" : fr ? "Envoyer et créer" : "Send and create"}
          </button>
        </div>
      </footer>
    </div>
  </div>;
}
