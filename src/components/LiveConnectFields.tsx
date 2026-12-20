import { useEffect, useState, type ReactNode } from "react";
import { Check, ChevronDown, Copy } from "lucide-react";
import { useOpticalWave } from "@/hooks/useOpticalWave";
import type { TravelLensState } from "@/hooks/useTravelLens";
import { PROVIDER_PRESETS, type ProviderPreset } from "@/engine/providerCatalog";
import { ProviderBrandIcon } from "./studio/AiBrandIcons";

export const KEY_COMMAND = "npx @openuidev/cli@latest generate-api-key";
export const LIVE_FIELD_CLASS = "forma-field-flat h-11 min-h-11 w-full scroll-my-4 rounded-[14px] border border-[var(--line-strong)] bg-[var(--surface-alt)] px-3 text-[13px] max-sm:text-[16px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)] transition-colors duration-150";
export const LIVE_LABEL_CLASS = "mb-1.5 block text-[12px] leading-[18px] font-medium text-[var(--fg-muted)]";

const PILL = "forma-press relative z-10 inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 text-[12px] font-medium sm:px-2.5";
const ROW = "grid transition-[grid-template-rows,opacity] duration-300 [transition-timing-function:var(--ease-morph)] motion-reduce:transition-none";

/** 0fr <-> 1fr grid rows keep every view mounted while its height glides, with a 6px optical gutter so focus rings never clip. */
export function LiveModalRow({ open, compact = false, children }: { open: boolean; compact?: boolean; children: ReactNode }) {
  return (
    <div aria-hidden={!open || undefined} className={`${ROW} ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0 pointer-events-none"}`}>
      <div inert={!open} className="min-h-0 -mx-1.5 px-1.5 overflow-hidden overflow-clip">
        <div className={compact ? "py-0.5" : "pt-1.5 pb-3.5"}>{children}</div>
      </div>
    </div>
  );
}

interface ProviderGridProps {
  fr: boolean;
  lens: TravelLensState;
  preset: ProviderPreset;
  advancedEndpoint: boolean;
  editableEndpoint: boolean;
  baseUrl: string;
  onChoosePreset: (next: ProviderPreset) => void;
  onToggleAdvanced: () => void;
  onChangeBase: (next: string) => void;
}

/** Curated 9-provider selector grid paired with a rock-steady 68px endpoint slot. */
export function ProviderGrid({
  fr, lens, preset, advancedEndpoint, editableEndpoint, baseUrl,
  onChoosePreset, onToggleAdvanced, onChangeBase,
}: ProviderGridProps) {
  return (
    <>
      <div ref={lens.containerRef} role="group" aria-label={fr ? "Fournisseur" : "Live provider"}
        className="forma-lens-group relative grid grid-cols-2 gap-1 rounded-[18px] bg-[var(--surface-alt)] p-1 sm:grid-cols-3">
        {lens.lensStyle ? <span aria-hidden="true" data-testid="forma-travel-lens" className="forma-travel-lens rounded-full" style={lens.lensStyle} /> : null}
        {PROVIDER_PRESETS.map((option, index) => (
          <button key={option.id} ref={lens.setItemRef(option.id)} type="button" onClick={() => onChoosePreset(option)} aria-pressed={preset.id === option.id}
            className={`${PILL} ${PROVIDER_PRESETS.length % 2 === 1 && index === PROVIDER_PRESETS.length - 1 ? "max-sm:col-span-2" : ""} ${preset.id === option.id ? (lens.lensStyle ? "text-[var(--fg)]" : "bg-[var(--surface)] text-[var(--fg)] shadow-[var(--shadow-thumb)]") : "text-[var(--fg-muted)] hover:text-[var(--fg)]"}`}>
            <ProviderBrandIcon id={option.id} size={14} />
            <span className="truncate">{fr ? option.labelFr : option.label}</span>
          </button>
        ))}
      </div>
      <div className="mt-2.5 flex flex-col justify-center">
        <LiveModalRow open={preset.id !== "custom"} compact>
          <button type="button" aria-expanded={advancedEndpoint} aria-controls="live-base-url" onClick={onToggleAdvanced}
            className="forma-press inline-flex min-h-11 w-fit items-center text-[12px] text-[var(--fg-muted)] underline underline-offset-4 hover:text-[var(--fg)]">
            {fr ? "Endpoint avancé" : "Custom endpoint"}
          </button>
        </LiveModalRow>
        <LiveModalRow open={editableEndpoint}>
          <div className={preset.id === "custom" ? "" : "mt-0.5"}>
            <label className={LIVE_LABEL_CLASS} htmlFor="live-base-url">{fr ? "Adresse du fournisseur" : "Base URL"}</label>
            <input id="live-base-url" value={baseUrl} onChange={(event) => onChangeBase(event.target.value)}
              placeholder={preset.baseUrl || "https://api.example.com/v1"} autoComplete="off" spellCheck={false} className={LIVE_FIELD_CLASS} />
          </div>
        </LiveModalRow>
      </div>
    </>
  );
}

