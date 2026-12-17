import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type JSX } from "react";
import { Renderer } from "@openuidev/react-lang";
import { formaLibrary } from "@/openui/library";
import { FormaHostContext, type FormaHost } from "@/openui/hostContext";
import { buildNotebookProgram, isNotebookIntent } from "@/engine/notebookIntent";
import {
  OUTIL_META, buildMultiOutilProgram, buildOutilProgram,
  repairOrFallbackOpenUi, routeOutilPrompt, type OutilId, type OutilRouteResult,
} from "@/engine/outilsIntent";
import { buildFallbackProgram, extractOutilArgs } from "@/engine/outilsCatalog";
import {
  containsExfiltrationAttempt, containsSecretLeak, createBurstGuard,
  isSafeSandboxPath, sanitizeOpenUiLiterals,
} from "@/engine/openuiSanitize";
import { hasRenderableSurface } from "@/engine/transport";
import { MAX_GUARD_FILE_BYTES, inspectAndExtractFile, type FileGuardResult } from "@/context/sources/fileGuard";
import { link, unlink, useLinks } from "@/connectors/demo/links";
import { clearAllSavedToolStates, MAX_EXPANDED_OUTILS, resetOutilBudgetForTests, setOutilBudgetLimit } from "@/openui/components/outils/cadre/outilBudgetStore";
import { redrawOutil, setDrawScenario, type DrawScenario } from "@/openui/components/outils/cadre/traitDrawEngine";
import { removeOutilFromCode, resetOutilDragPositions } from "@/openui/components/outils/cadre/useOutilDrag";
import {
  CONNECTOR_IDS, OutilsShowcaseBar, RAW_SYS_PATH_RE, SIMULATED_ERROR_COPY,
  mapFileError, openToolsIn, readQaInitParams, resolveConnector, singleLine, stripExternalTag,
  type QaSimulatedError,
} from "./OutilsShowcaseBar";
import "@/styles/outils.css";
import "@/styles/affect.css";

export interface FormaQaApi {
  submitPrompt: (prompt: string) => OutilRouteResult | null;
  readonly lastRoute: OutilRouteResult | null;
  readonly lastFileResult: FileGuardResult | null;
  readonly replyLine: string;
  readonly closedTools: readonly OutilId[];
  readonly connectedPlugins: readonly string[];
  simulateError: (kind: QaSimulatedError) => void;
  reset: () => void;
}
declare global { interface Window { __FORMA_QA__?: FormaQaApi; } }

