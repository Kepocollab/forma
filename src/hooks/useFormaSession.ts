import { useCallback, useEffect, useRef, useState } from "react";
import type { LibraryActionEvent, OpenUIError, ParseResult } from "@openuidev/react-lang";
import { estimateJsonChars, estimateTokenSavings } from "@/engine/scenarios";
import { streamOpenUiPatch, streamOpenUiProgram } from "@/engine/streamClient";
import type { EngineSource, StreamMetrics } from "@/engine/types";
import type { formaLibrary } from "@/openui/library";

type FormaActionEvent = LibraryActionEvent<typeof formaLibrary>;

export interface ToastNotice {
  id: number;
  message: string;
}

export interface HistoryEntry {
  scenarioId: string;
  title: string;
}

const INITIAL_METRICS: StreamMetrics = {
  engine: "rust-sse",
  ttfcMs: null,
  totalMs: null,
  linesReceived: 0,
  openuiChars: 0,
  estimatedJsonChars: 0,
  tokenSavingsPct: 0,
  errorCount: 0,
};

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function readStringParam(params: Record<string, unknown> | undefined, key: string): string {
  const value = params?.[key];
  return typeof value === "string" ? value : "";
}

function readScenarioFromContext(params: Record<string, unknown> | undefined): string | undefined {
  const ctx = params?.context;
  if (typeof ctx === "object" && ctx !== null && "scenario" in ctx) {
    const scenario = (ctx as Record<string, unknown>).scenario;
    if (typeof scenario === "string" && scenario.trim().length > 0) return scenario.trim();
  }
  return undefined;
}

export function useFormaSession() {
  const [scenarioId, setScenarioId] = useState("savings");
  const [title, setTitle] = useState("Savings & Runway Simulator");
  const [code, setCode] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [metrics, setMetrics] = useState<StreamMetrics>(INITIAL_METRICS);
  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [patchCount, setPatchCount] = useState(0);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [toast, setToast] = useState<ToastNotice | null>(null);
  const [renderKey, setRenderKey] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const codeRef = useRef("");
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((message: string) => {
    setToast({ id: Date.now(), message });
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  const stop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
  }, []);

  const runSurface = useCallback(
    async (opts: { scenarioId?: string; prompt?: string; pushHistory?: boolean }) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (opts.pushHistory && codeRef.current.length > 0) {
        setHistory((prev) => [...prev.slice(-4), { scenarioId, title }]);
      } else if (!opts.pushHistory) {
        setHistory([]);
      }

      setCode("");
      codeRef.current = "";
      setPatchCount(0);
      setParseErrors([]);
      setIsStreaming(true);
      setRenderKey((k) => k + 1);

      try {
        const result = await streamOpenUiProgram({
          scenarioId: opts.scenarioId,
          prompt: opts.prompt,
          signal: controller.signal,
          onMeta: (meta) => {
            setScenarioId(meta.scenarioId);
            setTitle(meta.title);
            setMetrics((prev) => ({ ...prev, engine: meta.engine }));
          },
          onChunk: (fullCode, linesReceived, engine, ttfcMs) => {
            codeRef.current = fullCode;
            setCode(fullCode);
            setMetrics((prev) => ({
              ...prev,
              engine,
              ttfcMs,
              linesReceived,
              openuiChars: fullCode.length,
              estimatedJsonChars: estimateJsonChars(fullCode),
              tokenSavingsPct: estimateTokenSavings(fullCode),
            }));
          },
        });
        if (controller.signal.aborted) return;
        codeRef.current = result.code;
        setCode(result.code);
        setScenarioId(result.scenarioId);
        setTitle(result.title);
        setMetrics(result.metrics);
      } catch (error) {
        if (!isAbortError(error)) {
          notify("Stream interrupted — retry to rebuild surface.");
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setIsStreaming(false);
        }
      }
    },
    [notify, scenarioId, title],
  );

  const applyPatch = useCallback(
    async (patchId: string, label: string) => {
      const currentCode = codeRef.current;
      if (!currentCode) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setIsStreaming(true);
      try {
        const patched = await streamOpenUiPatch({
          currentCode,
          patchId,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        codeRef.current = patched.mergedCode;
        setCode(patched.mergedCode);
        setPatchCount((c) => c + 1);
        setMetrics((prev) => ({
          ...prev,
          engine: patched.engine,
          totalMs: patched.durationMs,
          linesReceived: patched.mergedCode.split("\n").length,
          openuiChars: patched.mergedCode.length,
          estimatedJsonChars: estimateJsonChars(patched.mergedCode),
          tokenSavingsPct: estimateTokenSavings(patched.mergedCode),
        }));
        notify(`Patched live · ${label} (${patched.durationMs} ms)`);
      } catch (error) {
        if (!isAbortError(error)) notify("Could not apply live patch.");
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setIsStreaming(false);
        }
      }
    },
    [notify],
  );

  const handleAction = useCallback(
    (event: FormaActionEvent) => {
      const params = event.params as Record<string, unknown> | undefined;
      if (event.type === "CopySummary") {
        const heading = readStringParam(params, "title");
        const body = readStringParam(params, "body");
        const text = heading ? `${heading}: ${body}` : body;
        if (text) {
          void navigator.clipboard?.writeText(text).catch(() => undefined);
          notify(`Copied · ${heading || "Summary"}`);
        }
        return;
      }
      if (event.type === "PatchSurface") {
        const patchId = readStringParam(params, "patchId");
        const label = readStringParam(params, "label") || "Updated";
        if (patchId) void applyPatch(patchId, label);
        return;
      }
      if (event.type === "continue_conversation") {
        const nextScenario = readScenarioFromContext(params);
        const prompt = event.humanFriendlyMessage || "";
        void runSurface({ scenarioId: nextScenario, prompt, pushHistory: true });
        return;
      }
      if (event.type === "open_url") {
        const url = readStringParam(params, "url");
        if (url.startsWith("https://") || url.startsWith("http://")) {
          window.open(url, "_blank", "noopener,noreferrer");
        }
      }
    },
    [applyPatch, notify, runSurface],
  );

  const handleParseResult = useCallback((result: ParseResult | null) => {
    if (!result) return;
    const msgs = result.meta.errors.map((e) => `${e.code}: ${e.message}`);
    setParseErrors(msgs);
    setMetrics((prev) => ({ ...prev, errorCount: msgs.length }));
  }, []);

  const handleErrors = useCallback((errors: OpenUIError[]) => {
    const msgs = errors.filter((e) => e.severity !== "warning").map((e) => `${e.code}: ${e.message}`);
    setParseErrors(msgs);
    setMetrics((prev) => ({ ...prev, errorCount: msgs.length }));
  }, []);

  const goBack = useCallback(() => {
    const previous = history[history.length - 1];
    if (!previous) return;
    setHistory((prev) => prev.slice(0, -1));
    void runSurface({ scenarioId: previous.scenarioId, pushHistory: false });
  }, [history, runSurface]);

  useEffect(() => {
    void runSurface({ scenarioId: "savings", pushHistory: false });
    return () => {
      abortRef.current?.abort();
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
    // Initial auto-stream on mount for instant 10-second judge showcase
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const engineLabel: string =
    metrics.engine === "rust-sse" ? "Rust SSE" : "Instant OpenUI";

  return {
    scenarioId,
    title,
    code,
    isStreaming,
    metrics,
    parseErrors,
    patchCount,
    history,
    toast,
    renderKey,
    engineLabel,
    runSurface,
    stop,
    goBack,
    handleAction,
    handleParseResult,
    handleErrors,
  };
}

export type { EngineSource };
