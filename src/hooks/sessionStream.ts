import { streamLiveOpenUi } from "@/engine/liveClient";
import { LOCAL_PROGRAMS, SCENARIO_CATALOG } from "@/engine/scenarios";
import { streamOpenUiProgram } from "@/engine/streamClient";
import type { EngineSource, StreamMetrics, ReviewedRoute } from "@/engine/types";
import { workspaceIdForScenario, type SavedWorkspace } from "@/engine/workspaceStore";
import { applyStateOverridesToCode, streamMetrics, type RunSurfaceOptions } from "@/hooks/sessionHelpers";

export interface StreamCallbacks {
  signal: AbortSignal;
  initialId: string;
  creation?: ReviewedRoute;
  currentCode: string;
  inherited?: Record<string, unknown>;
  model?: string;
  onFirstLiveCommit: (id: string) => void;
  onRepair?: () => void;
  onMeta: (scenarioId: string, title: string, engine: EngineSource) => void;
  onChunk: (fullCode: string, patch: ReturnType<typeof streamMetrics>) => void;
  onComplete: (workspace: SavedWorkspace, metrics: StreamMetrics) => void;
}

/** Streams a Live OpenUI Gateway / BYOK surface and commits on completion. */
export async function executeLiveSurface(
  opts: RunSurfaceOptions,
  cb: StreamCallbacks,
): Promise<void> {
  const livePrompt =
    opts.prompt || SCENARIO_CATALOG.find((s) => s.id === opts.scenarioId)?.prompt || "";
  const requestScenario = opts.scenarioId ?? "live";
  let committed = false;

  const live = await streamLiveOpenUi({
    prompt: livePrompt,
    reviewedSelection: opts.localOnly,
    approvedVariant:opts.approvedVariant,
    approvedCreation:cb.creation,
    ...(cb.creation || !cb.model ? {} : { model: cb.model }),
    // Starting a tool, including a follow-up, never attaches another program.
    signal: cb.signal,
    onRepair: cb.onRepair,
    onMeta: (meta) => cb.onMeta(requestScenario, meta.title, meta.engine),
    onChunk: (fullCode, linesReceived, engine, ttfcMs) => {
      if (!committed) {
        committed = true;
        cb.onFirstLiveCommit(cb.initialId);
      }
      const patched = cb.inherited ? applyStateOverridesToCode(fullCode, cb.inherited) : fullCode;
      cb.onChunk(patched, streamMetrics(patched, engine, ttfcMs, linesReceived));
    },
  });
  if (cb.signal.aborted) return;

  cb.onComplete(
    {
      id: cb.initialId,
      scenarioId: requestScenario,
      title: live.title,
      code: cb.inherited ? applyStateOverridesToCode(live.code, cb.inherited) : live.code,
      state: cb.inherited ?? {},
      patchCount: 0,
      updatedAt: Date.now(),
    },
    live.metrics,
  );
}

/** Streams an Instant (Rust SSE or local fallback) surface with optional chained state. */
export async function executeInstantSurface(
  opts: RunSurfaceOptions,
  cb: StreamCallbacks,
): Promise<void> {
  const result = await streamOpenUiProgram({
    scenarioId: opts.scenarioId,
    prompt: opts.prompt, onDeviceOnly: opts.localOnly,
    signal: cb.signal,
    onMeta: (meta) => cb.onMeta(meta.scenarioId, meta.title, meta.engine),
    onChunk: (fullCode, linesReceived, engine, ttfcMs) => {
      const patched = cb.inherited ? applyStateOverridesToCode(fullCode, cb.inherited) : fullCode;
      cb.onChunk(patched, streamMetrics(patched, engine, ttfcMs, linesReceived));
    },
  });
  if (cb.signal.aborted) return;

  const finalCode = cb.inherited
    ? applyStateOverridesToCode(result.code, cb.inherited)
    : result.code;
  const resolvedId =
    !opts.prompt && result.scenarioId in LOCAL_PROGRAMS
      ? workspaceIdForScenario(result.scenarioId)
      : cb.initialId;

  cb.onComplete(
    {
      id: resolvedId,
      scenarioId: result.scenarioId,
      title: result.title,
      code: finalCode,
      state: cb.inherited ?? {},
      patchCount: 0,
      updatedAt: Date.now(),
    },
    result.metrics,
  );
}
