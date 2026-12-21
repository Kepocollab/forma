/* Cartes OpenUI sobres (Clarifier, Plug-in manquant, Repli gracieux) — Warm Vellum/Charcoal. */
import { useEffect, useRef, useState } from "react";
import { AlertCircle, HelpCircle, KeyRound, Laptop, Plug, RotateCcw } from "lucide-react";
import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { GridRevealRow } from "@/components/studio/GridRevealRow";
import { usePanelPresence } from "@/components/studio/Popup";
import { GmailIcon, GoogleCalendarIcon, GoogleDriveIcon } from "@/components/studio/GoogleBrandIcons";
import { GitIcon, GitHubIcon, MonidIcon } from "@/components/studio/GitBrandIcons";
import { RovingPill, useRovingHighlight } from "@/hooks/useRovingHighlight";
import { configureMonidKey, fetchMonidStatus, MonidClientError, setMonidEnabled, type MonidStatus } from "@/engine/monidClient";
import { useFormaHost } from "@/openui/hostContext";
import "@/styles/outils.css";

function renderPluginBrand(plugin: string) {
  const k = plugin.toLowerCase();
  if (k.includes("monid")) return <MonidIcon size={18} className="gt-monid-mark shrink-0" />;
  if (k.includes("gmail") || k === "mail") return <GmailIcon size={18} />;
  if (k.includes("github")) return <GitHubIcon size={18} />;
  if (k === "git") return <GitIcon size={18} />;
  if (k.includes("drive")) return <GoogleDriveIcon size={17} />;
  if (k.includes("calendar") || k.includes("agenda")) return <GoogleCalendarIcon size={17} />;
  return <Plug size={15} strokeWidth={1.8} className="shrink-0 text-[var(--ink)]" aria-hidden="true" />;
}

function emitCustomEvent(name: string, detail: Record<string, string>): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

const MONID_PRIMARY = "outil-status-btn forma-press forma-focus-glow inline-flex min-h-[34px] cursor-pointer items-center gap-2 rounded-full bg-[var(--accent)] px-4 py-1.5 text-[13px] font-medium text-[var(--accent-fg)] transition-opacity [@media(hover:hover)]:hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40";

