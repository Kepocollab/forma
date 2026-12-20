/* Desktop overlay window event wiring (pick, retry, local fallback, Monid chain, close-one, save). */
import { useEffect, useRef } from "react";
import { link, type ConnectorId } from "@/connectors/demo/links";
import { containsSecretLeak, sanitizeOpenUiLiterals } from "@/engine/openuiSanitize";
import { buildFallbackProgram } from "@/engine/outilsCatalog";
import { repairOrFallbackOpenUi } from "@/engine/outilsIntent";
import type { DrawableToolId } from "@/engine/toolCatalog";
import { hasRenderableSurface } from "@/engine/transport";
import { prefersReduced } from "@/openui/components/outils/cadre/outilKit";
import { removeOutilFromCode } from "@/openui/components/outils/cadre/useOutilDrag";
import { MONID_CHAIN_EVENT, type MonidChainDetail } from "@/openui/components/outils/monid/monidChain";
import { OUTIL_SAVE_EVENT } from "@/storage/savedCreations";
import { buildClarifyPickReplay } from "./clarifyPick";
import type { DesktopOpenUiMode } from "./companionAction";
import { componentNameForToolId, saveOverlayToolCreation } from "./creationsBridge";
import { hasProgramComponent, type SurfaceKind } from "./desktopOverlayPlacement";
import { handleMonidConnectEvent } from "./monidOverlayRunner";

export const resolveConnectorId = (raw: string): ConnectorId | null => {
  const k = raw.trim().toLowerCase();
  return k.includes("gmail") || k === "mail" ? "gmail" : k.includes("drive") ? "drive" : k.includes("calendar") || k === "agenda" ? "calendar" : k.includes("github") ? "github" : k === "git" ? "git" : null;
};

export function sanitizeAndRepair(raw: string, lang: "fr" | "en"): string {
  const sanitized = sanitizeOpenUiLiterals(raw).code;
  if (containsSecretLeak(sanitized)) return buildFallbackProgram(lang === "fr" ? "Contenu filtré" : "Content filtered", lang === "fr" ? "Sortie bloquée par sécurité." : "Output blocked for safety.", lang);
  return repairOrFallbackOpenUi(sanitized, lang).code;
}

export interface OverlayReplayReq { id: number; taskId: number; prompt: string; localOnly?: boolean; mode?: DesktopOpenUiMode; targetToolId?: DrawableToolId; baseCode?: string; fromClarify?: boolean }

export interface DesktopOverlayEventsOpts {
  readonly taskId: number | null; readonly taskPrompt: string; readonly lang: "fr" | "en";
  readonly codeRef: { current: string }; readonly preserveBaseRef: { current: string };
  readonly stateRef: { current: Record<string, unknown> }; readonly initialStateRef?: { current: Record<string, unknown> };
  readonly savedIdsRef: { current: Map<string, string> }; readonly pendingLinksRef: { current: Set<ConnectorId> };
  readonly lastPromptRef: { current: string }; readonly lastModeRef: { current: DesktopOpenUiMode };
  readonly lastTargetToolRef: { current: DrawableToolId | undefined }; readonly surfaceKindRef: { current: SurfaceKind };
  readonly closeTimerRef: { current: number | null }; readonly setReplay: (next: OverlayReplayReq) => void;
  readonly setCode: (code: string) => void; readonly setStreamCode: (code: string) => void;
  readonly setState: (state: Record<string, unknown>) => void; readonly setRenderKey?: (updater: (k: number) => number) => void;
  readonly setClosingStatus: (closing: boolean) => void; readonly onClose: () => void;
}

/** True when an overlay fallback event explicitly targets the Lasso subsystem rather than DesktopOverlay. */
export const isLassoScopedEvent = (event: Event): boolean =>
  (event as CustomEvent<{ scope?: string } | undefined>).detail?.scope === "lasso";

