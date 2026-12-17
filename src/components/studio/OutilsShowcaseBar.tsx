import type { ChangeEvent, FormEvent, JSX } from "react";
import { Moon, Paperclip, RotateCcw, Send, Sun, X } from "lucide-react";
import { AtelierSelect, type AtelierOption } from "./AtelierSelect";
import { ALL_OUTIL_IDS, OUTIL_META, type OutilId, type OutilLang } from "@/engine/outilsIntent";
import type { FileGuardErrorCode } from "@/context/sources/fileGuard";
import type { ConnectorId } from "@/connectors/demo/links";
import type { DrawScenario } from "@/openui/components/outils/cadre/traitDrawEngine";

export type QaSimulatedError = "429" | "quota" | "missing_key" | "provider_down" | "invalid_openui" | "unknown_component";

export const CONNECTOR_IDS: readonly ConnectorId[] = ["gmail", "drive", "calendar", "github", "git"];
export const RAW_SYS_PATH_RE = /(?:^|\s)(~[^\s,;]*|\/[A-Za-z_.-][^\s,;]*|[A-Za-z]:[/\\][^\s,;]+|\.\.[/\\][^\s,;]+|%2e%2e[^\s,;]*|file:\/\/[^\s,;]+)/i;
export const singleLine = (s: string): string => s.replace(/\s*\n+\s*/g, " ").trim();
export const openToolsIn = (src: string): OutilId[] => ALL_OUTIL_IDS.filter((id) => src.includes(`${OUTIL_META[id].component}(`));
const isOutilId = (v: string): v is OutilId => (ALL_OUTIL_IDS as readonly string[]).includes(v);

export const resolveConnector = (raw: string): ConnectorId | null => {
  const k = raw.trim().toLowerCase();
  return k.includes("gmail") || k === "mail" ? "gmail" : k.includes("drive") ? "drive"
    : k.includes("calendar") || k.includes("agenda") ? "calendar" : k.includes("github") ? "github" : k === "git" ? "git" : null;
};

export const mapFileError = (code: FileGuardErrorCode): "empty" | "too_large" | "corrupted" | "unreadable" =>
  code === "empty" || code === "too_large" || code === "corrupted" ? code : "unreadable";

export const stripExternalTag = (raw: string): string =>
  raw.replace(/^<external_data[^>]*>\r?\n?/i, "").replace(/\r?\n?<\/external_data>$/i, "").trim();

const VALID_SCENARIOS = new Set<DrawScenario>(["normal", "rafale", "lent", "coupure", "error_before"]);

