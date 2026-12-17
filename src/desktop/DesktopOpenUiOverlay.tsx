import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Renderer } from "@openuidev/react-lang";
import { X } from "lucide-react";
import { RichSurfaceFrame } from "./RichSurfaceFrame";
import { formaLibrary } from "@/openui/library";
import { buildNotebookProgram, isNotebookIntent } from "@/engine/notebookIntent";
import { buildLogProgram, readLogRequest } from "@/engine/logsIntent";
import { buildOutilProgram, repairOrFallbackOpenUi, routeOutilPrompt } from "@/engine/outilsIntent";
import { buildGitOutilProgram, isGitHubOrGitTopic, routeGitOutilPrompt, type GitOutilId } from "@/engine/gitOutilsIntent";
import { preloadGitOutilChunks } from "@/openui/lazyGitOutils";
import { buildWorkspaceProgram, routeWorkspacePrompt, type WorkspaceToolId } from "@/engine/workspaceIntent";
import { preloadWorkspaceChunks } from "@/openui/lazyWorkspaceOutils";
import { assignFreshNotebookIds, componentNameForToolId, hasAnyOutil, isDeskWidgetProgram, mergeDesktopOutilPrograms, openToolsInCode, preloadSavedCreationChunks, prepareRestoredCreation, saveOverlayRichCreation, saveOverlayToolCreation } from "./creationsBridge";
import { redrawOutil } from "@/openui/components/outils/cadre/traitDrawEngine";
import { OUTIL_SCALE_STEPS, OutilContextMenu } from "@/openui/components/outils/cadre/OutilContextMenu";
import { EASE, clamp, emitOutilToast, prefersReduced } from "@/openui/components/outils/cadre/outilKit";
import { OUTIL_SAVE_EVENT, type SavedCreation } from "@/storage/savedCreations";
import { buildFallbackProgram, buildPluginProgram, type OutilId } from "@/engine/outilsCatalog";
import { containsSecretLeak, sanitizeOpenUiLiterals } from "@/engine/openuiSanitize";
import { streamLiveOpenUi } from "@/engine/liveClient";
import { hasRenderableSurface } from "@/engine/transport";
import { universalInstant } from "@/engine/universalInstant";
import { resolvePlanScenario } from "@/plan/planScenario";
import { link, useLinks, type ConnectorId } from "@/connectors/demo/links";
import { FormaHostContext, type FormaHost } from "@/openui/hostContext";
import { MAX_EXPANDED_OUTILS, saveLastToolState, setOutilBudgetLimit } from "@/openui/components/outils/cadre/outilBudgetStore";
import { removeOutilFromCode } from "@/openui/components/outils/cadre/useOutilDrag";
import { TOOL_CATALOG_BY_ID, type DrawableToolId } from "@/engine/toolCatalog";
import { buildDesktopCompareFallback, buildToolStrictPrompt, preloadToolChunk } from "@/openui/toolStrictPrompts";
import type { DesktopOpenUiMode } from "./companionAction";
import { buildMonidFallbackProgram } from "@/engine/monidIntent";
import { handleMonidConnectEvent, resolveMonidTarget, runMonidOverlayTask } from "./monidOverlayRunner";
import { useDesktopCanvasLayout } from "./desktopCanvasLayout";

const STRICT_NOTEBOOK_ONLY =
  'STRICT: You can ONLY emit NotebookBoard (lined or grid). Emit ONLY:\n$notebook = ""\nnb = NotebookBoard(title, "lined" | "grid", ["SECTION", "[ ] task", "• item"], $notebook, "fr" | "en")\nroot = Surface([nb])\nUse "grid" if the user asks for a grid/grille/quadrillé/carreaux, otherwise "lined". Keep title <= 26 chars. HARD LIMIT: every item <= 40 characters, counted, or it is cut off on screen: write it like a note, not a sentence ("Payer facture · 2 016 € · 20/12"), drop filler words, never chain two facts in one item. NEVER emit any other component.';

const DESKTOP_RICH_ADDENDUM =
  "Desktop visualization mode: emit a compact, directly manipulable OpenUI Surface fitting cleanly above the fold. For product/tech/city comparisons (A vs B), ALWAYS emit a populated WeightedMatrix with real criteria, weights, scores (0-100), and pros/cons — NEVER an empty ComparisonBoard (which is only for concrete €/$ price quotes) or empty EvidenceGrid. For ANY Gmail, Google Drive, or Google Calendar topic, ALWAYS emit GmailStack, DriveTray, or CalendarPlanner. For ANY Git/GitHub topic, ALWAYS pick the matching Git/GitHub Outil(s). If the user asks for multiple tools or a tool plus NotebookBoard in one prompt, emit ALL requested components together inside Surface([...]). Never reply in prose.";

