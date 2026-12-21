/**
 * Individual step row and collapsible body for GoogleCloudChecklist.
 * Keeps keyboard-accessible step headers sibling to checkboxes, overlapping GPU icon/label swaps,
 * flat inputs (zero focus glow), and GridRevealRow error disclosure.
 */
import { ArrowRight, Check, ClipboardPaste, Copy, ExternalLink, Loader2 } from "lucide-react";
import { useRef, type FormEvent, type JSX } from "react";
import { GridRevealRow } from "./GridRevealRow";
import { GmailIcon, GoogleCalendarIcon, GoogleDriveIcon } from "./GoogleBrandIcons";
import { GOOGLE_API_LINKS, type GoogleApiKey, type GuidedStepCopy } from "./googleChecklistData";

function ApiIcon({ id }: { readonly id: GoogleApiKey }): JSX.Element {
  if (id === "gmail") return <GmailIcon size={14} />;
  if (id === "drive") return <GoogleDriveIcon size={14} />;
  return <GoogleCalendarIcon size={14} />;
}

export interface GoogleChecklistStepProps {
  readonly step: GuidedStepCopy;
  readonly idx: number;
  readonly fr: boolean;
  readonly checked: boolean;
  readonly expanded: boolean;
  readonly openedApis: ReadonlySet<GoogleApiKey>;
  readonly copied: boolean;
  readonly clientId: string;
  readonly busy: boolean;
  readonly connectError: string | null;
  readonly onExpand: (idx: number) => void;
  readonly onToggleDone: (step: GuidedStepCopy, idx: number) => void;
  readonly onMarkDoneAndNext: (step: GuidedStepCopy, idx: number) => void;
  readonly onClickApi: (id: GoogleApiKey, url: string) => void;
  readonly onCopyUri: () => void;
  readonly onOpenExternal: (url: string) => void;
  readonly onClientIdChange: (value: string) => void;
  readonly onPasteClientId: () => void;
  readonly onConnectSubmit: (e: FormEvent) => void;
}

