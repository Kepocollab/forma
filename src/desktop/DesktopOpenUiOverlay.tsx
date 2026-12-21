import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { Renderer } from "@openuidev/react-lang";
import { X } from "lucide-react";
import { RichSurfaceFrame } from "./RichSurfaceFrame";
import { formaLibrary } from "@/openui/library";
import { isNotebookIntent } from "@/engine/notebookIntent";
import { buildLogProgram, readLogRequest } from "@/engine/logsIntent";
import { isGitHubOrGitTopic } from "@/engine/gitOutilsIntent";
import { preloadGitOutilChunks } from "@/openui/lazyGitOutils";
import { routeWorkspacePrompt } from "@/engine/workspaceIntent";
import { preloadWorkspaceChunks } from "@/openui/lazyWorkspaceOutils";
import { assignFreshNotebookIds, componentNameForToolId, isDeskWidgetProgram, mergeDesktopOutilPrograms, openToolsInCode, preloadSavedCreationChunks, prepareRestoredCreation, saveOverlayRichCreation } from "./creationsBridge";
import { redrawOutil } from "@/openui/components/outils/cadre/traitDrawEngine";
import { OutilContextMenu } from "@/openui/components/outils/cadre/OutilContextMenu";
import { detectCurrency, prefersReduced } from "@/openui/components/outils/cadre/outilKit";
import type { SavedCreation } from "@/storage/savedCreations";
import { buildFallbackProgram, buildPluginProgram } from "@/engine/outilsCatalog";
import { containsSecretLeak, sanitizeOpenUiLiterals } from "@/engine/openuiSanitize";
import { streamLiveOpenUi } from "@/engine/liveClient";
import type { LiveAttachmentPart, LiveErrorInfo } from "@/engine/types";
import { hasRenderableSurface } from "@/engine/transport";
import { useLinks, type ConnectorId } from "@/connectors/demo/links";
import { FormaHostContext, type FormaHost } from "@/openui/hostContext";
import { resolveSurfaceLang } from "@/openui/surfaceLang";
import { MAX_EXPANDED_OUTILS, saveLastToolState, setOutilBudgetLimit } from "@/openui/components/outils/cadre/outilBudgetStore";
import { usePanelPresence } from "@/components/studio/Popup";
import { applyStateOverridesToCode } from "@/hooks/sessionHelpers";
import { DesktopGenerationSkeleton } from "./DesktopGenerationSkeleton";
import type { DrawableToolId } from "@/engine/toolCatalog";
import { preloadToolChunk } from "@/openui/toolStrictPrompts";
import type { DesktopOpenUiMode } from "./companionAction";
import { buildMonidActivationProgram } from "@/engine/monidIntent";
import { resolveMonidTarget, runMonidOverlayTask } from "./monidOverlayRunner";
import { useDesktopCanvasLayout } from "./desktopCanvasLayout";
import { OPENUI_CODE_EVENT, OpenUiCodeSheet } from "./OpenUiCodeSheet";
import { buildOverlaySystemAddendum, isActiveOverlaySurface, snapshotActiveSurface, useDesktopOpenUiActions } from "./desktopOpenUiActions";
import { hasMixedRichSurface, reconcileToolFollowUpState, resolveLocalOverlayCode } from "@/engine/offlineFollowUpReconcile";
import { useReopenedCreationAutosave } from "./savedCreationSync";
import { buildLocalFallback, detectOutilLang, finalizeCandidate, formatLiveErrorFallback, hasTopLevelComponent, matchesTargetTool, notifyLiveError, reconcileFollowUpProgram, sanitizeAndRepair, unwrapContextBlocks, unwrapContextForLocal, useDesktopOverlayEvents, useRichScale, type OverlayReplayReq } from "./desktopOpenUiHelpers";
import { consumeOfflinePromptHint, extractSurfaceKind, hasFallbackCard, hasHigherPriorityEscapeTarget, hasProgramComponent, useCardPlacement, useOverlayBoundsReporter, type DesktopRect, type SurfaceKind } from "./desktopOverlayPlacement";

export type DesktopOverlayBounds = DesktopRect;
export interface DesktopOpenUiTask { id: number; prompt: string; extraContext?: string; mode?: DesktopOpenUiMode; targetToolId?: DrawableToolId; savedCreation?: SavedCreation; attachments?: readonly LiveAttachmentPart[]; liveError?: LiveErrorInfo; prebuiltCode?: string; }
export interface DesktopOpenUiOverlayProps { task: DesktopOpenUiTask | null; lang: "fr" | "en"; offline?: boolean; burning?: boolean; routingPrompt?: string | null; onCancelGeneration?: () => void; onClose: () => void; onStatus?: (phase: "think" | "work" | "done" | "error") => void; onChunk?: () => void; onOverlayBounds?: (bounds: DesktopOverlayBounds | null) => void; onActiveSurfaceChange?: (active: boolean) => void; activeSurfaceGetterRef?: MutableRefObject<(() => string) | null>; }

