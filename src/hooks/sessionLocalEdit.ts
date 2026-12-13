import { parseFormaProgram } from "@/engine/openuiParser";
import { sanitizeStateSnapshot, type SavedWorkspace } from "@/engine/workspaceStore";
import { prepareNumericPickup, type NumericReceipt } from "@/openui/components/interactive/numericReceipt";
import { applyStateOverridesToCode } from "./sessionHelpers";

type State = Record<string,unknown>;
type Watch = { field:string; before:string; initial:string };
export type EditorTarget = { id:string; code:string; watch?:Watch; numeric?:NumericReceipt };
export type LocalPatch = {
  editorTarget?:EditorTarget; code?:string; title?:string; stateChanges:State;
  prevContextRevision?:number; label?:string; suppressToast?:boolean;
};

/** A successful explicit edit is already in the local mirror. The OpenUI echo
 * updates its own control and must not create a second, empty undo step. */
export function sameEditorState(state:State, current:State, code:string) {
  const keys=Object.keys(state), saved=Object.keys(current);
  if (keys.length<saved.length || saved.some(key=>!Object.hasOwn(state,key) || !Object.is(state[key],current[key]))) return false;
  if (keys.length===saved.length) return true;
  if (!saved.length) return false;
  // A pristine workspace has sparse overrides. The renderer can emit all
  // declared defaults with its first update. Suppress only those exact extras.
  try {
    const {stateDeclarations,meta}=parseFormaProgram(code);
    return !meta.incomplete && !meta.errors.length && !meta.unresolved.length &&
      keys.every(key=>Object.hasOwn(current,key) ||
        Object.hasOwn(stateDeclarations,key) && Object.is(stateDeclarations[key],state[key]));
  } catch { return false; }
}

function resolveNumericUpdate(change:LocalPatch, target:EditorTarget, code:string, state:State) {
  const numeric=target.numeric;
  if (!numeric || target.watch!==undefined || change.code!==undefined ||
      change.title!==undefined || change.prevContextRevision!==undefined) return;
  const fields=Reflect.ownKeys(change.stateChanges);
  if (fields.length!==1 || fields[0]!==numeric.field) return;
  const property=Object.getOwnPropertyDescriptor(change.stateChanges,numeric.field);
  const value:unknown=property?.value;
  if (!property?.enumerable || typeof value!=="number" || !Number.isFinite(value)) return;
  // The receipt proves the mounted field and live value again. At confirmation
  // the number is already in the field's unit, so it may not be converted or rounded.
  const verified=prepareNumericPickup(code,state,numeric,value+" "+numeric.unit,"en");
  if (!verified.ok || verified.converted || !Object.is(verified.value,value)) return;
  const nextState=sanitizeStateSnapshot({...state,...verified.stateChanges});
  if (!Object.is(nextState[numeric.field],value)) return;
  return {nextState,nextCode:code};
}

/** Rows edit literals; cards and numeric controls write one bound field.
 * Confirmed edits never serialize the rest of the user's state in code. */
export function resolveLocalUpdate(change:LocalPatch, saved:SavedWorkspace, code:string, state:State, streaming:boolean) {
  const target=change.editorTarget;
  if (target) {
    if (streaming || target.id!==saved.id || target.code!==code || saved.code!==code) return;
    if (target.numeric!==undefined) return resolveNumericUpdate(change,target,code,state);
  }
  const nextState=sanitizeStateSnapshot({...state,...change.stateChanges});
  if (!target) return { nextState, nextCode:applyStateOverridesToCode(change.code ?? code,nextState) };
  const fields=Object.keys(change.stateChanges);
  const watch=target.watch;
  if (!watch) return change.code && !fields.length ? {nextState,nextCode:change.code} : undefined;
  const {field,before,initial}=watch;
  const previous=Object.hasOwn(state,field) ? state[field] : initial;
  const next=change.stateChanges[field];
  if (change.code!==undefined || fields.length!==1 || fields[0]!==field || previous!==before ||
      typeof next!=="string" || !next || next===before || nextState[field]!==next) return;
  return {nextState,nextCode:code};
}