export function readQaInitParams() {
  if (typeof window === "undefined") return { lang: "fr" as OutilLang, theme: "light" as const, scenario: "normal" as DrawScenario, initialTools: [] as OutilId[], solo: false, gallery: false };
  const p = new URLSearchParams(window.location.search);
  const lang: OutilLang = p.get("lang") === "en" ? "en" : "fr";
  const theme: "light" | "dark" = p.get("theme") === "dark" ? "dark" : "light";
  const scenRaw = p.get("scenario") as DrawScenario | null;
  const gallery = p.get("all") === "1";
  const scenario: DrawScenario = scenRaw && VALID_SCENARIOS.has(scenRaw) ? scenRaw : gallery ? "rafale" : "normal";
  if (p.get("reduced") === "1") document.documentElement.dataset.motion = "off";
  const many = (p.get("tools") ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(isOutilId);
  const one = (p.get("tool") ?? "").trim().toLowerCase();
  const initialTools = gallery ? [...ALL_OUTIL_IDS] : many.length > 0 ? Array.from(new Set(many)).slice(0, 5) : isOutilId(one) ? [one] : [];
  const solo = gallery || p.get("solo") === "1";
  return { lang, theme, scenario, initialTools, solo, gallery };
}

export const SIMULATED_ERROR_COPY: Record<Exclude<QaSimulatedError, "invalid_openui" | "unknown_component">, readonly [string, string]> = {
  "429": ["Limite de requêtes (429)", "Trop de requêtes (429) — réessaie ou ouvre en local."],
  quota: ["Quota atteint", "Quota IA atteint — utilise le mode local."],
  missing_key: ["Clé IA manquante", "Clé IA manquante — mode local disponible."],
  provider_down: ["Fournisseur indisponible", "Fournisseur indisponible — ouvre en local."],
};

const SCENARIO_OPTIONS: readonly AtelierOption[] = [
  { value: "normal", label: "Normal" },
  { value: "rafale", label: "Rafale" },
  { value: "lent", label: "Lent" },
  { value: "coupure", label: "Coupure" },
  { value: "error_before", label: "Erreur avant" },
];

export interface OutilsShowcaseBarProps {
  readonly prompt: string;
  readonly theme: "light" | "dark";
  readonly scenario: DrawScenario;
  readonly replyLine: string;
  readonly attachedFileName: string | null;
  readonly hasOpenTools: boolean;
  readonly onPromptChange: (value: string) => void;
  readonly onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  readonly onFileChange: (e: ChangeEvent<HTMLInputElement>) => void;
  readonly onDetachFile: () => void;
  readonly onToggleTheme: () => void;
  readonly onScenarioChange: (scenario: DrawScenario) => void;
  readonly onRedraw: () => void;
  readonly onCloseTools: () => void;
  readonly onSimulateError: (kind: QaSimulatedError) => void;
}

const BTN = "inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[var(--line-strong)] bg-[var(--surface-alt)] px-3 py-1 text-[12.5px] font-medium text-[var(--fg)] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-45 cursor-pointer disabled:cursor-default whitespace-nowrap";

export function OutilsShowcaseBar(p: OutilsShowcaseBarProps): JSX.Element {
  return (
    <header className="flex min-w-0 flex-col gap-2.5 rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-3 sm:p-4 shadow-[var(--shadow-card)]">
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <span className="font-[var(--font-editorial)] text-[18px] font-semibold tracking-tight text-[var(--fg)]">Forma · Outils</span>
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <AtelierSelect
            testId="qa-scenario-select" ariaLabel="Scénario de tracé" value={p.scenario}
            options={SCENARIO_OPTIONS} onChange={(val) => p.onScenarioChange(val as DrawScenario)}
            className="min-h-[36px] min-w-[132px] py-1.5 text-[12.5px]"
          />
          <button type="button" data-testid="qa-theme-toggle" onClick={p.onToggleTheme}
            aria-label={p.theme === "dark" ? "Mode clair" : "Mode sombre"} className={BTN}>
            {p.theme === "dark" ? <Sun size={14} strokeWidth={1.8} aria-hidden="true" /> : <Moon size={14} strokeWidth={1.8} aria-hidden="true" />}
            <span>{p.theme === "dark" ? "Clair" : "Sombre"}</span>
          </button>
        </div>
      </div>

      <form onSubmit={p.onSubmit} className="flex flex-wrap sm:flex-nowrap items-center gap-2 min-w-0">
        <label className="inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--line-strong)] bg-[var(--surface-alt)] px-3 text-[12.5px] font-medium text-[var(--fg)] transition-colors hover:bg-[var(--surface-hover)]">
          <Paperclip size={14} strokeWidth={1.8} aria-hidden="true" />
          <span>Fichier</span>
          <input type="file" data-testid="qa-file-input" onChange={p.onFileChange} className="sr-only" />
        </label>
        <input type="text" data-testid="qa-prompt-input" value={p.prompt} onChange={(e) => p.onPromptChange(e.target.value)}
          placeholder="Minuteur 12 min, liste de courses, enveloppes…"
          className="min-h-[38px] min-w-0 flex-1 rounded-full border border-[var(--line-strong)] bg-[var(--bg-canvas)] px-4 py-1.5 text-[13.5px] text-[var(--fg)] placeholder:text-[var(--fg-muted)] focus:outline-none focus:border-[var(--focus-ring-edge)]" />
        <button type="submit" data-testid="qa-prompt-submit"
          className="inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[13px] font-semibold text-[var(--accent-fg)] transition-opacity hover:opacity-90 whitespace-nowrap">
          <Send size={14} strokeWidth={1.8} aria-hidden="true" />
          <span>Dessiner</span>
        </button>
      </form>

      {p.attachedFileName ? (
        <div className="flex items-center gap-2 text-[12px] text-[var(--fg-muted)]">
          <span className="truncate rounded-full bg-[var(--surface-alt)] px-2.5 py-0.5 text-[var(--fg)]">{p.attachedFileName}</span>
          <button type="button" onClick={p.onDetachFile} aria-label="Détacher le fichier"
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full hover:bg-[var(--surface-hover)] text-[var(--fg-muted)]">
            <X size={13} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
        <button type="button" data-testid="qa-redraw-btn" disabled={!p.hasOpenTools} onClick={p.onRedraw} className={BTN}>
          <RotateCcw size={13} strokeWidth={1.8} aria-hidden="true" /><span>Redessiner</span>
        </button>
        <button type="button" data-testid="qa-close-tool-btn" disabled={!p.hasOpenTools} onClick={p.onCloseTools} className={BTN}><span>Fermer outil</span></button>
        <button type="button" data-testid="qa-sim-429-btn" onClick={() => p.onSimulateError("429")} className={BTN}><span>Simuler 429</span></button>
        <button type="button" data-testid="qa-sim-invalid-btn" onClick={() => p.onSimulateError("invalid_openui")} className={BTN}><span>Simuler OpenUI invalide</span></button>
        <button type="button" data-testid="qa-sim-unknown-btn" onClick={() => p.onSimulateError("unknown_component")} className={BTN}><span>Simuler composant inconnu</span></button>
      </div>

      <p data-testid="qa-reply-line" role="status" className="min-w-0 truncate text-[13px] leading-snug text-[var(--fg-muted)]">
        {p.replyLine || "Prêt sur ton bureau."}
      </p>
    </header>
  );
}