/** Monid activation: 1-click `.env` reactivation when available, inline masked key otherwise. */
function MonidActivation({ reason, fr }: { reason: string; fr: boolean }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState("");
  const [envReady, setEnvReady] = useState(false);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const [shownError, setShownError] = useState("");
  useEffect(() => { if (error) setShownError(error); }, [error]);
  const errorPresent = usePanelPresence(Boolean(error), 280);
  const sentPresent = usePanelPresence(sent, 280);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) inputRef.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    const ac = new AbortController();
    fetchMonidStatus(ac.signal, true).then((s) => { if (!ac.signal.aborted) setEnvReady(s.hasEnvKey === true && s.configured === false); }).catch(() => {});
    const onStatus = (e: Event) => { const detail = (e as CustomEvent<MonidStatus>).detail; if (detail) setEnvReady(detail.hasEnvKey === true && detail.configured === false); };
    window.addEventListener("forma:monid-status-changed", onStatus);
    return () => { ac.abort(); window.removeEventListener("forma:monid-status-changed", onStatus); };
  }, []);
  const activate = async (action: () => Promise<MonidStatus>) => {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const status = await action();
      if (!status.configured) throw new MonidClientError("invalid_api_key", 400);
      setKey(""); setOpen(false); setSent(true);
    } catch (e) {
      setError(e instanceof MonidClientError && (e.status === 400 || e.code === "invalid_api_key")
        ? (fr ? "Clé refusée : 8 à 256 caractères imprimables, sans espaces." : "Key rejected: 8 to 256 printable characters, no spaces.")
        : (fr ? "Activation refusée ou serveur injoignable." : "Activation rejected or server unreachable."));
    } finally { setBusy(false); }
  };
  const submit = () => {
    const trimmed = key.trim();
    if (trimmed.length < 8) { setError(fr ? "Clé trop courte (8 caractères minimum)." : "Key too short (8 characters minimum)."); return; }
    void activate(() => configureMonidKey(trimmed));
  };
  return (
    <div className="flex w-full flex-col items-start gap-3">
      <p className="text-[13px] leading-relaxed text-[var(--fg-muted)]">{reason}</p>
      <div className="flex w-full flex-col items-start">
        <div className="forma-liquid-expand w-full" data-open={!open ? "true" : "false"} aria-hidden={open} inert={open}>
          <div className="forma-liquid-inner">
            <div className="flex flex-col items-start">
              <button type="button" className={MONID_PRIMARY} disabled={busy} onClick={() => {
                if (envReady) void activate(() => setMonidEnabled(true)); else setOpen(true);
              }}>
                <Plug size={14} strokeWidth={1.8} aria-hidden="true" />
                <span>{fr ? "Activer Monid" : "Activate Monid"}</span>
              </button>
              <GridRevealRow open={envReady} className="w-full">
                <div className="pt-2">
                  <button type="button" disabled={busy} onClick={() => setOpen(true)} className="outil-status-btn forma-press forma-focus-glow inline-flex min-h-[28px] cursor-pointer items-center rounded-[6px] px-1 text-[12px] font-medium text-[var(--fg-muted)] underline decoration-[var(--line-strong)] underline-offset-2 [@media(hover:hover)]:hover:text-[var(--fg)] disabled:opacity-40">{fr ? "Utiliser une autre clé" : "Use another key"}</button>
                </div>
              </GridRevealRow>
            </div>
          </div>
        </div>
        <div className="forma-liquid-expand w-full" data-open={open ? "true" : "false"} aria-hidden={!open} inert={!open}>
          <div className="forma-liquid-inner">
            <form className="flex w-full flex-col gap-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
              <label className="forma-field-flat flex w-full items-center gap-2 rounded-full border border-[var(--line-strong)] bg-[var(--surface-alt)] px-3.5 py-1">
                <KeyRound size={14} strokeWidth={1.8} className="shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />
                <input ref={inputRef} type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => { setKey(e.target.value); setError(null); }}
                  placeholder={fr ? "Clé API Monid…" : "Monid API key…"} aria-label={fr ? "Clé API Monid" : "Monid API key"}
                  className="min-w-0 flex-1 border-0 bg-transparent py-1.5 text-[13px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-muted)]" />
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button type="submit" disabled={busy || key.trim().length < 8} className={MONID_PRIMARY}>{fr ? "Valider" : "Save"}</button>
                <button type="button" disabled={busy} onClick={() => { setOpen(false); setKey(""); setError(null); }} className="outil-status-btn forma-press forma-focus-glow inline-flex min-h-[34px] cursor-pointer items-center rounded-full border border-[var(--line-strong)] bg-[var(--surface-alt)] px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--fg)] transition-colors [@media(hover:hover)]:hover:bg-[var(--surface-hover)] disabled:opacity-40">{fr ? "Annuler" : "Cancel"}</button>
              </div>
            </form>
          </div>
        </div>
        <div className="forma-liquid-expand w-full" data-open={error ? "true" : "false"} aria-hidden={!error} inert={!error}>
          <div className="forma-liquid-inner">
            {errorPresent ? <p role={error ? "alert" : undefined} className="pt-2 text-[12px] leading-relaxed text-[var(--fg-muted)]">{error ?? shownError}</p> : null}
          </div>
        </div>
        <div className="forma-liquid-expand w-full" data-open={sent ? "true" : "false"} aria-hidden={!sent} inert={!sent}>
          <div className="forma-liquid-inner">
            {sentPresent ? <p className="pt-2 text-[12px] text-[var(--fg-muted)]">{fr ? "Monid activé." : "Monid activated."}</p> : null}
          </div>
        </div>
      </div>
    </div>
  );
}

