import { acceptFactSelection } from "@/context/sources/factSelection";
import { listWorkspaceFacts, localTablePoint, type WorkspaceFact } from "@/context/sources/visibleFacts";
import type { ContextLang } from "@/context/types";
import { pickupValue } from "@/engine/pickupValue";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { sameContent } from "@/hooks/sessionMatch";
import type { FieldView } from "./fieldDesk";

export interface PickupTarget {field:FieldView; recipient:SavedWorkspace}
export interface PickupCheck {
  current?:FieldView; source?:SavedWorkspace; recipient?:SavedWorkspace;
  stored:readonly SavedWorkspace[] | null; lang:ContextLang;
}

/** Allow a deliberately chosen cell from an edited table for a local transfer,
 * not arbitrary private controls or additional excerpts in an AI request. */
export function localChoices(space:SavedWorkspace,lang:ContextLang) {
  if (!space.code || space.run) return [];
  const items=listWorkspaceFacts(space,lang);
  const point=localTablePoint(space);
  return point && !items.some(fact=>fact.key===point.key) ? [point,...items] : items;
}

export function prepareForField(field:FieldView,fact:WorkspaceFact,lang:ContextLang): {value:string}|{problem:string} {
  const fr=lang==="fr";
  if (field.measurement) {
    const applied=field.measurement.project(fact.value);
    if (applied.ok) return {value:applied.display};
    const problems={
      same:fr?"Valeur déjà présente":"Already entered",
      bounds:fr?"Hors des limites":"Out of bounds",
      step:fr?"Valeur entre deux graduations":"Between increments",
      rounded:fr?"Arrondi nécessaire":"Would require rounding",
      stale:fr?"Le réglage a changé":"Setting changed",
      unclear:fr?"Format à préciser":"Check the format",
      incompatible:fr?"Unité incompatible":"Incompatible unit",
    };
    return {problem:problems[applied.reason]};
  }
  const result=pickupValue(fact.value,field.value,lang);
  if (!result.ok) {
    if (result.reason==="same") return {problem:fr ? "Valeur déjà présente" : "Already entered"};
    return {problem:result.reason==="unclear" ? fr ? "Format à préciser" : "Check the format"
      : fr ? "Format incompatible" : "Incompatible format"};
  }
  const value=result.value;
  if (value.length>480 || field.accept?.(value)===false) return {problem:fr ? "Valeur non valide" : "Invalid value"};
  return {value};
}

export function savedPair(source:SavedWorkspace,recipient:SavedWorkspace,stored:PickupCheck["stored"]) {
  if (!stored || source.id===recipient.id || source.run || recipient.run || recipient.status==="locked") return false;
  return [source,recipient].every(item=>{
    const matches=stored.filter(entry=>entry.id===item.id);
    return matches.length===1 && sameContent(item,matches[0]);
  });
}

/** One local destination: text goes to a draft; a live measure uses its guarded
 * transaction. Neither sends a request, changes the source nor creates a space. */
export function takeValue(target:PickupTarget,selected:readonly WorkspaceFact[],check:PickupCheck) {
  const {source,recipient,current,stored,lang}=check;
  if (selected.length!==1 || !source || !recipient || !current || target.field!==current ||
    current.id!==recipient.id || !sameContent(target.recipient,recipient) ||
    !savedPair(source,recipient,stored) || !current.current()) return false;
  const fact=acceptFactSelection(localChoices(source,lang),selected)?.[0];
  if (!fact) return false;
  const next=prepareForField(current,fact,lang);
  if (!("value" in next)) return false;
  if (current.measurement) {
    const exact=current.measurement.project(fact.value);
    if (!exact.ok || exact.display!==next.value || !current.measurement.commit(exact.value)) return false;
    current.put(String(exact.value));
  } else current.put(next.value);
  current.focus();
  return true;
}
