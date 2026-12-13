import { sanitizeDecisionNote, type SavedWorkspace } from "@/engine/workspaceStore";

/** Reading a card updates recency only. Treat changes to code or values as a new version. */
export function sameContent(a?: SavedWorkspace, b?: SavedWorkspace): boolean {
  if (!a || !b) return a === b;
  return a.id === b.id && a.scenarioId === b.scenarioId && a.title === b.title && a.code === b.code &&
    a.patchCount === b.patchCount && sanitizeDecisionNote(a.note) === sanitizeDecisionNote(b.note) &&
    (a.status ?? "exploring") === (b.status ?? "exploring") && Boolean(a.localOnly) === Boolean(b.localOnly) &&
    (a.prompt ?? "").slice(0, 2000) === (b.prompt ?? "").slice(0, 2000) &&
    a.viaAi === b.viaAi && a.run?.kind === b.run?.kind && a.run?.startedAt === b.run?.startedAt &&
    a.run?.prompt.slice(0, 2000) === b.run?.prompt.slice(0, 2000) && a.run?.viaAi === b.run?.viaAi &&
    JSON.stringify(a.state) === JSON.stringify(b.state);
}
