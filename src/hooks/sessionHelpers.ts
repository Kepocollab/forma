import type { LibraryActionEvent } from "@openuidev/react-lang";
import { PATCH_TARGETS, LOCAL_PROGRAMS, estimateJsonChars, estimateTokenSavings } from "@/engine/scenarios";
import { extractTitleFromOpenUi } from "@/engine/liveClient";
import { parseCandidates } from "@/engine/workspaceVerdict";
import type { HistorySnapshot } from "./useWorkspaceHistory";
import { countLines } from "@/engine/transport";
import type { EngineSource, StreamMetrics, ApprovedDestination } from "@/engine/types";
import { capWorkspaces, createCustomWorkspaceId, workspaceIdForScenario, type SavedWorkspace } from "@/engine/workspaceStore";
import type { formaLibrary } from "@/openui/library";

export function streamPhaseLabel(run?:{phase:string; activity?:string; kind:string}|null) {
  if (!run || run.phase!=="streaming") return "";
  if (run.activity==="repairing") return "Checking and repairing the tool…";
  return run.kind==="create" ? "Building the tool…" : "Preparing the changes…";
}

export type FormaActionEvent = LibraryActionEvent<typeof formaLibrary>;

/** Every one-click export the shell can ask the session for. */
export type ExportKind = "copy" | "download-markdown" | "download-openui" | "copy-share-link";

export interface RunSurfaceOptions {
  /** Approved source text stays off the workspace sync endpoint and is not saved as a prompt. */
  localOnly?: boolean;
  approvedVariant?: ApprovedDestination;
  scenarioId?: string;
  prompt?: string;
  pushHistory?: boolean;
  /** Home starter chips open the bundled catalog instantly, even when Live is armed. */
  instantStarter?: boolean;
  inheritedState?: Record<string, unknown>;
  /** The exact home entry, not the assembled document payload. Null means leave the home draft alone. */
  submittedHomePrompt?: string | null;
  /** Relaunch inside an existing workspace instead of opening a new one. */
  workspaceId?: string;
}

export interface ActionHandlers {
  prepare: (text:string, purpose:"edit"|"new")=>void;
  workspace?: SavedWorkspace;
  applyPatch: (patchId: string, label: string) => void;
  runSurface: (opts: RunSurfaceOptions) => Promise<void>;
  notify: (message: string) => void;
}

/** Reset in place. Imported or generated programs retain their own source. */
export function resetSnapshot(workspace: SavedWorkspace): HistorySnapshot {
  const template = workspace.id === workspaceIdForScenario(workspace.scenarioId)
    ? LOCAL_PROGRAMS[workspace.scenarioId] : undefined;
  return { code: template?.code.trimEnd() ?? workspace.code, state: {}, patchCount: template ? 0 : workspace.patchCount };
}

export function surfaceHeaderTitle(code: string): string | null {
  if (!/SurfaceHeader\(\s*"((?:[^"\\]|\\.)*)"/.test(code)) return null;
  return extractTitleFromOpenUi(code, "").trim() || null;
}

type MetricsPatch = Omit<StreamMetrics, "totalMs" | "errorCount">;

export const INITIAL_METRICS: StreamMetrics = {
  engine: "rust-sse",
  ttfcMs: null,
  totalMs: null,
  linesReceived: 0,
  openuiChars: 0,
  estimatedJsonChars: 0,
  tokenSavingsPct: 0,
  errorCount: 0,
};

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

/** Calm inspector label for the engine that produced the current surface. */
export function formatEngineLabel(engine: EngineSource): string {
  if (engine === "live-gateway") return "Live Gateway";
  if (engine === "rust-sse") return "Rust SSE";
  return "Instant OpenUI";
}

export function readStringParam(params: Record<string, unknown> | undefined, key: string): string {
  const value = params?.[key];
  return typeof value === "string" ? value : "";
}

export function readScenarioFromContext(params: Record<string, unknown> | undefined): string | undefined {
  const ctx = params?.context;
  if (typeof ctx === "object" && ctx !== null && "scenario" in ctx) {
    const scenario = (ctx as Record<string, unknown>).scenario;
    if (typeof scenario === "string" && scenario.trim().length > 0) return scenario.trim();
  }
  return undefined;
}

