import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { observePins, pinnedInstrument } from "@/components/studio/pinnedInstrument";
import { workspaceInk } from "@/openui/workspaceInk";
import type { ContextLang } from "@/context/types";
import type { WorkspaceBarItem } from "@/components/WorkspaceBar";
import { previewOf, type EverydayTool, type HomePreview } from "@/engine/homePreview";
import { isPrivateWorkspace, type SavedWorkspace } from "@/engine/workspaceStore";
import { hasRenderableSurface } from "@/engine/transport";
import { localStatus } from "@/engine/storageStatus";
import { ledgerView } from "@/ledger/model";
import { hasTabDraft, tabViewRevision, watchTabDrafts } from "@/engine/tabDraft";
import { buildEmptyDay } from "@/day/program";
import { buildEmptyLedger } from "@/ledger/program";
import { buildEmptyProject } from "@/plan/manualProject";
import { buildStarterTool, isStarterToolId, type StarterToolId } from "@/engine/starterTools";
import { useLocalDate } from "@/day/useLocalDate";
import type { HomeAction } from "./sessionHomeDay";
import type { useFormaSession } from "./useFormaSession";

const BESPOKE_THUMB_PATTERN = /\b(?:MonthlyLedger|DayPlanner|ProjectPlan|QuoteDecision|PlaceBoard|SpatialBoard|ReviewDeck|MediaBoard)\s*\(/;

function supportsLiveSurfaceThumb(code: string): boolean {
  return hasRenderableSurface(code) && !BESPOKE_THUMB_PATTERN.test(code);
}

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
  const today = useLocalDate();
  const pinStamp = useSyncExternalStore(observePins, () => showHome
    ? JSON.stringify(workspaces.map(ws => pinnedInstrument(ws.id))) : "", () => "");
  const viewStamp = useSyncExternalStore(watchTabDrafts, () => showHome
    ? JSON.stringify(workspaces.map(ws=>tabViewRevision(ws.id,"table-sort"))) : "", () => "");
  const cache = useRef(new WeakMap<SavedWorkspace, { stamp: string; card: HomePreview }>());
  // A quick adjustment must never move its own target under the pointer.
  // Sort again on the next visit, or when a new workspace appears.
  const positions = useRef(new Map<string,number>());
  const lastChange = useRef<SavedWorkspace | undefined>(undefined);
  useLayoutEffect(() => { if (!showHome) lastChange.current=undefined; }, [showHome]);
  const previews = useMemo(() => {
    if (!showHome) return [];
    const byId = new Map(items.map(item => [item.id, item]));
    // Prefer real work over sample runs; a recently edited tool stays within reach after reload.
    const order = positions.current;
    const stable = workspaces.every(ws => order.has(ws.id));
    const sorted = [...workspaces].sort((a, b) => stable ? order.get(a.id)! - order.get(b.id)!
      : Number(personal(b)) - Number(personal(a)) || b.updatedAt - a.updatedAt);
    return sorted.map(ws => {
      const run = byId.get(ws.id)?.run;
      if (run?.phase === "streaming" || ws.run) return { id: ws.id, title: ws.title, updatedAt: ws.updatedAt, run };
      const pin = pinnedInstrument(ws.id);
      const stamp = lang + today + ":" + pin + ":" + tabViewRevision(ws.id,"table-sort");
      const entry = cache.current.get(ws);
      const card = entry?.stamp === stamp ? entry.card : previewOf(ws, lang, new Date(), pin);
      cache.current.set(ws, { card, stamp });
      let finalCard = card;
      if (card.kind === "ledger") {
        const ledger = ledgerView(ws.state);
        const flatCurve = finalCard.chart?.type === "curve" && finalCard.chart.data.every((n) => n === 0);
        if (!finalCard.chart || flatCurve) {
          const positive = ledger?.groups.filter((g) => g.net > 0) ?? [];
          const ledgerChart: HomePreview["chart"] = positive.length >= 2
            ? { type: "stacked", slices: positive.slice(0, 5).map((g) => ({ label: g.category, value: g.net })) }
            : ledger && ledger.groups.some((g) => g.net !== 0)
              ? { type: "amounts", values: ledger.groups.slice(0, 6).map((g) => g.net) }
              : { type: "wireframe", hasKpi: true, hasCurve: false, hasBars: true, controls: ledger && ledger.budget >= 0 ? 1 : 0 };
          finalCard = { ...card, chart: ledgerChart };
        }
      }
      const editable = (!run || run.phase === "done") && !finalCard.locked;
      const commit=(action:HomeAction) => {
        if (!session.homeActions.commit(ws,action)) return false;
        lastChange.current=session.currentWorkspace(ws.id);
        return true;
      };
      const {dayEdit, reviewTarget}=finalCard;
      const onDayChange = dayEdit && editable ? (value:number) => commit({kind:"day",field:dayEdit.field,value}) : undefined;
      const onReview = reviewTarget && editable ? (known:boolean) => commit({kind:"review",target:reviewTarget,known}) : undefined;
      const onUndoHome = editable && lastChange.current===ws ? () => {
        if (!session.homeActions.undo(ws)) return false;
        lastChange.current=undefined; return true;
      } : undefined;
      return { ...finalCard, onDayChange, onReview, onUndoHome, ink: workspaceInk(ws), updatedAt: ws.updatedAt, run, failed: localStatus(ws.id) === "failed",
        ...(supportsLiveSurfaceThumb(ws.code) ? { snapshot: { code: ws.code, state: ws.state } } : {}),
        ...(hasTabDraft(ws.id) ? { recovering:true, secondary: lang === "fr" ? "Reprendre le brouillon" : "Resume draft" } : {}) };
    });
  }, [showHome, workspaces, lang, today, items, pinStamp, viewStamp, session.homeActions]);

  useLayoutEffect(() => {
    positions.current = new Map(previews.map((card,index) => [card.id,index]));
  }, [previews]);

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

  /** Move an unfinished day from the morning header; the card's own Undo then restores it. */
  function carry(workspaceId: string): boolean {
    const ws = session.currentWorkspace(workspaceId);
    if (!ws || !session.homeActions.commit(ws, { kind: "carry" })) return false;
    lastChange.current = session.currentWorkspace(ws.id);
    return true;
  }

  /** The same home undo path as a miniature edit, reachable from the open loops. */
  function undoHome(workspaceId: string): boolean {
    const ws = session.currentWorkspace(workspaceId);
    if (!ws || !session.homeActions.undo(ws)) return false;
    lastChange.current = undefined;
    return true;
  }
  return { previews, create, carry, undoHome };
}
