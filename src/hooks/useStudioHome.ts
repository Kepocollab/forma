import type { ContextLang } from "@/context/types";
import type { EverydayTool } from "@/engine/homePreview";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { hasTabDraft } from "@/engine/tabDraft";
import { buildEmptyDay } from "@/day/program";
import { buildEmptyLedger } from "@/ledger/program";
import { buildEmptyProject } from "@/plan/manualProject";
import { buildStarterTool, isStarterToolId, type StarterToolId } from "@/engine/starterTools";
import type { useFormaSession } from "./useFormaSession";

const generators = {
  day: buildEmptyDay, ledger: buildEmptyLedger, project: buildEmptyProject,
};

function isBlank(ws: SavedWorkspace, template: ReturnType<(typeof generators)[keyof typeof generators]>) {
  if (!ws.localOnly || ws.note || ws.status === "locked" || ws.run || ws.patchCount || hasTabDraft(ws.id) ||
      ws.title !== template.title || ws.code !== template.code) return false;
  const entries = Object.entries(template.initialState);
  return entries.length === Object.keys(ws.state).length &&
    entries.every(([key, value]) => JSON.stringify(ws.state[key]) === JSON.stringify(value));
}

export function useStudioHome(session: ReturnType<typeof useFormaSession>, lang: ContextLang) {
  const { workspaces } = session;

  function create(id: EverydayTool | StarterToolId) {
    if (id === "quotes") return;
    if (isStarterToolId(id)) {
      const tpl = buildStarterTool(id, lang);
      session.openLocalSurface({ scenarioId: tpl.scenarioId, code: tpl.code, title: tpl.title, state: tpl.initialState, localOnly: false });
      return;
    }
    const template = generators[id](lang);
    const blank = workspaces.find(ws => isBlank(ws, template));
    if (blank) return session.selectWorkspace(blank.id);
    const { code, title, initialState } = template;
    session.openLocalSurface({ scenarioId: id === "project" ? "manual-project" : id, code, title, state: initialState, localOnly: true });
  }

  return { create };
}