/** Incremental inspector metrics for one streamed chunk. */
export function streamMetrics(code: string, engine: EngineSource, ttfcMs: number | null, linesReceived: number): MetricsPatch {
  return {
    engine,
    ttfcMs,
    linesReceived,
    openuiChars: code.length,
    estimatedJsonChars: estimateJsonChars(code),
    tokenSavingsPct: estimateTokenSavings(code),
  };
}

/** Inspector metrics rebuilt instantly from a restored program (no re-stream). */
export function metricsForRestoredWorkspace(code: string, engine: EngineSource): StreamMetrics {
  return {
    ...INITIAL_METRICS,
    ...streamMetrics(code, engine, null, countLines(code)),
  };
}

/** Keeps the original latency, refreshes size metrics after a merged patch. */
export function metricsAfterPatch(
  previous: StreamMetrics,
  code: string,
  engine: EngineSource,
  durationMs: number,
): StreamMetrics {
  return {
    ...previous,
    ...streamMetrics(code, engine, previous.ttfcMs, countLines(code)),
    totalMs: durationMs,
  };
}

export function applyStateOverridesToCode(
  code: string,
  overrides: Record<string, unknown> | undefined,
): string {
  if (!overrides) return code;
  const entries = Object.entries(overrides).filter(([key]) => key.startsWith("$"));
  if (entries.length === 0) return code;
  let next = code;
  for (const [key, value] of entries) {
    // User-written correspondence lives only in the local store, never in the inspector or model prompt.
    if (key === "$quoteReply" || key.startsWith("$ledger")) continue;
    let literal: string | null = null;
    if (typeof value === "number" && Number.isFinite(value)) literal = String(value);
    else if (typeof value === "boolean") literal = value ? "true" : "false";
    else if (typeof value === "string") literal = JSON.stringify(value);
    if (literal === null) continue;
    if (!/^\$[a-zA-Z_]\w*$/.test(key)) continue;
    const escaped = key.replace("$", "\\$");
    const rx = new RegExp(`^${escaped}\\s*=\\s*[^\\n]+$`, "m");
    if (rx.test(next)) next = next.replace(rx, () => `${key} = ${literal}`);
  }
  return next;
}

export function slugifyFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "forma-workspace";
}

/** Dedupes by id, puts the freshest workspace first and protects private decisions. */
export function upsertWorkspaceList(list: SavedWorkspace[], next: SavedWorkspace, keep?: ReadonlySet<string>): SavedWorkspace[] {
  return capWorkspaces([next, ...list.filter((item) => item.id !== next.id)], keep);
}

export function readSavedLiveModel(): string | null {
  try { return typeof localStorage !== "undefined" ? localStorage.getItem("forma-live-model") : null; } catch { return null; }
}

export function saveLiveModelChoice(model: string): void {
  try { localStorage.setItem("forma-live-model", model); } catch { /* ignore */ }
}

export function isFrenchLanguageSelected(): boolean {
  try {
    if (typeof localStorage !== "undefined") {
      const saved = localStorage.getItem("forma-language");
      if (saved === "fr") return true;
      if (saved === "en") return false;
    }
  } catch { /* ignore */ }
  return typeof navigator !== "undefined" && typeof navigator.language === "string" && navigator.language.toLowerCase().startsWith("fr");
}

/** Strips trailing `(Plan X)`, `(Copy)`, or `· 2` suffixes after trimming whitespace. */
function stripForkSuffix(title: string): string {
  const trimmed = title.trim();
  const stripped = trimmed
    .replace(/(?:\s*\((?:Plan\s+[A-Za-z0-9]+|Copy)\)|\s*·\s*\d+)+$/i, "")
    .trim();
  return stripped || trimmed || "Workspace";
}

