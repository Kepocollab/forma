import { useMemo, useRef } from "react";
import { workspaceInk } from "@/openui/workspaceInk";
import type { ContextLang } from "@/context/types";
import type { WorkspaceBarItem } from "@/components/WorkspaceBar";
import { previewOf, type EverydayTool, type HomePreview } from "@/engine/homePreview";
import { isPrivateWorkspace, type SavedWorkspace } from "@/engine/workspaceStore";
import { localStatus } from "@/engine/storageStatus";
import { hasTabDraft } from "@/engine/tabDraft";
import { buildEmptyDay } from "@/day/program";
import { buildEmptyLedger } from "@/ledger/program";
import { buildEmptyProject } from "@/plan/manualProject";
import { useLocalDate } from "@/day/useLocalDate";
import type { useFormaSession } from "./useFormaSession";

const generators = {
  day: buildEmptyDay, ledger: buildEmptyLedger, project: buildEmptyProject,
};

function personal(ws: SavedWorkspace): boolean {
  return isPrivateWorkspace(ws) || ws.id.startsWith("ws-custom-") || !!ws.note || ws.status === "locked";
}

function isBlank(ws: SavedWorkspace, template: ReturnType<(typeof generators)[keyof typeof generators]>) {
  if (!ws.localOnly || ws.note || ws.status === "locked" || ws.run || ws.patchCount || hasTabDraft(ws.id) ||
      ws.title !== template.title || ws.code !== template.code) return false;
  const entries = Object.entries(template.initialState);
  return entries.length === Object.keys(ws.state).length &&
    entries.every(([key, value]) => JSON.stringify(ws.state[key]) === JSON.stringify(value));
}

export function useStudioHome(session: ReturnType<typeof useFormaSession>, items: WorkspaceBarItem[], lang: ContextLang) {
  const { showHome, workspaces } = session;
  const stamp = lang + useLocalDate();
  const cache = useRef(new WeakMap<SavedWorkspace, { stamp: string; card: HomePreview }>());
  const previews = useMemo(() => {
    if (!showHome) return [];
    const byId = new Map(items.map(item => [item.id, item]));
    // Prefer real work over sample runs; a recently edited tool stays within reach after reload.
    const sorted = [...workspaces].sort((a, b) => Number(personal(b)) - Number(personal(a)) || b.updatedAt - a.updatedAt);
    return sorted.map(ws => {
      const run = byId.get(ws.id)?.run;
      if (run?.phase === "streaming" || ws.run) return { id: ws.id, title: ws.title, run };
      const entry = cache.current.get(ws);
      const card = entry?.stamp === stamp ? entry.card : previewOf(ws, lang);
      cache.current.set(ws, { card, stamp });
      return { ...card, ink: workspaceInk(ws), run, failed: localStatus(ws.id) === "failed",
        ...(hasTabDraft(ws.id) ? { secondary: lang === "fr" ? "Reprendre le brouillon" : "Resume draft" } : {}) };
    });
  }, [showHome, workspaces, lang, stamp, items]);

  function create(id: EverydayTool) {
    if (id === "quotes") return;
    const template = generators[id](lang);
    const blank = workspaces.find(ws => isBlank(ws, template));
    if (blank) return session.selectWorkspace(blank.id);
    const { code, title, initialState } = template;
    session.openLocalSurface({ scenarioId: id === "project" ? "manual-project" : id, code, title, state: initialState, localOnly: true });
  }
  return { previews, create };
}