/** Attaches desktop overlay custom-event listeners to `window` and returns a clean disposer. */
export function attachDesktopOverlayEvents(ref: { current: DesktopOverlayEventsOpts }): () => void {
  if (typeof window === "undefined") return () => undefined;
  const trigger = (next: Omit<OverlayReplayReq, "id" | "taskId">) => {
    const o = ref.current;
    if (o.taskId !== null && (next.prompt || o.lastPromptRef.current)) o.setReplay({ id: Date.now(), taskId: o.taskId, ...next });
  };
  const onPick = (e: Event) => {
    const detail = (e as CustomEvent<{ prompt?: string; toolId?: string }>).detail, p = detail?.prompt?.trim();
    if (!p) return;
    const o = ref.current, fromClarify = hasProgramComponent(o.codeRef.current, "OutilClarify"), orig = o.lastPromptRef.current.trim() || o.taskPrompt.trim();
    const pick = buildClarifyPickReplay({ choice: p, originalPrompt: orig, fromClarify, lang: o.lang, explicitToolId: detail?.toolId });
    const run = () => {
      const c = ref.current;
      if (fromClarify) { c.preserveBaseRef.current = ""; c.codeRef.current = ""; c.setCode(""); c.setStreamCode(""); c.setClosingStatus(false); }
      trigger({ prompt: pick.prompt, mode: "auto", targetToolId: pick.targetToolId, baseCode: pick.baseCode, fromClarify: pick.fromClarify });
    };
    if (!fromClarify || prefersReduced() || (o.surfaceKindRef.current !== "rich" && o.surfaceKindRef.current !== "status")) { run(); return; }
    o.setClosingStatus(true);
    if (o.closeTimerRef.current !== null) window.clearTimeout(o.closeTimerRef.current);
    o.closeTimerRef.current = window.setTimeout(() => { ref.current.closeTimerRef.current = null; run(); }, 180);
  };
  const onRetry = (e: Event) => {
    if (isLassoScopedEvent(e)) return;
    const o = ref.current;
    if (!o.lastPromptRef.current || o.taskId === null) return;
    const run = () => {
      const c = ref.current;
      c.preserveBaseRef.current = ""; c.codeRef.current = ""; c.setCode(""); c.setStreamCode(""); c.setClosingStatus(false);
      trigger({ prompt: c.lastPromptRef.current, mode: c.lastModeRef.current, targetToolId: c.lastTargetToolRef.current });
    };
    if (prefersReduced() || (o.surfaceKindRef.current !== "rich" && o.surfaceKindRef.current !== "status")) { run(); return; }
    o.setClosingStatus(true);
    if (o.closeTimerRef.current !== null) window.clearTimeout(o.closeTimerRef.current);
    o.closeTimerRef.current = window.setTimeout(() => { ref.current.closeTimerRef.current = null; run(); }, 180);
  };
  const onLocal = (e: Event) => {
    if (isLassoScopedEvent(e)) return;
    const o = ref.current;
    trigger({ prompt: o.lastPromptRef.current, localOnly: true, mode: o.lastModeRef.current, targetToolId: o.lastTargetToolRef.current });
  };
  const onMonidStatus = (e: Event) => {
    const o = ref.current;
    if ((e as CustomEvent<{ configured?: boolean }>).detail?.configured === true && hasProgramComponent(o.codeRef.current, "OutilPluginPrompt") && /"Monid"/i.test(o.codeRef.current)) {
      trigger({ prompt: o.lastPromptRef.current, mode: o.lastModeRef.current, targetToolId: o.lastTargetToolRef.current });
    }
  };
  const onConnect = (e: Event) => {
    const o = ref.current, detail = (e as CustomEvent<{ plugin?: string; apiKey?: string; useEnv?: string }>).detail;
    const raw = detail?.plugin ?? "", id = resolveConnectorId(raw);
    if (raw.toLowerCase().includes("monid")) {
      void handleMonidConnectEvent(detail ?? {}).then((ok) => {
        if (ok) trigger({ prompt: ref.current.lastPromptRef.current, mode: ref.current.lastModeRef.current, targetToolId: ref.current.lastTargetToolRef.current });
      });
      return;
    }
    if (!id) return;
    o.pendingLinksRef.current.add(id); link(id);
    const isWs = id === "gmail" || id === "drive" || id === "calendar";
    trigger({ prompt: o.lastPromptRef.current, mode: isWs ? "auto" : "rich", targetToolId: o.lastTargetToolRef.current });
  };
  const onCloseOne = (e: Event) => {
    const o = ref.current, detail = (e as CustomEvent<{ toolId?: string; title?: string }>).detail;
    const compName = componentNameForToolId(detail?.toolId);
    if (!compName || !hasProgramComponent(o.codeRef.current, compName)) return;
    e.preventDefault();
    if (o.preserveBaseRef.current && hasProgramComponent(o.preserveBaseRef.current, compName)) o.preserveBaseRef.current = removeOutilFromCode(o.preserveBaseRef.current, compName, detail?.title);
    const next = removeOutilFromCode(o.codeRef.current, compName, detail?.title);
    if (!next) { o.preserveBaseRef.current = ""; o.codeRef.current = ""; o.stateRef.current = {}; if (o.initialStateRef) o.initialStateRef.current = {}; o.setCode(""); o.setStreamCode(""); o.setState({}); o.onClose(); return; }
    o.codeRef.current = next; o.setCode(next); o.setStreamCode(next);
  };
  const onSave = (e: Event) => {
    const o = ref.current, d = (e as CustomEvent<{ toolId?: string; title?: string; ink?: "amber" | "prussian" | "terra" | "forest" | "verm"; el?: HTMLElement | null }>).detail;
    if (!d?.toolId || !hasRenderableSurface(o.codeRef.current)) return;
    e.preventDefault();
    saveOverlayToolCreation({ toolId: d.toolId, title: d.title || d.toolId, ink: d.ink ?? "amber", el: d.el ?? null, code: o.codeRef.current, state: o.stateRef.current, savedIds: o.savedIdsRef.current });
  };
  const onMonidChain = (e: Event) => {
    const o = ref.current, d = (e as CustomEvent<MonidChainDetail>).detail;
    if (!d?.code) return;
    const safe = sanitizeAndRepair(d.code, o.lang);
    o.preserveBaseRef.current = ""; o.lastPromptRef.current = d.prompt || o.lastPromptRef.current;
    o.stateRef.current = {}; if (o.initialStateRef) o.initialStateRef.current = {}; o.setState({}); o.setRenderKey?.((k) => k + 1);
    o.codeRef.current = safe; o.setCode(safe); o.setStreamCode(safe);
  };
  const bindings: ReadonlyArray<readonly [string, EventListener]> = [
    ["forma:outil-pick", onPick], ["forma:outil-retry", onRetry], ["forma:outil-local", onLocal], ["forma:connect-plugin", onConnect],
    ["forma:monid-status-changed", onMonidStatus], [MONID_CHAIN_EVENT, onMonidChain], ["forma:outil-close", onCloseOne], [OUTIL_SAVE_EVENT, onSave],
  ];
  for (const [name, fn] of bindings) window.addEventListener(name, fn);
  return () => { for (const [name, fn] of bindings) window.removeEventListener(name, fn); };
}

/** Wires desktop tool pick, retry, local fallback, plugin connect, close-one, and save events. */
export function useDesktopOverlayEvents(opts: DesktopOverlayEventsOpts): void {
  const ref = useRef(opts); ref.current = opts;
  useEffect(() => attachDesktopOverlayEvents(ref), [opts.taskId]);
}
