/* Pure OpenUI program helpers, STRICT prompt addenda, and rich-surface zoom hook for DesktopOpenUiOverlay. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { mergeStatements } from "@openuidev/react-lang";
import { buildNotebookProgram, isNotebookIntent } from "@/engine/notebookIntent";
import { buildOutilProgram, patchOpenOutilProgram, repairOrFallbackOpenUi, routeOutilPrompt } from "@/engine/outilsIntent";
import { buildGitOutilProgram, routeGitOutilPrompt, type GitOutilId } from "@/engine/gitOutilsIntent";
import { buildWorkspaceProgram, routeWorkspacePrompt, type WorkspaceToolId } from "@/engine/workspaceIntent";
import { buildClarifyProgram, buildFallbackProgram, extractOutilArgs, type OutilId } from "@/engine/outilsCatalog";
import { buildMonidFallbackProgram, type MonidToolId } from "@/engine/monidIntent";
import { LiveStreamError } from "@/engine/liveShared";
import { containsSecretLeak, sanitizeOpenUiLiterals } from "@/engine/openuiSanitize";
import { TOOL_CATALOG_BY_ID, type DrawableToolId } from "@/engine/toolCatalog";
import { buildDesktopCompareFallback } from "@/openui/toolStrictPrompts";
import { OUTIL_SCALE_STEPS } from "@/openui/components/outils/cadre/OutilContextMenu";
import { EASE, clamp, emitOutilToast, prefersReduced } from "@/openui/components/outils/cadre/outilKit";
import { removeOutilFromCode } from "@/openui/components/outils/cadre/useOutilDrag";
import { hasRenderableSurface } from "@/engine/transport";
import { link, type ConnectorId } from "@/connectors/demo/links";
import { OUTIL_SAVE_EVENT } from "@/storage/savedCreations";
import type { DesktopOpenUiMode } from "./companionAction";
import { componentNameForToolId, isDeskWidgetProgram, mergeDesktopOutilPrograms, openToolsInCode, saveOverlayToolCreation } from "./creationsBridge";
import { hasProgramComponent, type SurfaceKind } from "./desktopOverlayPlacement";
import { handleMonidConnectEvent } from "./monidOverlayRunner";
import { buildClarifyPickReplay } from "./clarifyPick";

export const STRICT_NOTEBOOK_ONLY =
  'STRICT: You can ONLY emit NotebookBoard (lined or grid). Emit ONLY:\nroot = Surface([nb])\n$notebook = ""\nnb = NotebookBoard(title, "lined" | "grid", ["SECTION", "[ ] task · 09:00", "• item"], $notebook, "en" | "fr")\nUse "grid" if the user asks for a grid/grille/quadrillé/carreaux, otherwise "lined". Keep title <= 26 chars. HARD LIMIT: every item <= 40 characters, counted, or it is cut off on screen: write it like a note, not a sentence ("Deep work — Priority 1 · 09:00"), drop filler words, never chain two facts in one item. Match the user\'s language exactly ("en" for English prompts). NEVER emit any other component.';

export const DESKTOP_RICH_ADDENDUM =
  'Desktop visualization mode: emit a compact, root-first OpenUI Surface fitting cleanly above the fold. Select every component strictly from its group notes: NEVER emit any Git/GitHub tool (GitHubPrGate, GitCommitBox, etc.) unless the user explicitly mentions Git, GitHub, a PR, repo, commit, branch, diff, issue, or CI (everyday words like "relecture" or "review" are NOT GitHub). For "décompte / compte à rebours / countdown / jusqu\'au <date>", emit CountdownBlock(["Label:YYYY-MM-DD"], $st, lang). For multi-criteria comparisons (A vs B), emit SurfaceHeader + a populated WeightedMatrix with domain-specific criteria, weights, scores (0-100), and pros/cons. For PDF invoices, receipts, or itemized CSV breakdowns, emit SurfaceHeader + MetricStrip(MetricTile) + BudgetSplit(BudgetSlice with exact line amount as the 6th argument so exact prices like 49.00 and 18.50 display verbatim). For Gmail, Google Drive, or Google Calendar topics, emit GmailStack, DriveTray, or CalendarPlanner. If the user asks for multiple tools or a tool plus NotebookBoard in one prompt, emit ALL requested components together inside root = Surface([...]) with distinct $state variables and ALWAYS pass every extracted prompt argument (departure "HH:MM", steps ["Name:min"], events ["Label:YYYY-MM-DD"], items, amounts, names) instead of leaving empty defaults. Never reply in prose.';

export const DESKTOP_MULTI_ADDENDUM =
  'Multi-tool mode: emit ALL requested tools together inside root = Surface([t1, t2, ...]) with a distinct $state = "" variable per tool. Select each component strictly according to its group notes: "routine du matin / morning routine" -> MorningRoutine("HH:MM", ["Step:min", ...], $st, lang); "décompte / compte à rebours / countdown / jusqu\'au <date> / until <date>" -> CountdownBlock(["Label:YYYY-MM-DD"], $st, lang). NEVER emit a Git or GitHub tool (GitHubPrGate, GitCommitBox, etc.) unless the user explicitly mentions Git, GitHub, a PR, repo, commit, branch, diff, issue, or CI — words like "relecture" or "review" for notes/documents are NOT GitHub. ALWAYS extract and pass every concrete argument from the prompt (departure, steps, events, items, prices, names) to each tool — NEVER emit empty arrays [] or default values ("08:15") when the prompt supplies values. Match the user\'s language ("fr" or "en") for labels and the final lang argument. Never reply in prose.';

export const FOLLOW_UP_SURFACE_ADDENDUM =
  'Follow-up on open surface: the previous assistant message is the currently active OpenUI surface (with live $state values). Preserve ALL existing items/data and untouched widgets, apply only the requested edit/addition (if editing a tool\'s item array, update its props AND reset its $state variable to "" or update its JSON to match so stale $state never hides the change), and keep existing $state variable names. Emit valid root-first OpenUI Lang only, never prose.';

export const resolveConnectorId = (raw: string): ConnectorId | null => {
  const k = raw.trim().toLowerCase();
  return k.includes("gmail") || k === "mail" ? "gmail" : k.includes("drive") ? "drive" : k.includes("calendar") || k === "agenda" ? "calendar" : k.includes("github") ? "github" : k === "git" ? "git" : null;
};

/** Strips desktop header markers while preserving `<external_data>` tags for upstream LLM/Monid calls. */
export const unwrapContextBlocks = (raw?: string): string | undefined =>
  raw?.trim() ? (raw.replace(/^\[(?:OUTIL BUREAU|SOURCE JOINTE)\s*·[^\]]*\]\r?\n?/gm, "").trim() || undefined) : undefined;