/** Renders live OpenUI surfaces (full formaLibrary visualizations, 36 Trait tools incl. Monid, Logs, and NotebookBoard) over Windows/Native Desktop Mode. */
export function DesktopOpenUiOverlay({ task, lang, offline = false, burning = false, routingPrompt = null, onCancelGeneration, onClose, onStatus, onChunk, onOverlayBounds, onActiveSurfaceChange, activeSurfaceGetterRef }: DesktopOpenUiOverlayProps) {
  const [code, setCode] = useState(""); const [streamCode, setStreamCode] = useState("");
  const [codeOpen, setCodeOpen] = useState(() => typeof document !== "undefined" && document.documentElement.dataset.openuiCode === "true");
  const codeOpenRef = useRef(codeOpen); codeOpenRef.current = codeOpen; const streamCodeRef = useRef("");
  const setStreamGated = useCallback((next: string) => { streamCodeRef.current = next; if (codeOpenRef.current) setStreamCode(next); }, []);
  const [state, setState] = useState<Record<string, unknown>>({});
  const [renderKey, setRenderKey] = useState(0); const [streaming, setStreaming] = useState(false); const [streamHasChunks, setStreamHasChunks] = useState(false);
  const [richMenu, setRichMenu] = useState({ open: false, x: 0, y: 0 }); const [closingStatus, setClosingStatus] = useState(false);
  const [replay, setReplay] = useState<OverlayReplayReq | null>(null);
  const linked = useLinks(); const linkedRef = useRef(linked); linkedRef.current = linked;
  const pendingLinksRef = useRef<Set<ConnectorId>>(new Set());
  for (const id of Array.from(pendingLinksRef.current)) if (linked.has(id)) pendingLinksRef.current.delete(id);
  const cardRef = useRef<HTMLDivElement | null>(null); const codeRef = useRef(""); codeRef.current = code;
  const preserveBaseRef = useRef(""); const offlineTaskRef = useRef<number | null>(null); const closeTimerRef = useRef<number | null>(null); const activeTaskIdRef = useRef<number | null>(null); activeTaskIdRef.current = task?.id ?? null;
  const stateRef = useRef<Record<string, unknown>>({}); stateRef.current = state; const savedIdsRef = useRef<Map<string, string>>(new Map());
  const appliedSavedIdRef = useRef<number | null>(null); const initialStateRef = useRef<Record<string, unknown>>({});
  const lastPromptRef = useRef(""); const lastModeRef = useRef<DesktopOpenUiMode>("auto"); const lastTargetToolRef = useRef<DrawableToolId | undefined>(undefined);
  const cbRef = useRef({ onStatus, onChunk, onClose, onOverlayBounds, onActiveSurfaceChange }); cbRef.current = { onStatus, onChunk, onClose, onOverlayBounds, onActiveSurfaceChange };
  const activeReplay = task && replay?.taskId === task.id ? replay : null;
  const activePrompt = activeReplay?.prompt ?? task?.prompt ?? ""; const activeRunId = activeReplay?.id ?? task?.id ?? 0;
  const activeLocalOnly = activeReplay?.localOnly ?? false; const activeMode: DesktopOpenUiMode = activeReplay?.mode ?? task?.mode ?? "auto";
  const activeTargetTool: DrawableToolId | undefined = activeReplay ? activeReplay.targetToolId : task?.targetToolId;
  const surfaceLang = useMemo(() => resolveSurfaceLang(activePrompt || routingPrompt || "", code, lang), [activePrompt, routingPrompt, code, lang]);
  const visible = Boolean(task && hasRenderableSurface(code)), overlayOpen = visible && !burning, overlayPresent = usePanelPresence(overlayOpen, 200);
  const rawKind = visible ? (hasMixedRichSurface(code) ? "rich" : extractSurfaceKind(code)) : "rich";
  const showSkeleton = !burning && (Boolean(routingPrompt) || Boolean(task && streaming && (!visible || (!streamHasChunks && Boolean(preserveBaseRef.current)))));
  const skeletonPresent = usePanelPresence(showSkeleton, 220);
  const heldRef = useRef<{ code: string; kind: SurfaceKind; taskId: number }>({ code: "", kind: "rich", taskId: 0 }), exitedViaTimerRef = useRef(false);
  if (overlayOpen) { heldRef.current = { code, kind: rawKind, taskId: task?.id ?? 0 }; exitedViaTimerRef.current = false; }
  const present = overlayOpen || (overlayPresent && !exitedViaTimerRef.current && !showSkeleton && hasRenderableSurface(heldRef.current.code));
  const closing = closingStatus || (!overlayOpen && present), hasActiveSurface = Boolean(task && isActiveOverlaySurface(code));
  const surfaceKind = overlayOpen ? rawKind : heldRef.current.kind, surfaceKindRef = useRef(surfaceKind); surfaceKindRef.current = surfaceKind;
  const isNotebook = surfaceKind === "notebook", isOutil = surfaceKind === "outil", isStatusCard = surfaceKind === "status";
  useLayoutEffect(() => { cbRef.current.onActiveSurfaceChange?.(hasActiveSurface); }, [hasActiveSurface]);
  useLayoutEffect(() => { if (!activeSurfaceGetterRef) return; activeSurfaceGetterRef.current = () => snapshotActiveSurface(codeRef.current, stateRef.current); return () => { activeSurfaceGetterRef.current = null; }; }, [activeSurfaceGetterRef]);
  useEffect(() => () => { cbRef.current.onActiveSurfaceChange?.(false); }, []);
  useEffect(() => { setOutilBudgetLimit(Number.POSITIVE_INFINITY); return () => setOutilBudgetLimit(MAX_EXPANDED_OUTILS); }, []);
  useEffect(() => { if (typeof document !== "undefined") { if (codeOpen) document.documentElement.dataset.openuiCode = "true"; else delete document.documentElement.dataset.openuiCode; } if (codeOpen) setStreamCode(streamCodeRef.current || codeRef.current); }, [codeOpen]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onCodeEvent = (e: Event) => { const d = (e as CustomEvent<{ open?: boolean; toggle?: boolean } | undefined>).detail; if (d?.toggle) setCodeOpen((v) => !v); else if (typeof d?.open === "boolean") setCodeOpen(d.open); };
    const onShortcut = (e: KeyboardEvent) => { if (e.altKey && !e.ctrlKey && !e.metaKey && e.key === "/") { e.preventDefault(); setCodeOpen((v) => !v); } };
    window.addEventListener(OPENUI_CODE_EVENT, onCodeEvent); window.addEventListener("keydown", onShortcut);
    return () => { window.removeEventListener(OPENUI_CODE_EVENT, onCodeEvent); window.removeEventListener("keydown", onShortcut); };
  }, []);
  const applyProgram = useCallback((nextCode: string, preserveState: boolean, nextState?: Record<string, unknown>) => {
    const safe = sanitizeAndRepair(nextCode, resolveSurfaceLang(lastPromptRef.current, nextCode, lang));
    codeRef.current = safe;
    if (!preserveState || nextState) {
      const target = preserveState && nextState ? nextState : {};
      setState(target); stateRef.current = target; initialStateRef.current = target; setRenderKey((k) => k + 1);
    }
    setCode(safe); setStreamGated(safe); setStreaming(false); setStreamHasChunks(false);
    cbRef.current.onStatus?.(hasFallbackCard(safe) ? "error" : "done");
  }, [lang, setStreamGated]);
  const { handleAction, cancelPatch } = useDesktopOpenUiActions({ taskId: task?.id ?? null, lang: surfaceLang, offline, codeRef, stateRef, applyProgram, setReplay, onStatus: (phase) => cbRef.current.onStatus?.(phase) });
  useEffect(() => {
    if (!task) {
      cancelPatch(); appliedSavedIdRef.current = null; offlineTaskRef.current = null; preserveBaseRef.current = ""; pendingLinksRef.current.clear();
      setReplay(null); codeRef.current = ""; setCode(""); streamCodeRef.current = ""; setStreamCode(""); setState({}); initialStateRef.current = {};
      setStreaming(false); setStreamHasChunks(false); savedIdsRef.current.clear(); setRichMenu((p) => (p.open ? { ...p, open: false } : p));
    }
  }, [task, cancelPatch]);

  useEffect(() => {
    if (task?.savedCreation && !activeReplay) {
      const c = task.savedCreation; if (appliedSavedIdRef.current === task.id) return;
      cancelPatch(); appliedSavedIdRef.current = task.id; preloadSavedCreationChunks(c.code); lastPromptRef.current = c.title;
      if (c.toolId && c.toolStateSnapshot !== undefined) saveLastToolState(c.toolId, c.toolStateSnapshot);
      savedIdsRef.current.set(c.toolId ? `tool:${c.toolId}` : `rich:${c.title.slice(0, 32)}`, c.id);
      const restored = prepareRestoredCreation({ ...c, code: sanitizeOpenUiLiterals(c.code).code });
      const canMerge = hasRenderableSurface(codeRef.current) && isDeskWidgetProgram(codeRef.current) && isDeskWidgetProgram(restored.code);
      const nextCode = canMerge ? mergeDesktopOutilPrograms(codeRef.current, restored.code) : restored.code;
      const nextState = canMerge ? { ...stateRef.current, ...restored.state } : restored.state;
      initialStateRef.current = nextState; codeRef.current = nextCode; stateRef.current = nextState;
      setState(nextState); if (!canMerge) setRenderKey((k) => k + 1);
      setCode(nextCode); setStreamGated(nextCode); setStreaming(false); cbRef.current.onStatus?.("done"); return;
    }
    if (task?.prebuiltCode && !activeReplay) { cancelPatch(); lastPromptRef.current = task.prompt; lastModeRef.current = activeMode; lastTargetToolRef.current = activeTargetTool; preloadSavedCreationChunks(task.prebuiltCode); applyProgram(task.prebuiltCode, false); return; }
    if (!task || !activePrompt.trim()) return;
    const effLang = detectOutilLang(activePrompt, lang);
    cancelPatch(); lastPromptRef.current = activePrompt; lastModeRef.current = activeMode; lastTargetToolRef.current = activeTargetTool;
    if (task.liveError && !activeReplay) {
      if (preserveBaseRef.current || isActiveOverlaySurface(codeRef.current)) { notifyLiveError(task.liveError, effLang, false); cbRef.current.onStatus?.("error"); return; }
      const fb = formatLiveErrorFallback(task.liveError, effLang); if (fb) { preserveBaseRef.current = ""; applyProgram(fb, false); return; }
    }
    const activeSurfaceCode = activeReplay?.baseCode ?? snapshotActiveSurface(codeRef.current, stateRef.current);
    const framedCtx = unwrapContextBlocks(task.extraContext), localCtx = unwrapContextForLocal(task.extraContext);
    const logs = readLogRequest(activePrompt);
    if (logs) { cbRef.current.onStatus?.("work"); applyProgram(buildLogProgram(logs, effLang), false); return; }
    const connectedPlugins = Array.from(new Set([...linkedRef.current, ...pendingLinksRef.current]));
    const isWsTarget = activeTargetTool === "gmail" || activeTargetTool === "drive" || activeTargetTool === "calendar";
    if (activeTargetTool && isWsTarget && !connectedPlugins.includes(activeTargetTool)) {
      const label = activeTargetTool === "gmail" ? "Gmail" : activeTargetTool === "drive" ? "Google Drive" : "Google Calendar";
      cbRef.current.onStatus?.("work"); applyProgram(buildPluginProgram(label, effLang === "fr" ? `Connecte ${label} pour utiliser ces données ici.` : `Connect ${label} to use that data here.`, effLang), false); return;
    }
    const useLocal = Boolean(offline) || activeLocalOnly || (!activeReplay && (offlineTaskRef.current === task.id || consumeOfflinePromptHint(activePrompt)));
    if (useLocal && !activeReplay) offlineTaskRef.current = task.id;
    const monidTarget = resolveMonidTarget(activeTargetTool, activePrompt, activeMode, activeSurfaceCode);
    if (monidTarget) {
      if (useLocal) { applyProgram(buildMonidActivationProgram(effLang, monidTarget, activePrompt), false); return; }
      const ac = new AbortController(); cbRef.current.onStatus?.("think");
      void runMonidOverlayTask({ toolId: monidTarget, prompt: activePrompt, extraContext: framedCtx, lang: effLang, signal: ac.signal, onStatus: (phase) => cbRef.current.onStatus?.(phase),
        onProgram: (nextCode, allowMerge) => {
          const prev = codeRef.current, comp = componentNameForToolId(monidTarget), mergeable = allowMerge && hasRenderableSurface(prev) && isDeskWidgetProgram(prev);
          applyProgram(mergeable ? mergeDesktopOutilPrograms(prev, nextCode) : nextCode, mergeable);
          if (mergeable && comp && hasProgramComponent(prev, comp)) redrawOutil(monidTarget);
        } });
      return () => ac.abort();
    }
    const ws = routeWorkspacePrompt(activePrompt, { lang: effLang, connectedPlugins });
    if (!activeSurfaceCode && !activeTargetTool && activeMode !== "rich" && ws.kind === "plugin") { cbRef.current.onStatus?.("work"); applyProgram(ws.code, false); return; }
    if (activeTargetTool) preloadToolChunk(activeTargetTool);
    const baseHasNb = Boolean(activeSurfaceCode && hasProgramComponent(activeSurfaceCode, "NotebookBoard"));
    if (useLocal) {
      const rawLocal = resolveLocalOverlayCode({ prompt: activePrompt, targetToolId: activeTargetTool, mode: activeMode, lang: effLang, activeSurfaceCode, fallback: () => buildLocalFallback(activePrompt, activeTargetTool, activeMode, effLang, connectedPlugins, activeSurfaceCode || codeRef.current, localCtx) });
      const localCode = (activeMode === "notebook" || isNotebookIntent(activePrompt)) && !baseHasNb ? assignFreshNotebookIds(rawLocal) : rawLocal;
      const mergedLocal = activeSurfaceCode ? reconcileFollowUpProgram(activeSurfaceCode, localCode) : localCode;
      const keep = Boolean(activeSurfaceCode) && isDeskWidgetProgram(mergedLocal) === isDeskWidgetProgram(activeSurfaceCode);
      const rec = keep ? reconcileToolFollowUpState(activeSurfaceCode, mergedLocal, stateRef.current) : null;
      const finalLocal = rec ? rec.code : mergedLocal; preloadSavedCreationChunks(finalLocal);
      cbRef.current.onStatus?.("work"); applyProgram(finalLocal, keep, rec?.rehydrate ? rec.state : undefined); return;
    }
    const clarifyOnly = !activeTargetTool && activeMode === "clarify";
    const notebookOnly = !activeTargetTool && activeMode === "notebook", sendCurrentCode = Boolean(activeSurfaceCode && !clarifyOnly && (!notebookOnly || baseHasNb));
    if (!activeTargetTool && ws.kind === "workspace") preloadWorkspaceChunks();
    if (isGitHubOrGitTopic(activePrompt)) preloadGitOutilChunks();
    preserveBaseRef.current = clarifyOnly ? "" : activeSurfaceCode;
    setStreamGated(""); setStreaming(true); setStreamHasChunks(false); cbRef.current.onStatus?.("think");
    if (!activeSurfaceCode || clarifyOnly) { codeRef.current = ""; setCode(""); setState({}); stateRef.current = {}; initialStateRef.current = {}; setRenderKey((k) => k + 1); }
    const ac = new AbortController(); let received = false; let pendingCode: string | null = null; let pendingStream: string | null = null; let flushRaf = 0; let streamRaf = 0;
    const preRunCode = codeRef.current;
    const flushStream = () => { streamRaf = 0; if (!ac.signal.aborted && pendingStream !== null) { setStreamGated(pendingStream); pendingStream = null; } };
    const flushChunk = () => {
      flushRaf = 0; if (ac.signal.aborted || pendingCode === null) return;
      const sanitized = sanitizeOpenUiLiterals(pendingCode).code; pendingCode = null;
      if (!activeTargetTool) preloadSavedCreationChunks(sanitized);
      if (preserveBaseRef.current && !hasTopLevelComponent(sanitized)) return;
      const next = preserveBaseRef.current ? reconcileFollowUpProgram(preserveBaseRef.current, sanitized) : sanitized;
      codeRef.current = next; setCode(next);
    };
    const finishWith = (candidate: string, error?: unknown) => {
      if (flushRaf) { window.cancelAnimationFrame(flushRaf); flushRaf = 0; }
      if (streamRaf) { window.cancelAnimationFrame(streamRaf); streamRaf = 0; }
      if (ac.signal.aborted) return;
      const statusFallback = error ? formatLiveErrorFallback(error, effLang) : null;
      if (statusFallback) {
        notifyLiveError(error, effLang, false);
        if (preserveBaseRef.current) {
          const kept = preserveBaseRef.current; preserveBaseRef.current = "";
          codeRef.current = kept; setCode(kept); setStreamGated(kept); setStreaming(false); setStreamHasChunks(false);
          cbRef.current.onStatus?.("error"); return;
        }
        applyProgram(statusFallback, false); return;
      }
      const baseSnap = preserveBaseRef.current, reconciled = candidate.trim() && baseSnap ? reconcileFollowUpProgram(baseSnap, candidate) : candidate;
      const usable = clarifyOnly ? hasProgramComponent(reconciled, "OutilClarify") && hasRenderableSurface(reconciled)
        : notebookOnly ? hasProgramComponent(reconciled, "NotebookBoard") && hasRenderableSurface(reconciled)
          : hasRenderableSurface(reconciled) && matchesTargetTool(reconciled, activeTargetTool);
      let safe = finalizeCandidate(reconciled, usable, effLang);
      if (!safe) { const fb = resolveLocalOverlayCode({ prompt: activePrompt, targetToolId: activeTargetTool, mode: activeMode, lang: effLang, activeSurfaceCode: baseSnap, fallback: () => buildLocalFallback(activePrompt, activeTargetTool, activeMode, effLang, connectedPlugins, baseSnap || preRunCode, localCtx) }); safe = baseSnap ? reconcileFollowUpProgram(baseSnap, fb) : fb; }
      if (containsSecretLeak(safe)) safe = buildFallbackProgram(effLang === "fr" ? "Contenu filtré" : "Content filtered", effLang === "fr" ? "Sortie bloquée par sécurité." : "Output blocked for safety.", effLang);
      let fresh = (activeMode === "notebook" || isNotebookIntent(activePrompt)) && !(baseSnap && hasProgramComponent(baseSnap, "NotebookBoard")) ? assignFreshNotebookIds(safe) : safe;
      const prev = codeRef.current, switchedSurface = Boolean(prev) && isDeskWidgetProgram(prev) !== isDeskWidgetProgram(fresh);
      if (!activeTargetTool) preloadSavedCreationChunks(fresh);
      if (switchedSurface) { setState({}); stateRef.current = {}; initialStateRef.current = {}; setRenderKey((k) => k + 1); }
      else if (baseSnap) {
        const rs = reconcileToolFollowUpState(baseSnap, fresh, stateRef.current); fresh = rs.code;
        if (rs.rehydrate) { stateRef.current = rs.state; initialStateRef.current = rs.state; setState(rs.state); setRenderKey((k) => k + 1); }
      }
      preserveBaseRef.current = ""; codeRef.current = fresh; setCode(fresh); setStreamGated(fresh); setStreaming(false); setStreamHasChunks(false);
      cbRef.current.onStatus?.(hasFallbackCard(fresh) ? "error" : "done");
      if (fresh === preRunCode && preRunCode) { const ids = activeTargetTool ? [activeTargetTool] : openToolsInCode(fresh); for (const id of ids) redrawOutil(id); }
    };
    const fullPrompt = task.extraContext ? `${activePrompt}\n\n${effLang === "fr" ? "Contexte extrait des fichiers:" : "Extracted file context:"}\n${task.extraContext}` : activePrompt;
    const systemAddendum = buildOverlaySystemAddendum(activeTargetTool, activeMode, sendCurrentCode, effLang, Boolean(activeReplay?.fromClarify));
    void streamLiveOpenUi({
      prompt: fullPrompt, currentCode: sendCurrentCode ? activeSurfaceCode : undefined, attachments: task.attachments, systemAddendum, signal: ac.signal,
      onChunk: (partial) => {
        if (ac.signal.aborted) return;
        if (partial.trim()) { pendingStream = partial; if (!streamRaf) streamRaf = window.requestAnimationFrame(flushStream); }
        const hasComp = hasTopLevelComponent(partial) || /^\s*root\s*=\s*Surface\s*\(\s*\[\s*[A-Z][A-Za-z0-9_]*\s*\(/m.test(partial);
        const ready = notebookOnly ? (hasProgramComponent(partial, "NotebookBoard") && hasRenderableSurface(partial)) : (hasComp && (hasRenderableSurface(partial) || Boolean(activeSurfaceCode)));
        if (!ready) return;
        if (!received) { received = true; setStreamHasChunks(true); cbRef.current.onStatus?.("work"); }
        cbRef.current.onChunk?.();
        pendingCode = partial; if (!flushRaf) flushRaf = window.requestAnimationFrame(flushChunk);
      },
    }).then((res) => finishWith(res.code)).catch((err: unknown) => finishWith("", err));
    return () => { if (flushRaf) window.cancelAnimationFrame(flushRaf); if (streamRaf) window.cancelAnimationFrame(streamRaf); ac.abort(); };
  }, [task, activeReplay, activeRunId, activePrompt, activeLocalOnly, activeMode, activeTargetTool, lang, offline, applyProgram, cancelPatch, setStreamGated]);

  const handleClose = useCallback(() => { if (closeTimerRef.current !== null) { window.clearTimeout(closeTimerRef.current); closeTimerRef.current = null; } setClosingStatus(false); cancelPatch(); preserveBaseRef.current = ""; codeRef.current = ""; setCode(""); streamCodeRef.current = ""; setStreamCode(""); setState({}); setStreamHasChunks(false); cbRef.current.onClose(); }, [cancelPatch]);
  useDesktopOverlayEvents({ taskId: task?.id ?? null, taskPrompt: task?.prompt ?? "", lang: surfaceLang, codeRef, preserveBaseRef, stateRef, initialStateRef, savedIdsRef, pendingLinksRef, lastPromptRef, lastModeRef, lastTargetToolRef, surfaceKindRef, closeTimerRef, setReplay, setCode, setStreamCode: setStreamGated, setState, setRenderKey, setClosingStatus, onClose: handleClose });
  useEffect(() => { if (closeTimerRef.current !== null) { window.clearTimeout(closeTimerRef.current); closeTimerRef.current = null; } setClosingStatus(false); }, [task?.id]); useEffect(() => { if (closeTimerRef.current === null) setClosingStatus(false); }, [code]); useEffect(() => () => { if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current); }, []);
  const currency = useMemo(() => detectCurrency(activePrompt, surfaceLang), [activePrompt, surfaceLang]);
  const host = useMemo<FormaHost>(() => ({ workspaceId: task?.savedCreation ? `creation-${task.savedCreation.id}` : task ? `desktop-${task.id}` : "desktop", lang: surfaceLang, currency, prompt: activePrompt, readOnly: false, run: null, progress: null, stop: handleClose, regenerate: () => { if (lastPromptRef.current && task) setReplay({ id: Date.now(), taskId: task.id, prompt: lastPromptRef.current, mode: lastModeRef.current, targetToolId: lastTargetToolRef.current }); } }), [task, surfaceLang, currency, activePrompt, handleClose]);
  const reportBounds = useCallback((bounds: DesktopRect | null) => cbRef.current.onOverlayBounds?.(bounds), []);
  useDesktopCanvasLayout(cardRef, overlayOpen && surfaceKind === "outil", code);
  const rich = useRichScale(cardRef, overlayOpen && surfaceKind === "rich", surfaceLang === "fr");
  const offsetStyle = useCardPlacement(cardRef, overlayOpen, surfaceKind, code, codeOpen);
  useOverlayBoundsReporter(cardRef, overlayOpen, surfaceKind, code, reportBounds, typeof offsetStyle?.transform === "string" ? offsetStyle.transform : "");

  const dismissWith = useCallback((after?: () => void) => {
    if (prefersReduced() || !overlayOpen || (!isStatusCard && surfaceKind !== "rich")) { exitedViaTimerRef.current = true; handleClose(); after?.(); return; }
    if (closeTimerRef.current !== null) return;
    if (after) cancelPatch();
    const closingId = task?.id ?? null; setClosingStatus(true);
    closeTimerRef.current = window.setTimeout(() => { if (activeTaskIdRef.current !== closingId) return; closeTimerRef.current = null; exitedViaTimerRef.current = true; setClosingStatus(false); handleClose(); after?.(); }, 200);
  }, [overlayOpen, isStatusCard, surfaceKind, task?.id, cancelPatch, handleClose]);
  const dismissStatus = useCallback(() => dismissWith(), [dismissWith]);
  const handleCancel = useCallback(() => dismissWith(onCancelGeneration), [dismissWith, onCancelGeneration]);
  const handleStateUpdate = useCallback((next: Record<string, unknown>) => { stateRef.current = next; setState(next); }, []);
  const renderCode = overlayOpen ? code : heldRef.current.code;
  const rendererNode = useMemo(() => <Renderer key={renderKey} response={renderCode} library={formaLibrary} isStreaming={streaming} initialState={initialStateRef.current} publishObservability={false} onAction={handleAction} onStateUpdate={handleStateUpdate} />, [renderKey, renderCode, streaming, handleAction, handleStateUpdate]);
  const saveRich = useCallback(() => { saveOverlayRichCreation({ title: task?.savedCreation?.title || lastPromptRef.current || (surfaceLang === "fr" ? "Création" : "Creation"), el: cardRef.current, code: codeRef.current, state: stateRef.current, savedIds: savedIdsRef.current }); }, [task, surfaceLang]);
  useEffect(() => {
    if (!overlayOpen || isOutil || richMenu.open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.key !== "Escape" || hasHigherPriorityEscapeTarget(isNotebook)) return;
      e.preventDefault(); e.stopPropagation();
      if (isNotebook) { const btn = cardRef.current?.querySelector<HTMLButtonElement>(".notebook-close-btn"); if (btn) btn.click(); else handleClose(); return; }
      dismissStatus();
    };
    window.addEventListener("keydown", onKey, true); return () => window.removeEventListener("keydown", onKey, true);
  }, [overlayOpen, isOutil, isNotebook, richMenu.open, dismissStatus, handleClose]);

  useReopenedCreationAutosave({ creation: activeReplay ? undefined : task?.savedCreation, code, state, streaming, codeRef, stateRef });
  const activeCodeText = streaming && streamCode.trim() ? streamCode : code;
  const inspectedCode = useMemo(() => (streaming ? activeCodeText : applyStateOverridesToCode(activeCodeText, state)), [streaming, activeCodeText, state]);
  const skeletonPhase = routingPrompt ? "routing" : streamHasChunks ? "wiring" : "designing", skeletonPrompt = routingPrompt || activePrompt;
  const showSheetOnly = !burning && !visible && codeOpen && Boolean(task && (streaming || streamCode.trim() || streamCodeRef.current.trim()));
  if (!present && !showSheetOnly && !skeletonPresent) return null;
  const wrapClass = isNotebook ? "pointer-events-auto relative max-h-full max-w-full" : isOutil ? "pointer-events-none fixed inset-0 overflow-visible"
    : isStatusCard ? "outil-status-wrap pointer-events-auto relative max-h-[calc(100dvh-152px)] sm:max-h-[84vh] max-w-[min(94vw,980px)] overflow-y-auto px-8 pt-8 pb-12 sm:px-10 sm:pt-10 sm:pb-14"
    : "pointer-events-auto relative max-h-[calc(100dvh-164px)] sm:max-h-[calc(100dvh-132px)] w-[min(92vw,880px)] overflow-y-auto overscroll-contain rounded-[22px] border border-[var(--line-strong)] bg-[var(--bg-canvas)] p-4 pb-5 pt-12 sm:p-4 sm:pb-4 sm:pt-10 shadow-[var(--shadow-z3)]";
  const closeBtn = isStatusCard ? <button type="button" onClick={dismissStatus} aria-label={surfaceLang === "fr" ? "Fermer" : "Close"} className="forma-close-x forma-press forma-focus-glow absolute right-3 top-3 z-20 inline-flex h-11 w-11 sm:h-8 sm:w-8 items-center justify-center rounded-full border border-[color:var(--line-strong)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)]"><X size={14} strokeWidth={2} aria-hidden="true" /></button> : null;
  const drawTaskId = overlayOpen ? (task?.id ?? 0) : heldRef.current.taskId;
  return (
    <div data-testid="desktop-openui-overlay" data-surface-kind={surfaceKind} className="pointer-events-none fixed inset-0 z-[72] flex items-center justify-center p-3 pb-[136px] max-sm:items-start max-sm:pt-4 sm:p-4 sm:pb-16">
      {present ? (<FormaHostContext.Provider value={host}>{surfaceKind === "rich" ? (
        <div style={offsetStyle} className="pointer-events-none" inert={closing}><RichSurfaceFrame drawKey={`${drawTaskId}:${renderKey}`} restored={Boolean((task?.savedCreation || task?.prebuiltCode) && !activeReplay)} streaming={streaming} className={wrapClass} cardRef={cardRef} closing={closing} lang={surfaceLang} onSave={saveRich} expanded={rich.expanded} onToggleExpand={rich.toggleExpand} onClose={dismissStatus} closeLabel={surfaceLang === "fr" ? "Fermer" : "Close"} onContextMenu={(e) => { if (window.getSelection?.()?.toString().trim()) return; e.preventDefault(); e.stopPropagation(); setRichMenu({ open: true, x: e.clientX, y: e.clientY }); }}>{rendererNode}</RichSurfaceFrame></div>
      ) : (
        <div style={isOutil ? undefined : offsetStyle} className={isOutil ? "contents" : "pointer-events-none"} inert={closing}><div ref={cardRef} className={wrapClass} data-closing={closing ? "true" : undefined}><div className={isStatusCard ? "relative inline-block max-w-full overflow-visible" : "contents"}>{closeBtn}{rendererNode}</div></div></div>
      )}</FormaHostContext.Provider>) : null}
      {skeletonPresent && <div className="pointer-events-none fixed inset-0 z-[74] flex items-center justify-center p-4 pb-16"><DesktopGenerationSkeleton active={showSkeleton} phase={skeletonPhase} prompt={skeletonPrompt} lang={surfaceLang} onCancel={handleCancel} onBounds={!present ? reportBounds : undefined} /></div>}
      <OutilContextMenu open={richMenu.open} x={richMenu.x} y={richMenu.y} scale={rich.scale} lang={surfaceLang} hasSelection canPaste={false} label={surfaceLang === "fr" ? "Actions de la vue" : "View actions"} onGrow={rich.grow} onShrink={rich.shrink} onCopy={rich.copy}
        onInspectCode={() => setCodeOpen((v) => !v)} onSave={saveRich} onCloseWidget={dismissStatus} onClose={() => setRichMenu((p) => ({ ...p, open: false }))} />
      <OpenUiCodeSheet open={codeOpen} code={inspectedCode} streaming={streaming} state={state} lang={surfaceLang} onClose={() => setCodeOpen(false)} />
    </div>
  );
}