/** Picks the next free plan label (`Plan B`, `Plan C`, `Plan D`...) against existing titles. */
export function nextForkLabel(baseTitle: string, existingTitles: readonly string[]): string {
  const base = stripForkSuffix(baseTitle);
  const taken = new Set(existingTitles.map((title) => title.trim()));
  for (let code = "B".charCodeAt(0); code <= "Z".charCodeAt(0); code += 1) {
    const label = `Plan ${String.fromCharCode(code)}`;
    if (!taken.has(`${base} (${label})`)) return label;
  }
  return `Plan ${existingTitles.length + 1}`;
}

/**
 * Next fork title for a duplicated workspace: strips any existing
 * `(Plan X)` / `(Copy)` / `· N` suffix, then picks the first free
 * `(Plan B)`, `(Plan C)`, … letter against the taken titles.
 */
export function nextForkTitle(baseTitle: string, existingTitles: string[]): string {
  const base = stripForkSuffix(baseTitle);
  return `${base} (${nextForkLabel(base, existingTitles)})`;
}

/** Preserve a locked decision when a chained action brings new inputs. */
export function resumeWorkspace(
  saved: SavedWorkspace,
  inherited: Record<string, unknown> | undefined,
  workspaces: readonly SavedWorkspace[],
): SavedWorkspace {
  const updatedAt = Date.now();
  if (!inherited) return { ...saved, updatedAt };
  const updated = {
    ...saved, updatedAt,
    state: { ...saved.state, ...inherited },
    code: applyStateOverridesToCode(saved.code, inherited),
  };
  if (saved.status !== "locked") return updated;
  return {
    ...updated,
    id: createCustomWorkspaceId(),
    status: "exploring",
    title: nextForkTitle(saved.title, workspaces.map(({ title }) => title)),
  };
}

const isTrustedCatalog = (owner?: SavedWorkspace): boolean =>
  Boolean(owner && (owner.id === workspaceIdForScenario(owner.scenarioId) || (!owner.viaAi && Boolean(owner.localOnly))));

/** Routes one OpenUI `@Action` event to the session handlers. */
export function dispatchAction(event: FormaActionEvent, handlers: ActionHandlers): void {
  const params = event.params as Record<string, unknown> | undefined;
  if (event.type === "CopySummary") {
    const heading = readStringParam(params, "title");
    const workspace = handlers.workspace;
    const selected = workspace?.state.$selected;
    const choice = workspace?.scenarioId === "cities" && typeof selected === "string"
      ? parseCandidates(workspace).find((candidate) => candidate.id === selected)
      : undefined;
    const body = choice ? `My pick is ${choice.name}.` : readStringParam(params, "body");
    const text = heading ? `${heading}: ${body}` : body;
    if (text) {
      if (!navigator.clipboard?.writeText) return handlers.notify("Clipboard unavailable");
      void navigator.clipboard.writeText(text).then(
        () => handlers.notify(`Copied · ${heading || "Summary"}`),
        () => handlers.notify("Could not copy to clipboard"),
      );
    }
    return;
  }
  if (event.type === "PatchSurface") {
    const patchId = readStringParam(params, "patchId");
    const label = readStringParam(params, "label") || "Updated";
    const owner = handlers.workspace;
    if (owner && Object.hasOwn(PATCH_TARGETS, patchId) && PATCH_TARGETS[patchId] === owner.scenarioId && isTrustedCatalog(owner)) {
      handlers.applyPatch(patchId, label);
    } else if (label !== "Updated") handlers.prepare(label, "edit");
    return;
  }
  if (event.type === "continue_conversation") {
    const prompt = event.humanFriendlyMessage || "";
    const scenarioId = readScenarioFromContext(params);
    const owner = handlers.workspace;
    if (owner && isTrustedCatalog(owner) && Object.hasOwn(LOCAL_PROGRAMS, owner.scenarioId) &&
        scenarioId && Object.hasOwn(LOCAL_PROGRAMS, scenarioId)) {
      void handlers.runSurface({ scenarioId, instantStarter: true, localOnly: true, pushHistory: true });
    } else if (prompt.trim()) handlers.prepare(prompt, "new");
    return;
  }
  if (event.type === "open_url") {
    const url = readStringParam(params, "url");
    if (url.startsWith("https://") || url.startsWith("http://")) {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }
}
