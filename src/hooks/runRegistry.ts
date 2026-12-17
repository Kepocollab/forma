import { runSignals } from "./runSignals";

/**
 * Per-workspace generation runs. Every run is keyed `workspaceId + requestId`:
 * a stream, repair, completion, error or cleanup event only lands when its run
 * is still the current one of its own workspace. Switching tabs, opening home or
 * viewing another project never touches a run; only Stop, a replacement in the
 * same workspace or a deletion does.
 */
export type RunKind = "create" | "refine";
export type RunPhase = "streaming" | "done" | "error" | "stopped";

export interface RunProgress {
  done: number;
  total: number;
}

export interface WorkspaceRun {
  workspaceId: string;
  requestId: number;
  kind: RunKind;
  prompt: string;
  /** Volatile only. Retrying an edit must not regenerate a workspace. */
  viaAi?: boolean;
  retryPatch?: { patchId: string; label: string; instruction?: string };
  /** Regeneration leaves the saved tool in place; chunks only belong to the candidate. */
  preserved?: boolean;
  activity?: "repairing";
  phase: RunPhase;
  /** Last streamed program (may be partial while streaming). */
  code: string;
  /** Last program that rendered without errors, kept on stop or failure. */
  lastRenderable: string;
  progress: RunProgress | null;
  error: string | null;
  errorType?: string | null;
  startedAt: number;
  signal: AbortSignal;
}

interface Entry {
  run: WorkspaceRun;
  controller: AbortController;
}

type Listener = () => void;

export class RunRegistry {
  private entries = new Map<string, Entry>();
  private tombstones = new Set<string>();
  private listeners = new Set<Listener>();
  private sequence = 0;
  private version = 0;

  /** Starts a run in one workspace; a previous run of that workspace only becomes obsolete. */
  start(workspaceId: string, kind: RunKind, prompt: string): WorkspaceRun {
    this.tombstones.delete(workspaceId);
    const previous = this.entries.get(workspaceId);
    previous?.controller.abort();
    const controller = new AbortController();
    this.sequence += 1;
    const run: WorkspaceRun = {
      workspaceId, requestId: this.sequence, kind, prompt, phase: "streaming", code: "", lastRenderable: "",
      progress: null, error: null, errorType: null, startedAt: Date.now(), signal: controller.signal,
    };
    this.entries.set(workspaceId, { run, controller });
    this.emit();
    return run;
  }

  /** True only for the latest run of a workspace that was neither replaced nor deleted. */
  isCurrent(run: WorkspaceRun): boolean {
    return !this.tombstones.has(run.workspaceId) && this.entries.get(run.workspaceId)?.run.requestId === run.requestId;
  }

  isLive(run: WorkspaceRun): boolean {
    return this.isCurrent(run) && run.phase === "streaming" && !run.signal.aborted;
  }

  /** Records streamed progress for its own run; stale events are ignored. */
  update(run: WorkspaceRun, patch: Partial<Pick<WorkspaceRun, "code" | "lastRenderable" | "progress" | "activity">>): boolean {
    if (!this.isLive(run)) return false;
    const entry = this.entries.get(run.workspaceId);
    if (!entry) return false;
    entry.run = { ...entry.run, ...patch };
    Object.assign(run, patch);
    this.emit();
    if (patch.code !== undefined) runSignals.emit({ workspaceId: run.workspaceId, type: "chunk" });
    return true;
  }

  /** Completion, failure or cleanup of its own run; never resets a newer run. */
  finish(run: WorkspaceRun, phase: Exclude<RunPhase, "streaming">, error: string | null = null, errorType: string | null = null): boolean {
    if (!this.isCurrent(run)) return false;
    const entry = this.entries.get(run.workspaceId);
    if (!entry || entry.run.phase !== "streaming") return false;
    entry.run = { ...entry.run, phase, error, errorType };
    run.phase = phase;
    run.error = error;
    run.errorType = errorType;
    this.emit();
    runSignals.emit({ workspaceId: run.workspaceId, type: "end", phase });
    return true;
  }

  /** Stop is per workspace and idempotent; the last renderable program stays. */
  stop(workspaceId: string): WorkspaceRun | null {
    const entry = this.entries.get(workspaceId);
    if (!entry || entry.run.phase !== "streaming") return null;
    entry.controller.abort();
    entry.run = { ...entry.run, phase: "stopped" };
    this.emit();
    runSignals.emit({ workspaceId, type: "end", phase: "stopped" });
    return entry.run;
  }

  /** Deleting a workspace kills its run and drops every later event for it. */
  kill(workspaceId: string): void {
    this.entries.get(workspaceId)?.controller.abort();
    this.entries.delete(workspaceId);
    this.tombstones.add(workspaceId);
    this.emit();
  }

  /** Clears a settled run (after it was acknowledged or relaunched). */
  forget(workspaceId: string): void {
    const entry = this.entries.get(workspaceId);
    if (!entry || entry.run.phase === "streaming") return;
    this.entries.delete(workspaceId);
    this.emit();
  }

  isDeleted(workspaceId: string): boolean {
    return this.tombstones.has(workspaceId);
  }

  get(workspaceId: string): WorkspaceRun | null {
    return this.entries.get(workspaceId)?.run ?? null;
  }

  streamingIds(): string[] {
    return [...this.entries.values()].filter((entry) => entry.run.phase === "streaming").map((entry) => entry.run.workspaceId);
  }

  abortAll(): void {
    for (const entry of this.entries.values()) entry.controller.abort();
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getVersion = (): number => this.version;

  private emit(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }
}
