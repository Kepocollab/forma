import type { WorkspaceBarItem } from "@/components/WorkspaceBar";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { detectLang } from "@/plan/planPrompt";
import { tokenize } from "@/plan/planTokens";
import type { RunRegistry } from "@/hooks/runRegistry";

/** Adds each workspace's own run state to its tab (never another workspace's). */
export function withRunState(items: WorkspaceBarItem[], workspaces: readonly SavedWorkspace[], registry: RunRegistry): WorkspaceBarItem[] {
  const byId = new Map(workspaces.map((workspace) => [workspace.id, workspace]));
  return items.map((item) => {
    const saved = byId.get(item.id);
    const run = registry.get(item.id);
    const lang = detectLang(tokenize(run?.prompt ?? saved?.prompt ?? saved?.run?.prompt ?? item.title));
    if (run?.phase === "streaming") {
      return { ...item, run: { phase: "streaming", lang, ...(run.progress ? { done: run.progress.done, total: run.progress.total } : {}) } };
    }
    if (run?.phase === "done" && run.kind === "create") return { ...item, run: { phase: "done", lang } };
    if (run?.phase === "error") return { ...item, run: { phase: "error", errorType: run.errorType ?? null, lang } };
    if (saved?.run) return { ...item, run: { phase: "interrupted", lang } };
    return item;
  });
}