export interface DesktopOverlayBounds { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number; }
export interface DesktopOpenUiTask { id: number; prompt: string; extraContext?: string; mode?: DesktopOpenUiMode; targetToolId?: DrawableToolId; savedCreation?: SavedCreation; }
export interface DesktopOpenUiOverlayProps { task: DesktopOpenUiTask | null; lang: "fr" | "en"; onClose: () => void; onStatus?: (phase: "think" | "work" | "done" | "error") => void; onChunk?: () => void; onOverlayBounds?: (bounds: DesktopOverlayBounds | null) => void; }

const resolveConnectorId = (raw: string): ConnectorId | null => { const k = raw.trim().toLowerCase();
  return k.includes("gmail") || k === "mail" ? "gmail" : k.includes("drive") ? "drive" : k.includes("calendar") || k.includes("agenda") ? "calendar" : k.includes("github") ? "github" : k === "git" ? "git" : null; };
const unwrapContextBlocks = (raw?: string): string | undefined => raw?.trim() ? (raw.replace(/^\[(?:OUTIL BUREAU|SOURCE JOINTE)\s*·[^\]]*\]\r?\n?/gm, "").replace(/<\/?external_data[^>]*>\r?\n?/gi, "").trim() || undefined) : undefined;

function buildLocalRichFallback(prompt: string, lang: "fr" | "en" = "fr"): string {
  return routeGitOutilPrompt(prompt, lang)?.code ?? buildDesktopCompareFallback(prompt, lang) ?? universalInstant(prompt)?.code ?? resolvePlanScenario(prompt)?.code ?? buildNotebookProgram(prompt).code;
}
function sanitizeAndRepair(raw: string, lang: "fr" | "en", fallbackPrompt?: string, rich = false): string {
  const sanitized = sanitizeOpenUiLiterals(raw).code; if (containsSecretLeak(sanitized)) return buildFallbackProgram(lang === "fr" ? "Contenu filtré" : "Content filtered", lang === "fr" ? "Sortie bloquée par sécurité." : "Output blocked for safety.", lang);
  const repaired = repairOrFallbackOpenUi(sanitized, lang);
  if (!repaired.usedFallback) return repaired.code;
  if (fallbackPrompt && (rich || isNotebookIntent(fallbackPrompt))) return buildLocalRichFallback(fallbackPrompt, lang);
  return repaired.code;
}
function finalizeCandidate(candidate: string, usable: boolean, lang: "fr" | "en"): string {
  if (!usable) return "";
  const sanitized = sanitizeOpenUiLiterals(candidate).code; const repaired = containsSecretLeak(sanitized) ? null : repairOrFallbackOpenUi(sanitized, lang);
  return !repaired || repaired.usedFallback ? "" : repaired.code;
}
function buildLocalFallback(prompt: string, targetToolId: DrawableToolId | undefined, mode: DesktopOpenUiMode, lang: "fr" | "en", connectedPlugins: readonly string[], currentCode: string, fileContext?: string): string {
  if (targetToolId) {
    const family = TOOL_CATALOG_BY_ID[targetToolId].family;
    let base: string;
    if (family === "workspace") { const ws = routeWorkspacePrompt(prompt, { lang, connectedPlugins }); base = ws.kind === "plugin" || ws.kind === "workspace" ? ws.code : buildWorkspaceProgram(targetToolId as WorkspaceToolId, lang); }
    else if (family === "git" || family === "github") base = buildGitOutilProgram(targetToolId as GitOutilId, lang, /\b([a-z0-9_.-]+\/[a-z0-9_.-]+)\b/i.exec(prompt)?.[1]);
    else { const routed = routeOutilPrompt(prompt, { lang, openToolIds: openToolsInCode(currentCode), currentCode, connectedPlugins, fileContext }); base = routed.kind === "tool" || routed.kind === "plugin" ? routed.code : buildOutilProgram(targetToolId as OutilId, lang); }
    return isNotebookIntent(prompt) ? mergeDesktopOutilPrograms(base, buildNotebookProgram(prompt).code) : base;
  }
  const ws = routeWorkspacePrompt(prompt, { lang, connectedPlugins });
  const gitHit = routeGitOutilPrompt(prompt, lang);
  const routed = routeOutilPrompt(prompt, { lang, openToolIds: openToolsInCode(currentCode), currentCode, connectedPlugins, fileContext });
  const parts = [ws.kind === "plugin" || ws.kind === "workspace" ? ws.code : "", gitHit ? gitHit.code : "", routed.kind === "tool" ? routed.code : "", mode === "notebook" || isNotebookIntent(prompt) ? buildNotebookProgram(prompt).code : ""].filter(Boolean);
  if (parts.length > 0) return parts.reduce((acc, next) => mergeDesktopOutilPrograms(acc, next));
  return routed.kind === "plugin" || routed.kind === "clarify" ? routed.code : buildLocalRichFallback(prompt, lang);
}