export function GoogleChecklistStep({
  step, idx, fr, checked, expanded, openedApis, copied, clientId, busy, connectError,
  onExpand, onToggleDone, onMarkDoneAndNext, onClickApi, onCopyUri, onOpenExternal,
  onClientIdChange, onPasteClientId, onConnectSubmit,
}: GoogleChecklistStepProps): JSX.Element {
  const lastErrRef = useRef<string | null>(null);
  if (connectError) lastErrRef.current = connectError;

  return (
    <div className="gcl-step" data-active={expanded ? "true" : "false"} data-checked={checked ? "true" : "false"}>
      <div className="gcl-step-row">
        <button
          type="button"
          role="checkbox"
          aria-checked={checked}
          data-no-drag=""
          data-testid={`gcl-step-${step.id}`}
          className="gcl-box forma-press"
          aria-label={step.title}
          onClick={() => onToggleDone(step, idx)}
        >
          <span className="gcl-box-swap" aria-hidden="true">
            <span className="gcl-num">{idx + 1}</span>
            <Check size={12} strokeWidth={2.5} className="gcl-check-glyph" />
          </span>
        </button>
        <button
          type="button"
          className="gcl-step-bar forma-press"
          data-no-drag=""
          aria-expanded={expanded}
          onClick={() => onExpand(idx)}
        >
          <span className="gcl-step-title" data-ink="">{step.title}</span>
        </button>
      </div>

      <div className="gcl-body-wrap" data-open={expanded ? "true" : "false"} aria-hidden={!expanded} inert={!expanded ? true : undefined}>
        <div className="gcl-body-inner">
          <div className="gcl-body" data-no-drag="">
            {step.id === "consent" || step.id === "client" ? <p className="gcl-hint">{step.hint}</p> : null}

            {step.id === "apis" ? (
              <div className="gcl-api-row">
                {GOOGLE_API_LINKS.map((api) => {
                  const hit = openedApis.has(api.id);
                  return (
                    <button
                      key={api.id}
                      type="button"
                      className="gcl-btn gcl-api-pill forma-press"
                      data-hit={hit ? "true" : undefined}
                      onClick={() => onClickApi(api.id, api.url)}
                    >
                      <ApiIcon id={api.id} />
                      <span>{api.label}</span>
                      <span className="gcl-api-swap" aria-hidden="true">
                        <ExternalLink size={10} strokeWidth={2} className="gcl-api-ext" />
                        <Check size={11} strokeWidth={2.4} className="gcl-api-hit" />
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : step.id === "client" ? (
              <div className="gcl-actions">
                <button
                  type="button"
                  className="gcl-btn forma-press"
                  data-testid="gcl-copy-uri"
                  data-copied={copied ? "true" : "false"}
                  onClick={onCopyUri}
                >
                  <span className="forma-copy-icon" aria-hidden="true">
                    <Copy size={12} strokeWidth={2} className="forma-copy-glyph" />
                    <Check size={12} strokeWidth={2.4} className="forma-check-glyph" />
                  </span>
                  <span className="forma-label-swap">
                    <span className="forma-label-swap-idle" aria-hidden={copied || undefined}>
                      {fr ? "Copier l’adresse" : "Copy address"}
                    </span>
                    <span className="forma-label-swap-active" aria-hidden={!copied || undefined}>
                      {fr ? "Adresse copiée" : "Address copied"}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className="gcl-btn gcl-btn-primary forma-press"
                  onClick={() => { onCopyUri(); if (step.url) onOpenExternal(step.url); }}
                >
                  <span>{step.cta}</span>
                  <ExternalLink size={11} strokeWidth={2} aria-hidden="true" />
                </button>
                <button type="button" className="gcl-next forma-press" onClick={() => onMarkDoneAndNext(step, idx)}>
                  <span>{fr ? "Fait" : "Done"}</span>
                  <ArrowRight size={12} strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            ) : step.id === "connect" ? (
              <form className="gcl-connect-form" onSubmit={onConnectSubmit}>
                <div className="gcl-input-row">
                  <input
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    value={clientId}
                    onChange={(e) => onClientIdChange(e.target.value)}
                    placeholder={fr ? "Colle ton ID Google ici…" : "Paste your Google ID here…"}
                    aria-label={fr ? "ID client Google" : "Google Client ID"}
                    data-testid="gcl-client-id-input"
                    className="gcl-input forma-field-flat"
                  />
                  <button type="button" className="gcl-btn forma-press" data-testid="gcl-paste-btn" onClick={onPasteClientId}>
                    <ClipboardPaste size={12} strokeWidth={2} aria-hidden="true" />
                    <span>{fr ? "Coller" : "Paste"}</span>
                  </button>
                </div>
                <div>
                  <button type="submit" disabled={busy || !clientId.trim()} data-testid="gcl-connect-btn" className="gcl-btn gcl-btn-primary gcl-connect-go forma-press">
                    {busy ? <Loader2 size={13} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
                    <span>{busy ? (fr ? "Connexion…" : "Connecting…") : (fr ? "Connecter Google" : "Connect Google")}</span>
                  </button>
                  <GridRevealRow open={Boolean(connectError)} innerClassName="pt-2">
                    <span role={connectError ? "alert" : undefined} className="gcl-err block">
                      {connectError ?? lastErrRef.current}
                    </span>
                  </GridRevealRow>
                </div>
              </form>
            ) : (
              <div className="gcl-actions">
                <button
                  type="button"
                  className="gcl-btn gcl-btn-primary forma-press"
                  onClick={() => { if (step.url) onOpenExternal(step.url); }}
                >
                  <span>{step.cta}</span>
                  <ExternalLink size={11} strokeWidth={2} aria-hidden="true" />
                </button>
                <button type="button" className="gcl-next forma-press" onClick={() => onMarkDoneAndNext(step, idx)}>
                  <span>{fr ? "Fait" : "Done"}</span>
                  <ArrowRight size={12} strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