/** Strips wrapper tags strictly for local deterministic keyword routing. */
export const unwrapContextForLocal = (raw?: string): string | undefined =>
  unwrapContextBlocks(raw)?.replace(/<\/?external_data[^>]*>\r?\n?/gi, "").trim() || undefined;

const NON_REPO_OWNER = /^(?:fr|en|ui|ux|pm|am|kg|km|h|min|sec|pc|mac|ios|pdf|csv|xls|doc|png|jpg|svg|http|https)$/i;
function extractRepoSlug(prompt: string): string | undefined {
  const m = /(?:^|[\s([{"'])([a-z][a-z0-9_.-]{1,38}\/[a-z0-9_.-]{1,99})(?:$|[\s)\]}"',.;!?])/i.exec(prompt);
  const slug = m?.[1];
  if (!slug) return undefined;
  const [owner = "", repo = ""] = slug.split("/");
  if (NON_REPO_OWNER.test(owner) || !/[a-z]/i.test(repo) || /^\d+$/.test(repo)) return undefined;
  return slug;
}

/** True when the program contains a top-level statement for the explicitly requested target tool. */
export function matchesTargetTool(code: string, targetToolId: DrawableToolId | undefined): boolean {
  if (!targetToolId) return true;
  const comp = componentNameForToolId(targetToolId);
  return comp ? hasProgramComponent(code, comp) : true;
}

/** Preserves explicit auth/quota/service HTTP statuses instead of silently masking them as local fallback. */
export function formatLiveErrorFallback(error: unknown, lang: "fr" | "en"): string | null {
  if (!(error instanceof LiveStreamError)) return null;
  const fr = lang === "fr";
  const status = error.info.status;
  if (status === 401 || status === 403) return buildFallbackProgram(fr ? `Clé refusée (${status})` : `Key rejected (${status})`, fr ? "Vérifie ta clé API dans Réglages puis réessaie." : "Check your API key in Settings, then retry.", lang);
  if (status === 429) return buildFallbackProgram(fr ? "Quota IA atteint (429)" : "AI quota reached (429)", fr ? "Attends un instant ou change de clé dans Réglages." : "Wait a moment or switch key in Settings.", lang);
  if (status === 503 || status === 504) return buildFallbackProgram(fr ? `Service IA indisponible (${status})` : `AI service unavailable (${status})`, error.info.message || (fr ? "Réessaie dans un instant." : "Retry in a moment."), lang);
  return null;
}

export function buildLocalRichFallback(prompt: string, lang: "fr" | "en" = "fr"): string {
  return routeGitOutilPrompt(prompt, lang)?.code ?? buildDesktopCompareFallback(prompt, lang) ?? buildNotebookProgram(prompt, lang).code;
}

export function sanitizeAndRepair(raw: string, lang: "fr" | "en"): string {
  const sanitized = sanitizeOpenUiLiterals(raw).code;
  if (containsSecretLeak(sanitized)) return buildFallbackProgram(lang === "fr" ? "Contenu filtré" : "Content filtered", lang === "fr" ? "Sortie bloquée par sécurité." : "Output blocked for safety.", lang);
  const repaired = repairOrFallbackOpenUi(sanitized, lang);
  return repaired.code;
}

export function finalizeCandidate(candidate: string, usable: boolean, lang: "fr" | "en"): string {
  if (!usable) return "";
  const sanitized = sanitizeOpenUiLiterals(candidate).code;
  const repaired = containsSecretLeak(sanitized) ? null : repairOrFallbackOpenUi(sanitized, lang);
  return !repaired || repaired.usedFallback ? "" : repaired.code;
}

const TOP_COMP_STMT_RE = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([A-Z][A-Za-z0-9_]*)\s*\(/gm;
const ROOT_SURFACE_RE = /^\s*root\s*=\s*Surface\s*\(/m;

function readTopComponents(code: string): { stmtIds: Set<string>; compTypes: Set<string> } {
  const stmtIds = new Set<string>();
  const compTypes = new Set<string>();
  TOP_COMP_STMT_RE.lastIndex = 0;
  for (let m = TOP_COMP_STMT_RE.exec(code); m; m = TOP_COMP_STMT_RE.exec(code)) {
    const id = m[1], comp = m[2];
    if (!id || !comp || id === "root" || comp === "Surface") continue;
    stmtIds.add(id);
    compTypes.add(comp);
  }
  return { stmtIds, compTypes };
}

/** True once a streaming OpenUI program has at least one non-Surface component assignment. */
export function hasTopLevelComponent(code: string): boolean {
  return readTopComponents(code).compTypes.size > 0;
}

/** Reconciles a live follow-up program against an active surface without duplicating edited tools. */
export function reconcileFollowUpProgram(baseCode: string, nextCode: string): string {
  if (!baseCode.trim()) return nextCode;
  if (!nextCode.trim()) return baseCode;
  if (!ROOT_SURFACE_RE.test(nextCode)) {
    try { return mergeStatements(baseCode, nextCode, "root"); } catch { return nextCode; }
  }
  const base = readTopComponents(baseCode), next = readTopComponents(nextCode);
  const coversAllBase = base.compTypes.size > 0 && Array.from(base.compTypes).every((t) => next.compTypes.has(t));
  const modifiesExisting = Array.from(next.compTypes).some((t) => base.compTypes.has(t))
    || Array.from(next.stmtIds).some((id) => base.stmtIds.has(id));
  if (coversAllBase || modifiesExisting) return nextCode;
  if (isDeskWidgetProgram(baseCode) && isDeskWidgetProgram(nextCode)) {
    return mergeDesktopOutilPrograms(baseCode, nextCode);
  }
  return nextCode;
}

export function buildLocalFallback(
  prompt: string, targetToolId: DrawableToolId | undefined, mode: DesktopOpenUiMode, lang: "fr" | "en",
  connectedPlugins: readonly string[], currentCode: string, fileContext?: string,
): string {
  if (targetToolId) {
    const family = TOOL_CATALOG_BY_ID[targetToolId].family;
    let base: string;
    if (family === "monid") base = buildMonidFallbackProgram(targetToolId as MonidToolId, lang, prompt);
    else if (family === "workspace") { const ws = routeWorkspacePrompt(prompt, { lang, connectedPlugins }); base = ws.kind === "plugin" || ws.kind === "workspace" ? ws.code : buildWorkspaceProgram(targetToolId as WorkspaceToolId, lang); }
    else if (family === "git" || family === "github") base = buildGitOutilProgram(targetToolId as GitOutilId, lang, extractRepoSlug(prompt));
    else { const oid = targetToolId as OutilId; base = openToolsInCode(currentCode).includes(oid) ? patchOpenOutilProgram(currentCode, oid, prompt, lang) : buildOutilProgram(oid, lang, extractOutilArgs(oid, prompt, fileContext, lang)); }
    return isNotebookIntent(prompt) ? mergeDesktopOutilPrograms(base, buildNotebookProgram(prompt, lang).code) : base;
  }
  const ws = routeWorkspacePrompt(prompt, { lang, connectedPlugins });
  const gitHit = routeGitOutilPrompt(prompt, lang);
  const routed = routeOutilPrompt(prompt, { lang, mode: "offline", openToolIds: openToolsInCode(currentCode), currentCode, connectedPlugins, fileContext });
  if (mode === "clarify") {
    if (routed.kind === "clarify") return routed.code;
    const fr = lang === "fr";
    return buildClarifyProgram(fr ? "Par quel outil veux-tu commencer ?" : "Which tool should I open first?",
      fr ? ["Tâches & planning", "Repas de la semaine", "Budget de la semaine", "Agenda Google Calendar"] : ["Tasks & weekly plan", "Weekly meal plan", "Weekly budget envelopes", "Google Calendar schedule"], lang);
  }
  const parts = [ws.kind === "plugin" || ws.kind === "workspace" ? ws.code : "", gitHit ? gitHit.code : "", routed.kind === "tool" ? routed.code : "", mode === "notebook" || isNotebookIntent(prompt) ? buildNotebookProgram(prompt, lang).code : ""].filter(Boolean);
  if (parts.length > 0) return parts.reduce((acc, next) => mergeDesktopOutilPrograms(acc, next));
  return routed.kind === "plugin" || routed.kind === "clarify" ? routed.code : buildLocalRichFallback(prompt, lang);
}

export function useRichScale(cardRef: { current: HTMLDivElement | null }, active: boolean, fr: boolean) {
  const [idx, setIdx] = useState(2), scale = OUTIL_SCALE_STEPS[idx] ?? 1, prev = useRef(scale);
  useLayoutEffect(() => {
    const el = cardRef.current, from = prev.current; prev.current = scale; if (!el) return;
    el.style.zoom = active ? String(scale) : "";
    if (!active || from === scale || prefersReduced() || typeof el.animate !== "function") return;
    const anim = el.animate([{ transform: `scale(${clamp(from / scale, 0.5, 1.8).toFixed(4)})` }, { transform: "scale(1)" }], { duration: 240, easing: EASE.morph });
    return () => anim.cancel();
  }, [active, scale, cardRef]);
  const grow = () => setIdx((i) => clamp(i + 1, 0, OUTIL_SCALE_STEPS.length - 1));
  const shrink = () => setIdx((i) => clamp(i - 1, 0, OUTIL_SCALE_STEPS.length - 1));
  const expanded = scale > 1.05;
  const toggleExpand = () => setIdx((i) => (i >= 3 ? 2 : 3));
  const copy = () => {
    const text = cardRef.current?.innerText.trim();
    if (text) void navigator.clipboard?.writeText(text).then(() => emitOutilToast(fr ? "Copié." : "Copied."), () => emitOutilToast(fr ? "Copie impossible." : "Copy failed."));
  };
  return { scale, expanded, toggleExpand, grow, shrink, copy };
}

export interface OverlayReplayReq { id: number; taskId: number; prompt: string; localOnly?: boolean; mode?: DesktopOpenUiMode; targetToolId?: DrawableToolId; baseCode?: string; fromClarify?: boolean }

export interface DesktopOverlayEventsOpts {
  readonly taskId: number | null;
  readonly taskPrompt: string;
  readonly lang: "fr" | "en";
  readonly codeRef: { current: string };
  readonly preserveBaseRef: { current: string };
  readonly stateRef: { current: Record<string, unknown> };
  readonly savedIdsRef: { current: Map<string, string> };
  readonly pendingLinksRef: { current: Set<ConnectorId> };
  readonly lastPromptRef: { current: string };
  readonly lastModeRef: { current: DesktopOpenUiMode };
  readonly lastTargetToolRef: { current: DrawableToolId | undefined };
  readonly surfaceKindRef: { current: SurfaceKind };
  readonly closeTimerRef: { current: number | null };
  readonly setReplay: (next: OverlayReplayReq) => void;
  readonly setCode: (code: string) => void;
  readonly setStreamCode: (code: string) => void;
  readonly setState: (state: Record<string, unknown>) => void;
  readonly setClosingStatus: (closing: boolean) => void;
  readonly onClose: () => void;
}

/** Wires desktop tool pick, retry, local fallback, plugin connect, close-one, and save events. */
export function useDesktopOverlayEvents(opts: DesktopOverlayEventsOpts): void {
  const ref = useRef(opts);
  ref.current = opts;
  const activeTaskId = opts.taskId;
  useEffect(() => {
    if (typeof window === "undefined") return;
    const trigger = (next: Omit<OverlayReplayReq, "id" | "taskId">) => {
      const o = ref.current;
      if (o.taskId !== null && (next.prompt || o.lastPromptRef.current)) o.setReplay({ id: Date.now(), taskId: o.taskId, ...next });
    };
    const onPick = (e: Event) => {
      const detail = (e as CustomEvent<{ prompt?: string; toolId?: string }>).detail;
      const p = detail?.prompt?.trim();
      if (!p) return;
      const o = ref.current, fromClarify = hasProgramComponent(o.codeRef.current, "OutilClarify"), orig = o.lastPromptRef.current.trim() || o.taskPrompt.trim();
      if (fromClarify) { o.preserveBaseRef.current = ""; o.codeRef.current = ""; o.setCode(""); o.setStreamCode(""); }
      const pick = buildClarifyPickReplay({ choice: p, originalPrompt: orig, fromClarify, lang: o.lang, explicitToolId: detail?.toolId });
      trigger({ prompt: pick.prompt, mode: "auto", targetToolId: pick.targetToolId, baseCode: pick.baseCode, fromClarify: pick.fromClarify });
    };
    const onRetry = () => {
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
    const onLocal = () => { const o = ref.current; trigger({ prompt: o.lastPromptRef.current, localOnly: true, mode: o.lastModeRef.current, targetToolId: o.lastTargetToolRef.current }); };
    const onMonidStatus = (e: Event) => {
      const o = ref.current;
      const configured = (e as CustomEvent<{ configured?: boolean }>).detail?.configured === true;
      if (configured && hasProgramComponent(o.codeRef.current, "OutilPluginPrompt") && /"Monid"/i.test(o.codeRef.current)) {
        trigger({ prompt: o.lastPromptRef.current, mode: o.lastModeRef.current, targetToolId: o.lastTargetToolRef.current });
      }
    };
    const onConnect = (e: Event) => {
      const o = ref.current;
      const detail = (e as CustomEvent<{ plugin?: string; apiKey?: string; useEnv?: string }>).detail;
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
      const o = ref.current;
      const detail = (e as CustomEvent<{ toolId?: string; title?: string }>).detail;
      const compName = componentNameForToolId(detail?.toolId);
      if (!compName || !hasProgramComponent(o.codeRef.current, compName)) return;
      e.preventDefault();
      if (o.preserveBaseRef.current && hasProgramComponent(o.preserveBaseRef.current, compName)) {
        o.preserveBaseRef.current = removeOutilFromCode(o.preserveBaseRef.current, compName, detail?.title);
      }
      const next = removeOutilFromCode(o.codeRef.current, compName, detail?.title);
      if (!next) { o.preserveBaseRef.current = ""; o.codeRef.current = ""; o.setCode(""); o.setStreamCode(""); o.setState({}); o.onClose(); return; }
      o.codeRef.current = next; o.setCode(next); o.setStreamCode(next);
    };
    const onSave = (e: Event) => {
      const o = ref.current;
      const d = (e as CustomEvent<{ toolId?: string; title?: string; ink?: "amber" | "prussian" | "terra" | "forest" | "verm"; el?: HTMLElement | null }>).detail;
      if (!d?.toolId || !hasRenderableSurface(o.codeRef.current)) return;
      e.preventDefault();
      saveOverlayToolCreation({ toolId: d.toolId, title: d.title || d.toolId, ink: d.ink ?? "amber", el: d.el ?? null, code: o.codeRef.current, state: o.stateRef.current, savedIds: o.savedIdsRef.current });
    };
    window.addEventListener("forma:outil-pick", onPick); window.addEventListener("forma:outil-retry", onRetry); window.addEventListener("forma:outil-local", onLocal);
    window.addEventListener("forma:connect-plugin", onConnect); window.addEventListener("forma:monid-status-changed", onMonidStatus); window.addEventListener("forma:outil-close", onCloseOne); window.addEventListener(OUTIL_SAVE_EVENT, onSave);
    return () => {
      window.removeEventListener("forma:outil-pick", onPick); window.removeEventListener("forma:outil-retry", onRetry); window.removeEventListener("forma:outil-local", onLocal);
      window.removeEventListener("forma:connect-plugin", onConnect); window.removeEventListener("forma:monid-status-changed", onMonidStatus); window.removeEventListener("forma:outil-close", onCloseOne); window.removeEventListener(OUTIL_SAVE_EVENT, onSave);
    };
  }, [activeTaskId]);
}