function useRichScale(cardRef: { current: HTMLDivElement | null }, active: boolean, fr: boolean) {
  const [idx, setIdx] = useState(2), scale = OUTIL_SCALE_STEPS[idx] ?? 1, prev = useRef(scale);
  useLayoutEffect(() => {
    const el = cardRef.current, from = prev.current; prev.current = scale; if (!el) return;
    el.style.zoom = active ? String(scale) : ""; if (!active || from === scale || prefersReduced() || typeof el.animate !== "function") return;
    const anim = el.animate([{ transform: `scale(${clamp(from / scale, 0.5, 1.8).toFixed(4)})` }, { transform: "scale(1)" }], { duration: 240, easing: EASE.morph });
    return () => anim.cancel();
  }, [active, scale, cardRef]);
  const grow = () => setIdx((i) => clamp(i + 1, 0, OUTIL_SCALE_STEPS.length - 1)), shrink = () => setIdx((i) => clamp(i - 1, 0, OUTIL_SCALE_STEPS.length - 1));
  const copy = () => { const text = cardRef.current?.innerText.trim(); if (text) void navigator.clipboard?.writeText(text).then(() => emitOutilToast(fr ? "Copié." : "Copied."), () => emitOutilToast(fr ? "Copie impossible." : "Copy failed.")); };
  return { scale, grow, shrink, copy };
}

