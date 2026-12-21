/* Pure OpenUI program helpers, STRICT prompt addenda, and rich-surface zoom hook for DesktopOpenUiOverlay. */
import { useLayoutEffect, useRef, useState } from "react";
import { mergeStatements } from "@openuidev/react-lang";
import { buildNotebookProgram, isNotebookIntent } from "@/engine/notebookIntent";
import { buildOutilProgram, detectOutilLang, patchOpenOutilProgram, repairOrFallbackOpenUi, routeOutilPrompt } from "@/engine/outilsIntent";
import { buildGitOutilProgram, routeGitOutilPrompt, type GitOutilId } from "@/engine/gitOutilsIntent";
import { buildWorkspaceProgram, routeWorkspacePrompt, type WorkspaceToolId } from "@/engine/workspaceIntent";
import { buildClarifyProgram, extractOutilArgs, type OutilId } from "@/engine/outilsCatalog";
import { buildMonidFallbackProgram, type MonidToolId } from "@/engine/monidIntent";
import { buildSystemToolProgram, detectDiskFocus, detectSystemMetric, routeSystemPrompt, type SystemToolId } from "@/engine/systemOutilsIntent";
import { formatLiveErrorFallback, notifyLiveError } from "./liveErrorNotice";
export { detectOutilLang, formatLiveErrorFallback, notifyLiveError };
import { containsSecretLeak, sanitizeOpenUiLiterals } from "@/engine/openuiSanitize";
import { TOOL_CATALOG_BY_ID, type DrawableToolId } from "@/engine/toolCatalog";
import { buildDesktopCompareFallback } from "@/openui/toolStrictPrompts";
import { OUTIL_SCALE_STEPS } from "@/openui/components/outils/cadre/OutilContextMenu";
import { EASE, clamp, emitOutilToast, prefersReduced } from "@/openui/components/outils/cadre/outilKit";
import type { DesktopOpenUiMode } from "./companionAction";
import { extractLassoLocalOpenUi } from "./lasso/lassoOfflineOpenUi";
import { CANVAS_COMPACT_SIGNATURES } from "./lasso/lassoPrompt";
import { componentNameForToolId, isDeskWidgetProgram, mergeDesktopOutilPrograms, openToolsInCode } from "./creationsBridge";
import { hasProgramComponent } from "./desktopOverlayPlacement";
export {
  attachDesktopOverlayEvents,
  isLassoScopedEvent,
  resolveConnectorId,
  sanitizeAndRepair,
  useDesktopOverlayEvents,
  type DesktopOverlayEventsOpts,
  type OverlayReplayReq,
} from "./desktopOverlayEvents";

export const STRICT_NOTEBOOK_ONLY =
  'STRICT: You can ONLY emit NotebookBoard (lined or grid). Emit ONLY:\nroot = Surface([nb])\n$notebook = ""\nnb = NotebookBoard(title, "lined" | "grid", ["SECTION", "[ ] task · 09:00", "• item"], $notebook, "en" | "fr")\nUse "grid" if the user asks for a grid/grille/quadrillé/carreaux, otherwise "lined". Keep title <= 26 chars. HARD LIMIT: every item <= 40 characters, counted, or it is cut off on screen: write it like a note, not a sentence ("Deep work — Priority 1 · 09:00"), drop filler words, never chain two facts in one item. Match the user\'s language exactly ("en" for English prompts). NEVER emit any other component.';

export const DESKTOP_RICH_ADDENDUM = [
  'Desktop visualization mode: emit a compact, root-first animated OpenUI Surface fitting cleanly above the fold. Everyday TRAIT Canvas primitives are available when they fit best: TranslateCard (translations/unit conversions, no SurfaceHeader), GlossCard (+ InkScene calligraphic SVG sketch when a visual clarifies a concept/dimensions), ScatterPlot (AI benchmarks & cost×quality Pareto trade-offs — NEVER BudgetSplit on $/1M rates), StepFlow (terminal errors/bugs/pipelines), AnnotatedExcerpt (contract/clause X-ray), AxisCompare (1×2 everyday diptych), LiveFormula (interactive arithmetic calculator, 0 dead sliders). Select every other component strictly from its group notes: NEVER emit any Git/GitHub tool unless the user explicitly mentions Git, GitHub, a PR, repo, commit, branch, diff, issue, or CI. For "décompte / compte à rebours / countdown / jusqu\'au <date>", emit CountdownBlock(["Label:YYYY-MM-DD"], $st, lang). For multi-criteria comparisons (A vs B), emit SurfaceHeader + WeightedMatrix ($pick = ""). For itemized PDF invoices/receipts, emit SurfaceHeader + MetricStrip(MetricTile) + BudgetSplit(BudgetSlice with exact 6th-arg amount). For Gmail/Drive/Calendar, emit GmailStack/DriveTray/CalendarPlanner. Never reply in prose.',
  CANVAS_COMPACT_SIGNATURES,
].join("\n");

export const DESKTOP_MULTI_ADDENDUM =
  'Multi-tool mode: emit ALL requested tools together inside root = Surface([t1, t2, ...]) with a distinct $state = "" variable per tool. Select each component strictly according to its group notes: "routine du matin / morning routine" -> MorningRoutine("HH:MM", ["Step:min", ...], $st, lang); "décompte / compte à rebours / countdown / jusqu\'au <date> / until <date>" -> CountdownBlock(["Label:YYYY-MM-DD"], $st, lang). NEVER emit a Git or GitHub tool (GitHubPrGate, GitCommitBox, etc.) unless the user explicitly mentions Git, GitHub, a PR, repo, commit, branch, diff, issue, or CI — words like "relecture" or "review" for notes/documents are NOT GitHub. ALWAYS extract and pass every concrete argument from the prompt (departure, steps, events, items, prices, names) to each tool — NEVER emit empty arrays [] or default values ("08:15") when the prompt supplies values. Match the user\'s language ("fr" or "en") for labels and the final lang argument. Never reply in prose.';

