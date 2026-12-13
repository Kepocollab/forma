import type { SavedWorkspace } from "@/engine/workspaceStore";
import type { ContextLang, LocalSource, SourceExcerpt } from "../types";
import type { WorkspaceFact } from "./visibleFacts";
import { createWorkspaceMentionSource } from "./workspaceMention";

/** Confirm the same rows and text the person saw. Never fall back to "all" or
 * accept a newly selected input with a reused title. */
export function acceptFactSelection(available:readonly WorkspaceFact[],chosen:readonly WorkspaceFact[]) {
  if (!chosen.length || chosen.length>available.length) return;
  const byKey=new Map(available.map(item=>[item.key,item]));
  if (byKey.size!==available.length) return;
  const checked:WorkspaceFact[]=[];
  for (const item of chosen) {
    const fact=byKey.get(item.key);
    if (!fact || item.label!==fact.label || item.value!==fact.value || item.hint!==fact.hint || item.reviewKey!==fact.reviewKey) return;
    if (!fact.label.trim() || !fact.value.trim() || !/^[a-f0-9]{16}$/u.test(fact.key)) return;
    byKey.delete(item.key);
    checked.push(fact);
  }
  return checked;
}

export function snapshotFacts(owner:string,ws:SavedWorkspace,revision:number,facts:readonly WorkspaceFact[],lang:ContextLang) {
  return createWorkspaceMentionSource({
    ownerWorkspaceId:owner,targetWorkspace:ws,targetRevision:revision,
    selectedFields:facts.map(({key,label,value,reviewKey})=>({field:label,value,factKey:reviewKey??key,lang})),
  });
}

export type FactChange = {previous:SourceExcerpt;current?:WorkspaceFact};

/** When provenance survives, compare only the selected facts, not the revision
 * of an unrelated note. Older workspace snapshots keep the revision warning. */
export function factChanges(source:LocalSource,excerpts:readonly SourceExcerpt[],available:readonly WorkspaceFact[]) {
  if (source.kind!=="workspace" || source.availability!=="ready" || !source.referencedWorkspaceId) return;
  const own=excerpts.filter(item=>item.sourceId===source.id);
  if (!own.length) return;
  const changes:FactChange[]=[];
  const byKey=new Map(available.map(item=>[item.reviewKey??item.key,item]));
  for (const previous of own) {
    const at=previous.anchor;
    if (at?.kind!=="workspace" || !at.factKey || at.workspaceId!==source.referencedWorkspaceId) return;
    const current=available.length===byKey.size ? byKey.get(at.factKey) : undefined;
    if (!current || current.label!==at.field) changes.push({previous});
    else if (previous.text!==current.label+": "+current.value) changes.push({previous,current});
  }
  return changes;
}