interface ApiKeyFieldProps {
  fr: boolean;
  preset: ProviderPreset;
  apiKey: string;
  copied: boolean;
  copyRef: React.RefObject<HTMLButtonElement | null>;
  onChangeApiKey: (next: string) => void;
  onCopyCommand: () => void;
}

/** Password input with unclipped focus ring and a fixed-height key helper slot so switching providers never shifts layout. */
export function ApiKeyField({ fr, preset, apiKey, copied, copyRef, onChangeApiKey, onCopyCommand }: ApiKeyFieldProps) {
  const [keyHelpOpen, setKeyHelpOpen] = useState(false);
  const copyWave = useOpticalWave("positive");
  useEffect(() => {
    if (preset.id !== "openui-gateway") setKeyHelpOpen(false);
  }, [preset.id]);

  return (
    <div>
      <label className={LIVE_LABEL_CLASS} htmlFor="live-api-key">{fr ? "Clé API" : "API key"}</label>
      <input id="live-api-key" type="password" value={apiKey} onChange={(event) => onChangeApiKey(event.target.value)}
        placeholder={fr ? "Colle ta clé" : preset.keyPlaceholder} autoComplete="off" spellCheck={false} className={LIVE_FIELD_CLASS} />
      <div className="mt-1">
        <LiveModalRow open={preset.id === "openui-gateway"}>
          <div className="text-[12px] text-[var(--fg-muted)]">
            <button
              type="button"
              aria-expanded={keyHelpOpen}
              aria-controls="live-key-help"
              onClick={() => setKeyHelpOpen((v) => !v)}
              className="forma-press inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg font-medium hover:text-[var(--fg)]"
            >
              <span>{fr ? "Obtenir une clé" : "Get a key"}</span>
              <ChevronDown
                size={14}
                strokeWidth={1.8}
                aria-hidden="true"
                className={`transition-transform duration-200 [transition-timing-function:var(--ease-morph)] motion-reduce:transition-none ${keyHelpOpen ? "rotate-180" : ""}`}
              />
            </button>
            <LiveModalRow open={keyHelpOpen} compact>
              <div id="live-key-help">
                <div className="mt-1 flex items-center justify-between gap-2 rounded-[12px] bg-[var(--surface-alt)] px-3 py-1">
                  <code className="forma-mono min-w-0 truncate text-[12px] text-[var(--fg-muted)]">{KEY_COMMAND}</code>
                  <button ref={copyRef} type="button" onPointerDown={copyWave.onPointerDown} onClick={(event) => { copyWave.trigger(event, "positive"); onCopyCommand(); }}
                    data-copied={copied ? "true" : "false"}
                    aria-label={fr ? "Copier la commande" : "Copy API key command"}
                    className={`forma-press forma-wave-host inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition-[transform,color] duration-200 [transition-timing-function:var(--ease-morph)] motion-reduce:transition-none ${copied ? "text-[var(--positive)]" : "text-[var(--fg-muted)] hover:text-[var(--fg)]"}`}>
                    <span className="forma-copy-icon" aria-hidden="true">
                      <Copy size={12} strokeWidth={1.8} className="forma-copy-glyph" aria-hidden="true" />
                      <Check size={12} strokeWidth={2.1} className="forma-check-glyph" aria-hidden="true" />
                    </span>
                    <span className="forma-label-swap">
                      <span className="forma-label-swap-idle whitespace-nowrap" aria-hidden={copied || undefined}>{fr ? "Copier" : "Copy"}</span>
                      <span className="forma-label-swap-active whitespace-nowrap" aria-hidden={!copied || undefined}>{fr ? "Copié" : "Copied"}</span>
                    </span>
                  </button>
                </div>
                <a href="https://console.thesys.dev/keys" target="_blank" rel="noopener noreferrer"
                  className="mt-1 inline-flex min-h-11 items-center whitespace-nowrap text-[12px] font-medium text-[var(--fg-muted)] hover:text-[var(--fg)]">
                  {fr ? "Ouvrir la console" : "Open console"} →
                </a>
              </div>
            </LiveModalRow>
          </div>
        </LiveModalRow>
      </div>
    </div>
  );
}