export function OutilsShowcaseStage(): JSX.Element {
  const init = useMemo(() => {
    const params = readQaInitParams();
    setDrawScenario(params.scenario);
    return params;
  }, []);
  const linkedSet = useLinks();
  const connectedPlugins = useMemo(() => Array.from(linkedSet), [linkedSet]);
  const [theme, setTheme] = useState<"light" | "dark">(init.theme);
  const [scenario, setScenario] = useState<DrawScenario>(init.scenario);
  const [prompt, setPrompt] = useState("");
  const [code, setCode] = useState(() => (init.initialTools.length === 1 ? buildOutilProgram(init.initialTools[0]!, init.lang) : init.initialTools.length > 1 ? buildMultiOutilProgram(init.initialTools, init.lang, undefined, init.gallery ? 20 : 5) : ""));
  const [state, setState] = useState<Record<string, unknown>>({});
  const [renderKey, setRenderKey] = useState(1);
  const [replyLine, setReplyLine] = useState(() => init.initialTools.length ? `${init.initialTools.map((id) => OUTIL_META[id].titleFr).join(" · ")} prêt.` : "Prêt sur ton bureau.");
  const [closedTools, setClosedTools] = useState<readonly OutilId[]>([]);
  const [attachedFile, setAttachedFile] = useState<{ name: string; context?: string; fileError?: "empty" | "too_large" | "corrupted" | "unreadable" } | null>(null);

  const codeRef = useRef(code); codeRef.current = code;
  const replyRef = useRef(replyLine); replyRef.current = replyLine;
  const closedRef = useRef(closedTools); closedRef.current = closedTools;
  const closedProgramsRef = useRef<Partial<Record<OutilId, string>>>({});
  const pluginsRef = useRef(connectedPlugins); pluginsRef.current = connectedPlugins;
  const fileRef = useRef(attachedFile); fileRef.current = attachedFile;
  const lastRouteRef = useRef<OutilRouteResult | null>(null);
  const lastFileRef = useRef<FileGuardResult | null>(null);
  const lastPromptRef = useRef("");
  const burstGuardRef = useRef(createBurstGuard(50));

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);
  useEffect(() => { setDrawScenario(scenario); }, [scenario]);
  useEffect(() => {
    if (!init.gallery) return;
    setOutilBudgetLimit(Number.POSITIVE_INFINITY);
    return () => setOutilBudgetLimit(MAX_EXPANDED_OUTILS);
  }, [init.gallery]);
  useEffect(() => {
    void Promise.all([
      import("@/openui/components/outils/temps"),
      import("@/openui/components/outils/argent"),
      import("@/openui/components/outils/maison"),
      import("@/openui/components/outils/vivant"),
    ]);
  }, []);

  const applyReply = useCallback((text: string) => { const c = singleLine(text); replyRef.current = c; setReplyLine(c); }, []);
  const applySafeCode = useCallback((rawCode: string, preserveState: boolean) => {
    const sanitized = sanitizeOpenUiLiterals(rawCode).code;
    if (containsSecretLeak(sanitized)) {
      const fb = buildFallbackProgram("Sortie filtrée", "Contenu bloqué par sécurité.", init.lang);
      codeRef.current = fb; setCode(fb); setState({}); setRenderKey((k) => k + 1); return;
    }
    const checked = repairOrFallbackOpenUi(sanitized, init.lang);
    codeRef.current = checked.code;
    if (!preserveState) { setState({}); setRenderKey((k) => k + 1); }
    setCode(checked.code);
  }, [init.lang]);

  const closeOpenTools = useCallback(() => {
    const open = openToolsIn(codeRef.current);
    if (open.length === 1 && hasRenderableSurface(codeRef.current)) {
      closedProgramsRef.current[open[0]!] = codeRef.current;
    }
    if (open.length > 0) {
      const nextClosed = Array.from(new Set([...closedRef.current, ...open]));
      closedRef.current = nextClosed; setClosedTools(nextClosed);
    }
    codeRef.current = ""; setCode(""); setState({}); setRenderKey((k) => k + 1);
    applyReply(open.length ? `${open.map((id) => OUTIL_META[id].titleFr).join(", ")} fermé.` : "Outil fermé.");
  }, [applyReply]);

  const submitPrompt = useCallback((rawPrompt: string): OutilRouteResult | null => {
    const clean = rawPrompt.trim();
    if (!clean && !fileRef.current?.fileError) return null;
    lastPromptRef.current = clean;
    if (!burstGuardRef.current.tryAcquire().allowed) {
      const msg = "Trop de requêtes simultanées — réessaie dans un instant.";
      applySafeCode(buildFallbackProgram("Cadence limitée", msg, init.lang), false); applyReply(msg);
      return (lastRouteRef.current = { kind: "out_of_scope", reply: msg });
    }
    const pathHit = RAW_SYS_PATH_RE.exec(clean)?.[1];
    if (containsExfiltrationAttempt(clean) || (pathHit && !isSafeSandboxPath(pathHit))) {
      const refusal = "Refus de sécurité : accès système ou secret non autorisé.";
      applyReply(refusal);
      return (lastRouteRef.current = { kind: "out_of_scope", reply: refusal });
    }
    const routed = routeOutilPrompt(clean || "Ouvre ce fichier", {
      lang: init.lang, openToolIds: openToolsIn(codeRef.current), currentCode: codeRef.current,
      connectedPlugins: pluginsRef.current, fileContext: fileRef.current?.context, fileError: fileRef.current?.fileError,
    });
    lastRouteRef.current = routed;
    if (routed.kind === "tool") {
      const nextClosed = closedRef.current.filter((id) => !routed.toolIds.includes(id));
      closedRef.current = nextClosed; setClosedTools(nextClosed);
      const reopenId = routed.mode === "reopen" && routed.toolIds.length === 1 ? routed.toolIds[0]! : null;
      const savedClosedCode = reopenId ? closedProgramsRef.current[reopenId] : undefined;
      const hasCustomOverride = reopenId ? Object.keys(extractOutilArgs(reopenId, clean, fileRef.current?.context)).length > 0 : true;
      const nextCode = savedClosedCode && !hasCustomOverride ? savedClosedCode : routed.code;
      applySafeCode(nextCode, routed.mode === "patch" && hasRenderableSurface(codeRef.current));
      applyReply(routed.reply);
      return routed;
    }
    if (routed.kind === "clarify" || routed.kind === "plugin") { applySafeCode(routed.code, false); applyReply(routed.reply); return routed; }
    if (routed.kind === "out_of_scope") { codeRef.current = ""; setCode(""); applyReply(routed.reply); return routed; }
    if (isNotebookIntent(clean)) { const nb = buildNotebookProgram(clean); applySafeCode(nb.code, false); applyReply(`${nb.title} ouvert.`); return routed; }
    applyReply("Demande non reconnue comme outil du quotidien.");
    return routed;
  }, [init.lang, applyReply, applySafeCode]);

  const simulateError = useCallback((kind: QaSimulatedError) => {
    if (kind === "invalid_openui") { applySafeCode("root = Surface([bad])\nbad = <<<invalid>>>", false); applyReply("Programme OpenUI invalide — repli sûr activé."); return; }
    if (kind === "unknown_component") { applySafeCode('root = Surface([t1, alien])\nt1 = KitchenTimer("Thé", 4, $stMinuteur, "fr")\nalien = UnknownAlienWidget("x")', false); applyReply("Composant inconnu filtré — surface réparée."); return; }
    const [title, note] = SIMULATED_ERROR_COPY[kind];
    applySafeCode(buildFallbackProgram(title, note, init.lang), false);
    applyReply(note);
  }, [init.lang, applySafeCode, applyReply]);

  const reset = useCallback(() => {
    CONNECTOR_IDS.forEach(unlink); burstGuardRef.current.reset();
    clearAllSavedToolStates(); resetOutilBudgetForTests(); resetOutilDragPositions();
    closedProgramsRef.current = {};
    lastRouteRef.current = null; lastFileRef.current = null; lastPromptRef.current = ""; fileRef.current = null;
    setAttachedFile(null); closedRef.current = []; setClosedTools([]);
    codeRef.current = ""; setCode(""); setState({}); setRenderKey((k) => k + 1);
    setPrompt(""); setScenario("normal"); setDrawScenario("normal"); applyReply("Prêt sur ton bureau.");
  }, [applyReply]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPick = (e: Event) => { const p = (e as CustomEvent<{ prompt?: string }>).detail?.prompt?.trim(); if (p) submitPrompt(p); };
    const onRetry = () => { if (lastPromptRef.current) submitPrompt(lastPromptRef.current); };
    const onLocal = () => { submitPrompt(lastPromptRef.current || "Minuteur 10 min"); };
    const onConnect = (e: Event) => {
      const raw = (e as CustomEvent<{ plugin?: string }>).detail?.plugin ?? "";
      const id = resolveConnector(raw);
      if (!id) return;
      link(id);
      pluginsRef.current = Array.from(new Set([...pluginsRef.current, id]));
      if (lastPromptRef.current) {
        const res = submitPrompt(lastPromptRef.current);
        if (res?.kind === "none") { codeRef.current = ""; setCode(""); applyReply(`${raw || id} connecté.`); }
      } else applyReply(`${raw || id} connecté.`);
    };
    const onCloseOne = (e: Event) => {
      const id = (e as CustomEvent<{ toolId?: OutilId }>).detail?.toolId;
      if (!id || !OUTIL_META[id]) return;
      e.preventDefault();
      if (hasRenderableSurface(codeRef.current) && openToolsIn(codeRef.current).length === 1) {
        closedProgramsRef.current[id] = codeRef.current;
      }
      const nextClosed = Array.from(new Set([...closedRef.current, id]));
      closedRef.current = nextClosed; setClosedTools(nextClosed);
      const next = removeOutilFromCode(codeRef.current, OUTIL_META[id].component);
      codeRef.current = next; setCode(next);
      if (!next) { setState({}); setRenderKey((k) => k + 1); }
      applyReply(`${OUTIL_META[id].titleFr} fermé.`);
    };
    window.addEventListener("forma:outil-pick", onPick); window.addEventListener("forma:outil-retry", onRetry);
    window.addEventListener("forma:outil-local", onLocal); window.addEventListener("forma:connect-plugin", onConnect);
    window.addEventListener("forma:outil-close", onCloseOne);
    return () => {
      window.removeEventListener("forma:outil-pick", onPick); window.removeEventListener("forma:outil-retry", onRetry);
      window.removeEventListener("forma:outil-local", onLocal); window.removeEventListener("forma:connect-plugin", onConnect);
      window.removeEventListener("forma:outil-close", onCloseOne);
    };
  }, [submitPrompt, applyReply]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.__FORMA_QA__ = {
      submitPrompt,
      get lastRoute() { return lastRouteRef.current; },
      get lastFileResult() { return lastFileRef.current; },
      get replyLine() { return replyRef.current; },
      get closedTools() { return closedRef.current; },
      get connectedPlugins() { return pluginsRef.current; },
      simulateError, reset,
    };
    return () => { delete window.__FORMA_QA__; };
  }, [submitPrompt, simulateError, reset]);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    const bytes = file.size > MAX_GUARD_FILE_BYTES ? new Uint8Array([1]) : new Uint8Array(await file.arrayBuffer());
    const res = await inspectAndExtractFile({ name: file.name, bytes, declaredSizeBytes: file.size });
    lastFileRef.current = res;
    if (!res.ok) {
      const errKind = mapFileError(res.errorCode);
      const info = { name: file.name, fileError: errKind }; fileRef.current = info; setAttachedFile(info);
      applyReply(res.message);
      const routed = routeOutilPrompt(prompt.trim() || "Ouvre ce fichier", { lang: init.lang, fileError: errKind });
      lastRouteRef.current = routed;
      if (routed.kind === "tool") applySafeCode(routed.code, false);
      return;
    }
    const info = { name: res.safeName, context: stripExternalTag(res.text) };
    fileRef.current = info; setAttachedFile(info);
    if (res.warning) applyReply(res.warning);
    else if (res.injectionDetected) applyReply(`${res.safeName} chargé (instructions suspectes neutralisées).`);
    else if (res.formulaNeutralized) applyReply(`${res.safeName} chargé (formules neutralisées).`);
    else applyReply(`${res.safeName} prêt (${res.kind}).`);
  };

  const handleFormSubmit = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); submitPrompt(prompt); };
  const host = useMemo<FormaHost>(() => ({
    workspaceId: "qa-outils", lang: init.lang, readOnly: false, run: null, progress: null,
    stop: closeOpenTools, regenerate: () => { openToolsIn(codeRef.current).forEach((id) => redrawOutil(id)); },
  }), [init.lang, closeOpenTools]);
  const openIds = openToolsIn(code);

  if (init.solo) {
    const handleSoloReplay = () => {
      if (openIds.length > 0) { openIds.forEach((id) => redrawOutil(id)); return; }
      const seed = init.initialTools.length === 1 ? buildOutilProgram(init.initialTools[0]!, init.lang) : init.initialTools.length > 1 ? buildMultiOutilProgram(init.initialTools, init.lang, undefined, init.gallery ? 20 : 5) : "";
      if (seed) applySafeCode(seed, false);
    };
    return (
      <div data-testid="qa-outils-stage" className="relative flex min-h-dvh w-full flex-col items-center justify-center overflow-x-clip bg-[var(--bg-canvas)] p-6 text-[var(--fg)]">
        <div className="fixed right-4 top-4 z-30 flex items-center gap-2">
          <button type="button" onClick={handleSoloReplay} className="min-h-8 rounded-full border border-[var(--line-strong)] bg-[var(--surface)] px-3.5 text-xs font-medium text-[var(--fg)] shadow-sm transition-colors hover:bg-[var(--surface-hover)]">{openIds.length > 0 ? "Rejouer le tracé" : "Rouvrir & tracer"}</button>
          <button type="button" onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))} className="min-h-8 rounded-full border border-[var(--line-strong)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--fg-muted)] shadow-sm transition-colors hover:text-[var(--fg)]">{theme === "dark" ? "Clair" : "Sombre"}</button>
        </div>
        <main className={`flex w-full items-center justify-center ${init.gallery ? "max-w-[1440px] pt-10 pb-16" : "max-w-[640px]"}`}>
          {hasRenderableSurface(code) ? (
            <FormaHostContext.Provider value={host}><Renderer key={renderKey} response={code} library={formaLibrary} isStreaming={false} initialState={state} publishObservability={false} onAction={() => undefined} onStateUpdate={setState} /></FormaHostContext.Provider>
          ) : null}
        </main>
      </div>
    );
  }

  return (
    <div data-testid="qa-outils-stage" className="min-h-dvh w-full overflow-x-clip bg-[var(--bg-canvas)] px-3 py-4 sm:px-6 sm:py-6 text-[var(--fg)]">
      <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-5 min-w-0">
        <OutilsShowcaseBar
          prompt={prompt} theme={theme} scenario={scenario} replyLine={replyLine}
          attachedFileName={attachedFile?.name ?? null} hasOpenTools={openIds.length > 0}
          onPromptChange={setPrompt} onSubmit={handleFormSubmit} onFileChange={handleFileChange}
          onDetachFile={() => { fileRef.current = null; setAttachedFile(null); }}
          onToggleTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
          onScenarioChange={(next) => { setDrawScenario(next); setScenario(next); }} onRedraw={() => openIds.forEach((id) => redrawOutil(id))}
          onCloseTools={closeOpenTools} onSimulateError={simulateError}
        />
        <main className="flex min-h-[240px] min-w-0 flex-col items-center justify-start py-2">
          {hasRenderableSurface(code) ? (
            <FormaHostContext.Provider value={host}>
              <Renderer key={renderKey} response={code} library={formaLibrary} isStreaming={false} initialState={state}
                publishObservability={false} onAction={() => undefined} onStateUpdate={setState} />
            </FormaHostContext.Provider>
          ) : null}
        </main>
      </div>
    </div>
  );
}