export const OutilClarify = defineComponent({
  name: "OutilClarify",
  description:
    'Short clickable disambiguation card for ambiguous requests. Pass question, choices[], lang ("fr" | "en").',
  props: z.object({
    question: z.string(),
    choices: z.array(z.string()),
    lang: z.enum(["fr", "en"]).optional(),
  }),
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const roving = useRovingHighlight(".outil-status-btn");
    const fr = (props.lang ?? host?.lang ?? "en") === "fr";
    const choices = (props.choices ?? []).filter((c) => typeof c === "string" && c.trim().length > 0).slice(0, 6);
    return (
      <section
        {...(bindSource ? bindSource() : {})}
        className="outil-frame outil-status-card max-w-[440px] !rounded-[18px] !border !border-[var(--line-strong)] !bg-[var(--paper,var(--surface))] !shadow-[var(--obj-shadow)]"
        data-ink="amber"
        data-outil-status="clarify"
      >
        <header className="outil-frame-head flex min-h-[48px] items-center gap-2.5 px-4 pr-14 pt-2 pb-1 text-[14px] font-semibold text-[var(--fg)]">
          <HelpCircle size={15} strokeWidth={1.8} className="shrink-0 text-[var(--ink)]" aria-hidden="true" />
          <span className="outil-frame-title">{fr ? "Choisir un outil" : "Pick a tool"}</span>
        </header>
        <div className="flex flex-col gap-3 p-4 pt-2">
          <p className="text-[14px] font-medium leading-snug text-[var(--fg)]">{props.question}</p>
          <div
            ref={roving.containerRef}
            className="forma-roving-host flex flex-wrap gap-2"
            onPointerMove={roving.onPointerMove}
            onPointerLeave={roving.onPointerLeave}
            onFocusCapture={roving.onFocusCapture}
            onBlurCapture={roving.onBlurCapture}
          >
            <RovingPill style={roving.pillStyle} className="rounded-full" />
            {choices.map((choice) => (
              <button
                key={choice}
                type="button"
                onClick={() => emitCustomEvent("forma:outil-pick", { prompt: choice })}
                className="outil-status-btn forma-press forma-focus-glow relative z-[1] inline-flex min-h-[34px] cursor-pointer items-center rounded-full border border-[var(--line-strong)] bg-transparent px-3.5 py-1.5 text-[13px] font-medium text-[var(--fg)] transition-colors"
              >
                {choice}
              </button>
            ))}
          </div>
        </div>
      </section>
    );
  },
});

export const OutilPluginPrompt = defineComponent({
  name: "OutilPluginPrompt",
  description:
    'Sober card asking to connect a missing plugin (Gmail, Drive, Calendar, GitHub, Git, Monid). Pass plugin, reason, lang.',
  props: z.object({
    plugin: z.string(),
    reason: z.string(),
    lang: z.enum(["fr", "en"]).optional(),
  }),
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const fr = (props.lang ?? host?.lang ?? "en") === "fr";
    const plugin = props.plugin.trim() || "Plug-in";
    const isMonid = plugin.toLowerCase().includes("monid");
    const cta = fr ? `Connecter ${plugin}` : `Connect ${plugin}`;
    return (
      <section
        {...(bindSource ? bindSource() : {})}
        className="outil-frame outil-status-card max-w-[420px] !rounded-[18px] !border !border-[var(--line-strong)] !bg-[var(--paper,var(--surface))] !shadow-[var(--obj-shadow)]"
        data-ink="prussian"
        data-outil-status="plugin"
      >
        <header className="outil-frame-head flex min-h-[48px] items-center gap-2.5 px-4 pr-14 pt-2 pb-1 text-[14.5px] font-semibold text-[var(--fg)]">
          {renderPluginBrand(plugin)}
          <span className="outil-frame-title">{plugin}</span>
        </header>
        <div className="flex flex-col items-start gap-3 p-4 pt-2">
          {isMonid ? (
            <MonidActivation reason={props.reason} fr={fr} />
          ) : (
            <>
              <p className="text-[13px] leading-relaxed text-[var(--fg-muted)]">{props.reason}</p>
              <button
                type="button"
                onClick={() => emitCustomEvent("forma:connect-plugin", { plugin })}
                className="outil-status-btn forma-press forma-focus-glow inline-flex min-h-[34px] cursor-pointer items-center gap-2 rounded-full bg-[var(--accent)] px-4 py-1.5 text-[13px] font-medium text-[var(--accent-fg)] transition-opacity [@media(hover:hover)]:hover:opacity-90"
              >
                <Plug size={14} strokeWidth={1.8} aria-hidden="true" />
                <span>{cta}</span>
              </button>
            </>
          )}
        </div>
      </section>
    );
  },
});

