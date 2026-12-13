import type { ContextLang, LocalSource, SourceExcerpt } from "@/context/types";
import { acceptFactSelection, factChanges, snapshotFacts } from "@/context/sources/factSelection";
import { listWorkspaceFacts, type WorkspaceFact } from "@/context/sources/visibleFacts";
import { composerDrafts, withoutAt } from "@/engine/composerDrafts";
import { reviewFacts, refreshFact, undoFact, type FactReview } from "@/context/sources/factReview";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import type { useFormaSession } from "./useFormaSession";

type Session=Pick<ReturnType<typeof useFormaSession>,"currentWorkspace"|"registry"|"notify">;
type Options = {session:Session;activeWsId:string;lang:ContextLang;revision:(id:string)=>number|undefined;
  isCurrent:()=>boolean; close:()=>void; attach:(source:LocalSource,excerpts:SourceExcerpt[])=>boolean};


function readable(session:Session,id:string) {
  const space=session.currentWorkspace(id);
  if (!space?.code || space.run || session.registry.get(id)?.phase==="streaming") return;
  return space;
}

export function workspaceChoices({session,activeWsId,lang,isCurrent,close,revision,attach}:Options) {
  function getMentionFacts(id:string) {
    const target=isCurrent() && id!==activeWsId && readable(session,id);
    return target ? listWorkspaceFacts(target,lang) : [];
  }
  function onSelectMention(id:string,chosen:readonly WorkspaceFact[]) {
    if (!isCurrent() || !id || id===activeWsId) return false;
    const target=readable(session,id);
    const accepted=target && acceptFactSelection(listWorkspaceFacts(target,lang),chosen);
    if (!target || !accepted) {
      session.notify(lang==="fr" ? "Ces données ont changé. Choisis-les à nouveau." : "These values changed. Select them again.");
      return false;
    }
    const {source,excerpts}=snapshotFacts(activeWsId||"draft",target,revision(id)??target.patchCount,accepted,lang);
    if (!attach(source,excerpts)) return false;
    if (activeWsId) {
      const prompt=composerDrafts.correction(activeWsId).text;
      composerDrafts.setCorrection(activeWsId,withoutAt(prompt));
    }
    close();
    return true;
  }
  function replaceDraftFact(source:LocalSource,selection:FactReview,sources:LocalSource[],excerpts:SourceExcerpt[],undo=false) {
    const id=source.referencedWorkspaceId;
    const space=id && !activeWsId && isCurrent() && readable(session,id);
    const own=excerpts.filter(item=>item.sourceId===source.id);
    const snapshot={source,excerpts:own};
    const next=id && !activeWsId && isCurrent() && sources.includes(source) && source.ownerWorkspaceId==="draft" &&
      (undo ? undoFact(snapshot,selection) : space && refreshFact(snapshot,{...space,contextRevision:revision(id)},selection));
    if (!next) {
      session.notify(lang==="fr" ? "Rouvre la valeur avant de la reprendre." : "Open the value again before using it.");
      return {sources,excerpts};
    }
    const revised=new Map(next.excerpts.map(item=>[item.id,item]));
    return {sources:sources.map(src=>src===source ? next.source : src),
      excerpts:excerpts.map(item=>item.sourceId===source.id ? revised.get(item.id)??item : item)};
  }
  return {getMentionFacts,onSelectMention,replaceDraftFact};
}

export interface DraftReview { facts:readonly FactReview[]; apply:(decision:FactReview,undo?:boolean)=>void }

export function reviewDraftValues(sources:readonly LocalSource[],excerpts:readonly SourceExcerpt[],spaces:readonly SavedWorkspace[]) {
  const bySource = new Map<string,FactReview[]>();
  for (const source of sources) {
    if (source.ownerWorkspaceId!=="draft" || source.kind!=="workspace" || !source.referencedWorkspaceId) continue;
    const target=spaces.find(item=>item.id===source.referencedWorkspaceId);
    const facts=reviewFacts({source,excerpts:excerpts.filter(item=>item.sourceId===source.id)},target);
    if (facts.length) bySource.set(source.id,facts);
  }
  return bySource;
}

export function changesFromWorkspace(session:Session,source:LocalSource,excerpts:readonly SourceExcerpt[],lang:ContextLang) {
  if (!source.referencedWorkspaceId) return;
  const anchor=excerpts.find(ex=>ex.sourceId===source.id)?.anchor;
  if (anchor?.kind!=="workspace" || !anchor.factKey) return;
  const target=readable(session,source.referencedWorkspaceId);
  const visible=target ? listWorkspaceFacts(target,anchor.lang??lang) : [];
  return factChanges(source,excerpts,visible);
}
