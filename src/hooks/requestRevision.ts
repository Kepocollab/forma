import { isPrivateWorkspace, type SavedRun, type SavedWorkspace } from "@/engine/workspaceStore";

export interface RequestRevision {
  original: string;
  startedAt: number;
  text: string;
}

/** A retry may complete an empty slot, never replace data, sources or another request. */
export function canReviseRequest(saved: SavedWorkspace, attempt?: SavedRun) {
  return Boolean(attempt?.viaAi && attempt.kind === "create" && attempt.prompt.trim() &&
    saved.status !== "locked" && !saved.code && !Object.keys(saved.state).length &&
    !isPrivateWorkspace(saved) && (!saved.run ||
      saved.run.startedAt === attempt.startedAt && saved.run.prompt === attempt.prompt));
}