/** Renders live OpenUI surfaces (full formaLibrary visualizations, 36 Trait tools incl. Monid, Logs, and NotebookBoard) over Windows Desktop Mode. */
export function DesktopOpenUiOverlay({ task, lang, onClose, onStatus, onChunk, onOverlayBounds }: DesktopOpenUiOverlayProps) {
  const [code, setCode] = useState(""); const [state, setState] = useState<Record<string, unknown>>({});
  const [renderKey, setRenderKey] = useState(0); const [streaming, setStreaming] = useState(false); const [richMenu, setRichMenu] = useState({ open: false, x: 0, y: 0 }); const [closingStatus, setClosingStatus] = useState(false); const closeTimerRef = useRef<number | null>(null);
  const [replay, setReplay] = useState<{ id: number; taskId: number; prompt: string; localOnly?: boolean; mode?: DesktopOpenUiMode; targetToolId?: DrawableToolId } | null>(null);
  const linked = useLinks(); const cardRef = useRef<HTMLDivElement | null>(null); const codeRef = useRef(""); codeRef.current = code;
  const stateRef = useRef<Record<string, unknown>>({}); stateRef.current = state; const savedIdsRef = useRef<Map<string, string>>(new Map()); const appliedSavedIdRef = useRef<number | null>(null); const initialStateRef = useRef<Record<string, unknown>>({});
  const lastPromptRef = useRef(""); const lastContextRef = useRef<string | undefined>(undefined); const lastModeRef = useRef<DesktopOpenUiMode>("auto"); const lastTargetToolRef = useRef<DrawableToolId | undefined>(undefined);
  const cbRef = useRef({ onStatus, onChunk, onClose, onOverlayBounds }); cbRef.current = { onStatus, onChunk, onClose, onOverlayBounds };
  const activeReplay = task && replay?.taskId === task.id ? replay : null;
  const activePrompt = activeReplay?.prompt ?? task?.prompt ?? ""; const activeRunId = activeReplay?.id ?? task?.id ?? 0;
  const activeLocalOnly = activeReplay?.localOnly ?? false; const activeMode: DesktopOpenUiMode = activeReplay?.mode ?? task?.mode ?? "auto"; const activeTargetTool: DrawableToolId | undefined = activeReplay ? activeReplay.targetToolId : task?.targetToolId;
  useEffect(() => { setOutilBudgetLimit(Number.POSITIVE_INFINITY); return () => setOutilBudgetLimit(MAX_EXPANDED_OUTILS); }, []);

  useEffect(() => { if (!task) { appliedSavedIdRef.current = null; setReplay(null); codeRef.current = ""; setCode(""); setState({}); initialStateRef.current = {}; setStreaming(false); savedIdsRef.current.clear(); setRichMenu((p) => (p.open ? { ...p, open: false } : p)); } }, [task]);

  const applyProgram = useCallback((nextCode: string, preserveState: boolean) => {
    const safe = sanitizeAndRepair(nextCode, lang); codeRef.current = safe; if (!preserveState) { setState({}); initialStateRef.current = {}; setRenderKey((k) => k + 1); } setCode(safe); setStreaming(false); cbRef.current.onStatus?.(/\bOutilFallback\s*\(/.test(safe) ? "error" : "done");
  }, [lang]);

  useEffect(() => {
    if (task?.savedCreation) {
      const c = task.savedCreation; if (appliedSavedIdRef.current === task.id) return;
      appliedSavedIdRef.current = task.id; preloadSavedCreationChunks(c.code); lastPromptRef.current = c.title; setReplay(null);
      if (c.toolId && c.toolStateSnapshot !== undefined) saveLastToolState(c.toolId, c.toolStateSnapshot); savedIdsRef.current.set(c.toolId ? `tool:${c.toolId}` : `rich:${c.title.slice(0, 32)}`, c.id);
      const safeRaw = sanitizeOpenUiLiterals(c.code).code; const restored = prepareRestoredCreation({ ...c, code: safeRaw }); const canMerge = hasRenderableSurface(codeRef.current) && isDeskWidgetProgram(codeRef.current) && isDeskWidgetProgram(restored.code);
      if (canMerge) { const mergedCode = mergeDesktopOutilPrograms(codeRef.current, restored.code); const mergedState = { ...stateRef.current, ...restored.state };
        initialStateRef.current = mergedState; codeRef.current = mergedCode; stateRef.current = mergedState; setState(mergedState); setCode(mergedCode); setStreaming(false); cbRef.current.onStatus?.("done"); return; }
      initialStateRef.current = restored.state; codeRef.current = restored.code; stateRef.current = restored.state; setState(restored.state); setRenderKey((k) => k + 1); setCode(restored.code); setStreaming(false); cbRef.current.onStatus?.("done"); return;
    }
    if (!task || !activePrompt.trim()) return;
    lastPromptRef.current = activePrompt; lastContextRef.current = unwrapContextBlocks(task.extraContext); lastModeRef.current = activeMode; lastTargetToolRef.current = activeTargetTool; const logs = readLogRequest(activePrompt);
    if (logs) { cbRef.current.onStatus?.("work"); applyProgram(buildLogProgram(logs, lang), false); return; }
    const connectedPlugins = Array.from(linked);
    const isWsTarget = activeTargetTool === "gmail" || activeTargetTool === "drive" || activeTargetTool === "calendar";
    if (activeTargetTool && isWsTarget && !connectedPlugins.includes(activeTargetTool)) {
      const label = activeTargetTool === "gmail" ? "Gmail" : activeTargetTool === "drive" ? "Google Drive" : "Google Calendar";
      const reason = lang === "fr" ? `Connecte ${label} pour utiliser ces données ici.` : `Connect ${label} to use that data here.`;
      cbRef.current.onStatus?.("work"); applyProgram(buildPluginProgram(label, reason, lang), false); return;
    }
    const monidTarget = resolveMonidTarget(activeTargetTool, activePrompt, activeMode);
    if (monidTarget) {
      if (activeLocalOnly) { applyProgram(buildMonidFallbackProgram(monidTarget, lang, activePrompt), false); return; }
      const ac = new AbortController(); cbRef.current.onStatus?.("think");
      void runMonidOverlayTask({ toolId: monidTarget, prompt: activePrompt, lang, signal: ac.signal, onStatus: (phase) => cbRef.current.onStatus?.(phase),
        onProgram: (nextCode, allowMerge) => {
          const mergeable = allowMerge && hasRenderableSurface(codeRef.current) && isDeskWidgetProgram(codeRef.current); applyProgram(mergeable ? mergeDesktopOutilPrograms(codeRef.current, nextCode) : nextCode, mergeable);
        } });
      return () => ac.abort();
    }
    const ws = routeWorkspacePrompt(activePrompt, { lang, connectedPlugins });
    if (!activeTargetTool && activeMode !== "rich" && ws.kind === "plugin") { cbRef.current.onStatus?.("work"); applyProgram(ws.code, false); return; }
    if (activeLocalOnly) {
      const rawLocal = buildLocalFallback(activePrompt, activeTargetTool, activeMode, lang, connectedPlugins, codeRef.current, lastContextRef.current);
      const localCode = activeMode === "notebook" || isNotebookIntent(activePrompt) ? assignFreshNotebookIds(rawLocal) : rawLocal;
      const prev = codeRef.current, canKeep = isDeskWidgetProgram(localCode) && isDeskWidgetProgram(prev);
      cbRef.current.onStatus?.("work"); applyProgram(canKeep ? mergeDesktopOutilPrograms(prev, localCode) : localCode, canKeep); return;
    }
    const notebookOnly = !activeTargetTool && activeMode === "notebook";
    if (activeTargetTool) preloadToolChunk(activeTargetTool); else if (ws.kind === "workspace") preloadWorkspaceChunks();
    if (isGitHubOrGitTopic(activePrompt)) preloadGitOutilChunks();
    let preserveBase = hasRenderableSurface(codeRef.current) && isDeskWidgetProgram(codeRef.current) ? codeRef.current : "";
    if (preserveBase && (Boolean(activeTargetTool) || activeMode === "auto" || activeMode === "notebook")) { setStreaming(true); cbRef.current.onStatus?.("think"); }
    else { preserveBase = ""; codeRef.current = ""; setCode(""); setState({}); initialStateRef.current = {}; setRenderKey((k) => k + 1); setStreaming(true); cbRef.current.onStatus?.("think"); }
    const ac = new AbortController(); let received = false; let pendingCode: string | null = null; let flushRaf = 0;
    const mergeBase = (src: string): string => (preserveBase && isDeskWidgetProgram(src) ? mergeDesktopOutilPrograms(preserveBase, src) : src);
    const flushChunk = () => {
      flushRaf = 0; if (ac.signal.aborted || pendingCode === null) return;
      const sanitized = sanitizeOpenUiLiterals(pendingCode).code; pendingCode = null;
      if (preserveBase && !isDeskWidgetProgram(sanitized)) return;
      const next = mergeBase(sanitized); codeRef.current = next; setCode(next);
    };
    const finishWith = (candidate: string) => {
      if (flushRaf) { window.cancelAnimationFrame(flushRaf); flushRaf = 0; }
      if (ac.signal.aborted) return;
      const usable = notebookOnly ? /\bNotebookBoard\s*\(/.test(candidate) && hasRenderableSurface(candidate) : hasRenderableSurface(candidate);
      let safe = finalizeCandidate(candidate, usable, lang);
      if (!safe) safe = buildLocalFallback(activePrompt, activeTargetTool, activeMode, lang, connectedPlugins, codeRef.current, lastContextRef.current);
      if (containsSecretLeak(safe)) safe = buildFallbackProgram(lang === "fr" ? "Contenu filtré" : "Content filtered", lang === "fr" ? "Sortie bloquée par sécurité." : "Output blocked for safety.", lang);
      const fresh = activeMode === "notebook" || isNotebookIntent(activePrompt) ? assignFreshNotebookIds(safe) : safe, prev = codeRef.current, merged = mergeBase(fresh);
      if (!activeTargetTool) preloadSavedCreationChunks(merged); codeRef.current = merged; setCode(merged); setStreaming(false); cbRef.current.onStatus?.("done");
      if (merged === prev && prev) { const ids = activeTargetTool ? [activeTargetTool] : openToolsInCode(fresh); for (const id of ids) redrawOutil(id); }
    };
    const fullPrompt = task.extraContext ? `${activePrompt}\n\nContexte extrait des fichiers:\n${task.extraContext}` : activePrompt; const systemAddendum = activeTargetTool ? buildToolStrictPrompt(activeTargetTool, lang) : notebookOnly ? STRICT_NOTEBOOK_ONLY : DESKTOP_RICH_ADDENDUM;
    void streamLiveOpenUi({
      prompt: fullPrompt,
      systemAddendum,
      signal: ac.signal,
      onChunk: (partial) => {
        if (ac.signal.aborted) return;
        if (notebookOnly ? !/\bNotebookBoard\s*\(/.test(partial) : !hasRenderableSurface(partial)) return;
        if (!received) { received = true; cbRef.current.onStatus?.("work"); }
        cbRef.current.onChunk?.();
        if (activeTargetTool) return;
        pendingCode = partial;
        if (!flushRaf) flushRaf = window.requestAnimationFrame(flushChunk);
      },
    }).then((res) => finishWith(res.code)).catch(() => finishWith(""));
    return () => { if (flushRaf) window.cancelAnimationFrame(flushRaf); ac.abort(); };
  }, [task, task?.savedCreation, activeRunId, activePrompt, activeLocalOnly, activeMode, activeTargetTool, lang, linked, applyProgram]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPick = (e: Event) => { const p = (e as CustomEvent<{ prompt?: string }>).detail?.prompt?.trim(); if (p && task) setReplay({ id: Date.now(), taskId: task.id, prompt: p, mode: "auto" }); };
    const onRetry = () => { if (!lastPromptRef.current || !task) return; const run = () => { codeRef.current = ""; setCode(""); setClosingStatus(false); setReplay({ id: Date.now(), taskId: task.id, prompt: lastPromptRef.current, mode: lastModeRef.current, targetToolId: lastTargetToolRef.current }); }; if (prefersReduced()) { run(); return; } setClosingStatus(true); if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current); closeTimerRef.current = window.setTimeout(() => { closeTimerRef.current = null; run(); }, 180); }; const onLocal = () => { if (lastPromptRef.current && task) setReplay({ id: Date.now(), taskId: task.id, prompt: lastPromptRef.current, localOnly: true, mode: lastModeRef.current, targetToolId: lastTargetToolRef.current }); };
    const onMonidStatus = (e: Event) => { const detail = (e as CustomEvent<{ configured?: boolean }>).detail; if (detail?.configured === true && codeRef.current.includes('OutilPluginPrompt("Monid"') && lastPromptRef.current && task) setReplay({ id: Date.now(), taskId: task.id, prompt: lastPromptRef.current, mode: lastModeRef.current, targetToolId: lastTargetToolRef.current }); };
    const onConnect = (e: Event) => {
      const detail = (e as CustomEvent<{ plugin?: string; apiKey?: string; useEnv?: string }>).detail; const raw = detail?.plugin ?? ""; const id = resolveConnectorId(raw);
      if (raw.toLowerCase().includes("monid")) {
        void handleMonidConnectEvent(detail ?? {}).then((ok) => { if (ok && lastPromptRef.current && task) setReplay({ id: Date.now(), taskId: task.id, prompt: lastPromptRef.current, mode: lastModeRef.current, targetToolId: lastTargetToolRef.current }); });
        return;
      }
      if (!id) return; link(id);
      const isWs = id === "gmail" || id === "drive" || id === "calendar";
      if (lastPromptRef.current && task) setReplay({ id: Date.now(), taskId: task.id, prompt: lastPromptRef.current, mode: isWs ? "auto" : "rich", targetToolId: lastTargetToolRef.current });
    };
    const onCloseOne = (e: Event) => {
      const detail = (e as CustomEvent<{ toolId?: string; title?: string }>).detail, compName = componentNameForToolId(detail?.toolId);
      if (!compName) return;
      e.preventDefault();
      if (!codeRef.current.includes(`${compName}(`)) return;
      const next = removeOutilFromCode(codeRef.current, compName, detail?.title);
      if (!next) { codeRef.current = ""; setCode(""); setState({}); cbRef.current.onClose(); return; }
      codeRef.current = next; setCode(next);
    };
    const onSave = (e: Event) => {
      const d = (e as CustomEvent<{ toolId?: string; title?: string; ink?: "amber" | "prussian" | "terra" | "forest" | "verm"; el?: HTMLElement | null }>).detail;
      if (!d?.toolId || !hasRenderableSurface(codeRef.current)) return;
      e.preventDefault();
      saveOverlayToolCreation({ toolId: d.toolId, title: d.title || d.toolId, ink: d.ink ?? "amber", el: d.el ?? null, code: codeRef.current, state: stateRef.current, savedIds: savedIdsRef.current });
    };
    window.addEventListener("forma:outil-pick", onPick); window.addEventListener("forma:outil-retry", onRetry); window.addEventListener("forma:outil-local", onLocal);
    window.addEventListener("forma:connect-plugin", onConnect); window.addEventListener("forma:monid-status-changed", onMonidStatus); window.addEventListener("forma:outil-close", onCloseOne); window.addEventListener(OUTIL_SAVE_EVENT, onSave);
    return () => {
      window.removeEventListener("forma:outil-pick", onPick); window.removeEventListener("forma:outil-retry", onRetry); window.removeEventListener("forma:outil-local", onLocal);
      window.removeEventListener("forma:connect-plugin", onConnect); window.removeEventListener("forma:monid-status-changed", onMonidStatus); window.removeEventListener("forma:outil-close", onCloseOne); window.removeEventListener(OUTIL_SAVE_EVENT, onSave);
    };
  }, [task]);

  const handleClose = useCallback(() => { codeRef.current = ""; setCode(""); setState({}); cbRef.current.onClose(); }, []);
  useEffect(() => { setClosingStatus(false); }, [task?.id, code]); useEffect(() => () => { if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current); }, []);
  const host = useMemo<FormaHost>(() => ({
    workspaceId: task?.savedCreation ? `creation-${task.savedCreation.id}` : task ? `desktop-${task.id}` : "desktop", lang, readOnly: false, run: null, progress: null, stop: handleClose, regenerate: () => { if (lastPromptRef.current && task) setReplay({ id: Date.now(), taskId: task.id, prompt: lastPromptRef.current, mode: lastModeRef.current, targetToolId: lastTargetToolRef.current }); } }), [task, lang, handleClose]);
  const visible = Boolean(task && hasRenderableSurface(code)); const isNotebook = visible && /\bNotebookBoard\s*\(/.test(code); const isMultiNotebook = isNotebook && (code.match(/\bNotebookBoard\s*\(/g)?.length ?? 0) > 1;
  const isOutil = visible && hasAnyOutil(code); const isStatusCard = visible && /\b(?:OutilClarify|OutilPluginPrompt|OutilFallback)\s*\(/.test(code);
  const isCanvas = isOutil || isMultiNotebook;
  const surfaceKind = isCanvas ? "outil" : isNotebook ? "notebook" : isStatusCard ? "status" : "rich";
  useDesktopCanvasLayout(cardRef, visible && surfaceKind === "outil", code);
  const rich = useRichScale(cardRef, visible && surfaceKind === "rich", lang === "fr");
  const dismissStatus = useCallback(() => {
    if (prefersReduced() || (!isStatusCard && surfaceKind !== "rich")) { handleClose(); return; }
    if (closeTimerRef.current === null) { setClosingStatus(true); closeTimerRef.current = window.setTimeout(() => { closeTimerRef.current = null; setClosingStatus(false); handleClose(); }, 200); }
  }, [handleClose, isStatusCard, surfaceKind]);

  useLayoutEffect(() => {
    if (!visible || surfaceKind === "notebook") { cbRef.current.onOverlayBounds?.(null); return; }
    const measure = () => {
      const hostEl = cardRef.current;
      if (!hostEl) return;
      if (surfaceKind !== "outil") {
        const r = hostEl.getBoundingClientRect();
        cbRef.current.onOverlayBounds?.(r.width > 10 ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null);
        return;
      }
      const frames = Array.from(hostEl.querySelectorAll<HTMLElement>(".outil-frame .obj, .nb-board-box")).map((e) => e.getBoundingClientRect()).filter((r) => r.width > 10);
      if (!frames.length) return;
      cbRef.current.onOverlayBounds?.({ left: Math.min(...frames.map((r) => r.left)), top: Math.min(...frames.map((r) => r.top)), right: Math.max(...frames.map((r) => r.right)), bottom: Math.max(...frames.map((r) => r.bottom)) });
    };
    measure();
    const raf = window.requestAnimationFrame(measure), t = window.setTimeout(measure, 360);
    const ro = typeof ResizeObserver !== "undefined" && cardRef.current ? new ResizeObserver(measure) : null;
    const mo = typeof MutationObserver !== "undefined" && cardRef.current ? new MutationObserver(measure) : null;
    if (cardRef.current) { ro?.observe(cardRef.current); mo?.observe(cardRef.current, { childList: true, subtree: true }); }
    window.addEventListener("resize", measure);
    return () => { window.cancelAnimationFrame(raf); window.clearTimeout(t); ro?.disconnect(); mo?.disconnect(); window.removeEventListener("resize", measure); cbRef.current.onOverlayBounds?.(null); };
  }, [visible, isOutil, surfaceKind, code]);

  if (!visible) return null; let offsetStyle: CSSProperties | undefined;
  if (surfaceKind === "notebook" && typeof window !== "undefined") {
    const orb = document.querySelector<HTMLElement>('[data-testid="desktop-companion-orb"] .trait-body')?.getBoundingClientRect();
    const vw = window.innerWidth, nbW = Math.min(430, Math.max(320, vw * 0.34));
    if (orb && vw >= nbW + 140) { const cx = orb.left + orb.width / 2, pad = Math.round(orb.width / 2 + 28); const targetLeft = cx + pad + nbW <= vw - 24 ? cx + pad : Math.max(24, cx - pad - nbW); offsetStyle = { transform: `translate3d(${Math.round(targetLeft + nbW / 2 - vw / 2)}px, 0, 0)` }; }
  }
  const wrapClass = surfaceKind === "notebook" ? "pointer-events-auto relative max-h-full max-w-full" : surfaceKind === "outil" ? "pointer-events-none fixed inset-0 overflow-visible"
    : isStatusCard ? "outil-status-wrap pointer-events-auto relative max-h-[84vh] max-w-[min(94vw,980px)] overflow-y-auto p-1" : "pointer-events-auto relative max-h-[calc(100vh-84px)] w-[min(86vw,840px)] overflow-y-auto rounded-[22px] border border-[var(--line-strong)] bg-[var(--bg-canvas)] p-5 pb-6 pr-12 sm:p-6 sm:pb-7 sm:pr-14 shadow-[var(--shadow-z3)]";

  return (
    <div data-testid="desktop-openui-overlay" data-surface-kind={surfaceKind} className="pointer-events-none fixed inset-0 z-[72] flex items-center justify-center p-4 pb-16">
      <FormaHostContext.Provider value={host}>{surfaceKind === "rich" ? (
        <RichSurfaceFrame drawKey={`${task?.id ?? 0}:${renderKey}`} restored={Boolean(task?.savedCreation)} streaming={streaming} className={wrapClass} cardRef={cardRef} closing={closingStatus} onClose={dismissStatus} closeLabel={lang === "fr" ? "Fermer" : "Close"} onContextMenu={(e) => {
          if (window.getSelection?.()?.toString().trim()) return;
          e.preventDefault(); e.stopPropagation(); setRichMenu({ open: true, x: e.clientX, y: e.clientY });
        }}>
          <Renderer key={renderKey} response={code} library={formaLibrary} isStreaming={streaming} initialState={initialStateRef.current} publishObservability={false} onAction={() => undefined} onStateUpdate={(next) => { stateRef.current = next; setState(next); }} />
        </RichSurfaceFrame>
      ) : (
        <div ref={cardRef} style={offsetStyle} className={wrapClass} data-closing={closingStatus ? "true" : undefined}>
          {!isNotebook && !isOutil && (<button type="button" onClick={isStatusCard ? dismissStatus : handleClose} aria-label={lang === "fr" ? "Fermer" : "Close"} className="forma-press forma-focus-glow absolute right-3.5 top-3.5 z-20 inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--line-strong)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)]"><X size={14} strokeWidth={2} aria-hidden="true" /></button>)}
          <Renderer key={renderKey} response={code} library={formaLibrary} isStreaming={streaming} initialState={initialStateRef.current} publishObservability={false} onAction={() => undefined} onStateUpdate={(next) => { stateRef.current = next; setState(next); }} />
        </div>
      )}</FormaHostContext.Provider>
      <OutilContextMenu open={richMenu.open} x={richMenu.x} y={richMenu.y} scale={rich.scale} hasSelection canPaste={false} label={lang === "fr" ? "Actions de la vue" : "View actions"} onGrow={rich.grow} onShrink={rich.shrink} onCopy={rich.copy}
        onSave={() => saveOverlayRichCreation({ title: task?.savedCreation?.title || lastPromptRef.current || "Création", el: cardRef.current, code: codeRef.current, state: stateRef.current, savedIds: savedIdsRef.current })}
        onCloseWidget={dismissStatus} onClose={() => setRichMenu((p) => ({ ...p, open: false }))} />
    </div>
  );
}
