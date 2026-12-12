import { Check, Shield, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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

  useEffect(() => {
    if (!request) return;
    setSelectedIds(new Set(request.items.filter((i) => i.included).map((i) => i.id)));
  }, [request]);

  useEffect(() => {
    if (!request) return;
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onRefuseLocal();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const nodes = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => el.getClientRects().length > 0,
      );
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus({ preventScroll: true });
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus({ preventScroll: true });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      prev?.focus({ preventScroll: true });
    };
  }, [request, onRefuseLocal]);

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

  return (
    <div className="fixed inset-0 z-[75] flex items-end justify-center p-3 sm:items-center sm:p-6">
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={onRefuseLocal}
        className="forma-scrim forma-backdrop-scrim absolute inset-0 cursor-default"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="fc-consent-title"
        data-testid="remote-consent-modal"
        className="fc-modal forma-glass-modal relative flex max-h-[85dvh] w-full max-w-[480px] flex-col gap-3.5 rounded-[22px] border border-[var(--line-strong)] p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[12px] bg-[var(--surface-alt)] text-[var(--fg)]"
            >
              <Shield size={15} strokeWidth={1.8} />
            </span>
            <div className="min-w-0">
              <h2 id="fc-consent-title" className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--fg)]">
                {fr ? "Choisir ce qui est envoyé" : "Choose what leaves this device"}
              </h2>
              <p data-testid="consent-destination" className="truncate text-[12px] text-[var(--fg-muted)]">
                {fr ? "Destination :" : "Destination:"} {request.destination}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRefuseLocal}
            aria-label={fr ? "Fermer" : "Close"}
            className="forma-press forma-ghost inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--fg-muted)]"
          >
            <X size={15} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain pr-0.5">
          {request.items.map((item) => {
            const checked = selectedIds.has(item.id);
            return (
              <label
                key={item.id}
                data-testid={`consent-item-${item.id}`}
                data-checked={checked}
                className="fc-consent-item"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleItem(item.id)}
                  className="fc-checkbox-input"
                />
                <span className="fc-checkbox-box mt-0.5" data-checked={checked} aria-hidden="true">
                  {checked ? <Check size={11} strokeWidth={2.5} /> : null}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-[13px] font-medium text-[var(--fg)]">{item.label}</span>
                    <span className="shrink-0 text-[12px] text-[var(--fg-muted)]">
                      {itemKindLabel(item.kind, lang)}
                    </span>
                  </span>
                  <span className="mt-1 block max-h-40 overflow-auto whitespace-pre-wrap text-[13px] leading-snug text-[var(--fg-muted)] [overflow-wrap:anywhere]">
                    {item.preview}
                  </span>
                </span>
              </label>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
          <button
            type="button"
            data-testid="consent-refuse-btn"
            onClick={onRefuseLocal}
            className="fc-btn-secondary forma-press"
          >
            {fr ? "Refuser et rester en local" : "Decline and stay local"}
          </button>
          <button
            type="button"
            data-testid="consent-approve-btn"
            disabled={chosenCount === 0}
            onClick={() => onApproveSelection([...selectedIds])}
            className="fc-btn-primary forma-press"
          >
            {fr ? "Envoyer cette sélection" : "Send this selection"}
          </button>
        </div>
      </div>
    </div>
  );
}