export const OutilFallback = defineComponent({
  name: "OutilFallback",
  description:
    'Clean fallback card for errors, quota limits, unreadable files, or unknown components. Pass title, note, lang.',
  props: z.object({
    title: z.string(),
    note: z.string(),
    lang: z.enum(["fr", "en"]).optional(),
  }),
  component: ({ props, bindSource }) => {
    const host = useFormaHost();
    const scope = host?.workspaceId?.startsWith("lasso") ? "lasso" : "desktop";
    const fr = (props.lang ?? host?.lang ?? "en") === "fr";
    const title = props.title.trim() || (fr ? "Service momentanément indisponible" : "Temporarily unavailable");
    const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").trim();
    const note = props.note.trim();
    const showNote = note.length > 0 && norm(note) !== norm(title);
    return (
      <section
        {...(bindSource ? bindSource() : {})}
        className="outil-frame outil-status-card max-w-[440px] !rounded-[18px] !border !border-[var(--line-strong)] !bg-[var(--paper,var(--surface))] !shadow-[var(--obj-shadow)]"
        data-ink="verm"
        data-outil-status="fallback"
      >
        <header className="outil-frame-head flex min-h-[48px] items-center gap-2.5 px-4 pr-14 pt-2 pb-1 text-[14px] font-semibold text-[var(--fg)]">
          <AlertCircle size={15} strokeWidth={1.8} className="shrink-0 text-[var(--ink)]" aria-hidden="true" />
          <span className="outil-frame-title">{title}</span>
        </header>
        <div className="flex flex-col gap-3 p-4 pt-2">
          {showNote && <p className="text-[13px] leading-relaxed text-[var(--fg-muted)]">{note}</p>}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => emitCustomEvent("forma:outil-retry", { title, scope })}
              className="outil-status-btn forma-press forma-focus-glow inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-1.5 text-[13px] font-medium text-[var(--accent-fg)] transition-opacity [@media(hover:hover)]:hover:opacity-90"
            >
              <RotateCcw size={14} strokeWidth={1.8} aria-hidden="true" />
              <span>{fr ? "Réessayer" : "Retry"}</span>
            </button>
            <button
              type="button"
              data-testid="outil-fallback-local"
              onClick={() => emitCustomEvent("forma:outil-local", { title, scope })}
              className="outil-status-btn forma-press forma-focus-glow inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-full border border-[var(--line-strong)] bg-[var(--surface-alt)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--fg)] transition-colors [@media(hover:hover)]:hover:bg-[var(--surface-hover)]"
            >
              <Laptop size={14} strokeWidth={1.8} aria-hidden="true" />
              <span>{fr ? "Mode local" : "Open locally"}</span>
            </button>
            <button
              type="button"
              onClick={() => emitCustomEvent("forma:open-live-settings", { title })}
              className="outil-status-btn forma-press forma-focus-glow inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-full border border-[var(--line-strong)] bg-[var(--surface-alt)] px-3.5 py-1.5 text-[13px] font-medium text-[var(--fg)] transition-colors [@media(hover:hover)]:hover:bg-[var(--surface-hover)]"
            >
              <KeyRound size={14} strokeWidth={1.8} aria-hidden="true" />
              <span>{fr ? "Réglages" : "Settings"}</span>
            </button>
          </div>
        </div>
      </section>
    );
  },
});

export const OUTIL_STATUS_COMPONENTS = [OutilClarify, OutilPluginPrompt, OutilFallback] as const;