export const FOLLOW_UP_SURFACE_ADDENDUM =
  'Follow-up on open surface: the previous assistant message is the currently active OpenUI surface (with live $state values). Preserve ALL existing items/data and untouched widgets, apply only the requested edit/addition (if editing a tool\'s item array, update its props AND reset its $state variable to "" or update its JSON to match so stale $state never hides the change), and keep existing $state variable names. Emit valid root-first OpenUI Lang only, never prose.';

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

export function buildLocalRichFallback(prompt: string, lang: "fr" | "en" = "fr"): string {
  return routeGitOutilPrompt(prompt, lang)?.code ?? buildDesktopCompareFallback(prompt, lang) ?? buildNotebookProgram(prompt, lang).code;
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
  const effLang = detectOutilLang(prompt, lang);
  if (targetToolId) {
    const family = TOOL_CATALOG_BY_ID[targetToolId].family;
    let base: string;
    if (family === "system") base = buildSystemToolProgram(targetToolId as SystemToolId, effLang, detectSystemMetric(prompt), detectDiskFocus(prompt));
    else if (family === "monid") base = buildMonidFallbackProgram(targetToolId as MonidToolId, effLang, prompt);
    else if (family === "workspace") { const ws = routeWorkspacePrompt(prompt, { lang: effLang, connectedPlugins }); base = ws.kind === "plugin" || ws.kind === "workspace" ? ws.code : buildWorkspaceProgram(targetToolId as WorkspaceToolId, effLang); }
    else if (family === "git" || family === "github") base = buildGitOutilProgram(targetToolId as GitOutilId, effLang, extractRepoSlug(prompt));
    else { const oid = targetToolId as OutilId; base = openToolsInCode(currentCode).includes(oid) ? patchOpenOutilProgram(currentCode, oid, prompt, effLang) : buildOutilProgram(oid, effLang, extractOutilArgs(oid, prompt, fileContext, effLang)); }
    return isNotebookIntent(prompt) ? mergeDesktopOutilPrograms(base, buildNotebookProgram(prompt, effLang).code) : base;
  }
  const ws = routeWorkspacePrompt(prompt, { lang: effLang, connectedPlugins });
  const gitHit = routeGitOutilPrompt(prompt, effLang);
  const sysHit = routeSystemPrompt(prompt, effLang);
  const routed = routeOutilPrompt(prompt, { lang: effLang, mode: "offline", openToolIds: openToolsInCode(currentCode), currentCode, connectedPlugins, fileContext });
  if (mode === "canvas") {
    const src = (fileContext?.trim() || prompt).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const region = {
      id: "r1", rect: { x: 0, y: 0, w: 400, h: 200 }, points: [], maskedCount: 0, privateHit: false, sourceKind: "dom" as const,
      textBlocks: src.map((text, i) => ({ id: `b${i + 1}`, text, rect: { x: 0, y: i * 24, w: 380, h: 20 } })),
      textSummary: src.join("\n"), windowMeta: { app: "TRAIT", title: prompt.slice(0, 42) },
    };
    return extractLassoLocalOpenUi([region], effLang);
  }
  if (mode === "clarify") {
    if (routed.kind === "clarify") return routed.code;
    const fr = effLang === "fr";
    return buildClarifyProgram(fr ? "Par quel outil veux-tu commencer ?" : "Which tool should I open first?",
      fr ? ["Tâches & planning", "Repas de la semaine", "Budget de la semaine", "Agenda Google Calendar"] : ["Tasks & weekly plan", "Weekly meal plan", "Weekly budget envelopes", "Google Calendar schedule"], effLang);
  }
  const parts = [sysHit ? sysHit.code : "", ws.kind === "plugin" || ws.kind === "workspace" ? ws.code : "", gitHit ? gitHit.code : "", routed.kind === "tool" ? routed.code : "", mode === "notebook" || isNotebookIntent(prompt) ? buildNotebookProgram(prompt, effLang).code : ""].filter(Boolean);
  if (parts.length > 0) return parts.reduce((acc, next) => mergeDesktopOutilPrograms(acc, next));
  return routed.kind === "plugin" || routed.kind === "clarify" ? routed.code : buildLocalRichFallback(prompt, effLang);
}

export function useRichScale(cardRef: { current: HTMLDivElement | null }, active: boolean, fr: boolean) {
  const [idx, setIdx] = useState(2), scale = OUTIL_SCALE_STEPS[idx] ?? 1, prev = useRef(scale);
  useLayoutEffect(() => {
    const el = cardRef.current, from = prev.current; prev.current = scale; if (!el) return;
    el.style.transformOrigin = active && scale !== 1 ? "center center" : "";
    el.style.transform = active && scale !== 1 ? `scale(${scale})` : "";
    if (active && from !== scale && typeof window !== "undefined") window.dispatchEvent(new CustomEvent("forma:hit-regions-dirty"));
    if (!active || from === scale || prefersReduced() || typeof el.animate !== "function") return;
    const anim = el.animate([{ transform: `scale(${from})` }, { transform: `scale(${scale})` }], { duration: 240, easing: EASE.morph });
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
