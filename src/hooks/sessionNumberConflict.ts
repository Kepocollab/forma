import type { SavedWorkspace } from "@/engine/workspaceStore";
import { prepareNumericPickup, readNumericReceipt, type NumericReceipt } from "@/openui/components/interactive/numericReceipt";
import { resolveLocalUpdate } from "./sessionLocalEdit";
import { sameContent } from "./sessionMatch";

export type NumberReview=Readonly<{ incoming:number; mine:number }>;
type Proof={ active:string; incoming:string; receipt:NumericReceipt };
const proofs=new WeakMap<NumberReview,Proof>();

function findOnly(disk:readonly SavedWorkspace[]|null,id:string) {
  const matches=disk?.filter(item=>item.id===id);
  return matches?.length===1 ? matches[0] : undefined;
}

/** Only an isolated change on the same field can be reconciled in place.
 * The dialog gets two numbers, never the rest of the other tab's data. */
export function inspectNumber(current:SavedWorkspace|undefined,disk:readonly SavedWorkspace[]|null,
  receipt:NumericReceipt,text:string):NumberReview|undefined {
  if (!current || current.run || current.status==="locked" || text.length>60 || !/^[+-]?\d+(?:\.\d+)?$/u.test(text)) return;
  const peer=findOnly(disk,current.id);
  if (!peer || peer.ink!==current.ink || !sameContent(current,{...peer,state:current.state})) return;
  const candidate=prepareNumericPickup(current.code,current.state,receipt,text+" "+receipt.unit,"en");
  if (!candidate.ok || candidate.converted || !Object.is(Number(text),candidate.value)) return;
  const live=readNumericReceipt(peer.code,peer.state,receipt.statementId);
  if (!live || live.field!==receipt.field || live.before===receipt.before || live.before===candidate.value) return;
  const others=(state:SavedWorkspace["state"])=>JSON.stringify(Object.entries(state).filter(([key])=>key!==live.field));
  if (others(peer.state)!==others(current.state)) return;
  const review=Object.freeze({incoming:live.before,mine:candidate.value});
  proofs.set(review,{active:JSON.stringify(current),incoming:JSON.stringify(peer),receipt:live});
  return review;
}

/** Check the actual disk just before writing; even a newer timestamp voids approval. */
export function resolveNumber(review:NumberReview,current:SavedWorkspace|undefined,disk:readonly SavedWorkspace[]|null) {
  const proof=proofs.get(review);
  if (!current || !proof || JSON.stringify(current)!==proof.active) return;
  const previous=findOnly(disk,current.id);
  if (!previous || JSON.stringify(previous)!==proof.incoming) return;
  const {id,code,state}=previous;
  const resolved=resolveLocalUpdate({
    editorTarget:{id,code,numeric:proof.receipt},stateChanges:{[proof.receipt.field]:review.mine},
  },previous,code,state,false);
  if (!resolved || !Number.isSafeInteger(previous.patchCount+1) || !Number.isSafeInteger(previous.updatedAt+1)) return;
  const workspace:SavedWorkspace={
    ...previous,state:resolved.nextState,localOnly:true,patchCount:previous.patchCount+1,
    updatedAt:Math.max(Date.now(),previous.updatedAt+1),
  };
  return {previous,workspace};
}
