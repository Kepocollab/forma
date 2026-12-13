import { concealedNote, containsAction, references } from "@/engine/referenceAction";
import type { ApprovedDestination, LiveStatus, ReviewedRoute } from "@/engine/types";
import { readReviewedRoute, variantDestination } from "@/engine/liveShared";
import { readRefineProgram } from "@/engine/refineLists";
import { isPrivateWorkspace, type SavedWorkspace } from "@/engine/workspaceStore";

export type Purpose = "edit" | "add" | "new";
export type Consent =
  | { kind:"edit"; instruction:string; route:ReviewedRoute; program:string }
  | { kind:"add" | "new"; instruction:string; route:ApprovedDestination };
export type Review = {
  id:string; code:string; patchCount:number; status:LiveStatus;
  purpose:Purpose; text:string; program?:string; fromControl:boolean;
};

export const readableInstruction = (text:string) => /[^\s\p{Default_Ignorable_Code_Point}]/u.test(text) &&
  text.length<=4000 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\p{Cs}\p{Bidi_Control}]/u.test(text);

export function editDestination(status:LiveStatus) {
  return status.supportsApprovedEdit===true && status.available ? readReviewedRoute(status.reviewedRoute,status) : undefined;
}

/** Only follow declarations from the visible root. Do not walk behind a
 * button: even an indirect action may include a message or a private value. */
function originalVersion(code:string) {
  if (!code.trim() || code.length>8000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\p{Cs}\p{Bidi_Control}]/u.test(code)) return;
  try {
    const tree=readRefineProgram(code);
    if (!tree.has("root")) return;
    const selected=new Map<string,string>();
    const reachable=new Set(["root"]);
    // Actions may use just one property of an object also used by a title.
    // Projecting that title must never serialize the other properties.
    const reserved=new Set<string>();
    for (const entry of tree.values()) {
      if (containsAction(entry)) references(entry.node).forEach(id=>reserved.add(id));
    }
    for (const id of reserved) {
      const linked=tree.get(id);
      if (linked) references(linked.node).forEach(child=>reserved.add(child));
    }
    for (const id of reachable) {
      const entry=tree.get(id);
      if (!entry) continue;
      if (containsAction(entry)) {
        if (id==="root" || !/^[\w$]+$/u.test(id)) return;
        selected.set(id,id+" = null");
      } else {
        if (reserved.has(id) || concealedNote(entry.node)) return;
        selected.set(id,entry.source);
        references(entry.node).forEach(name=>reachable.add(name));
      }
    }
    return [...tree.keys()].flatMap(id=>selected.get(id) ?? []).join("\n");
  } catch { return; }
}

/** A fresh local match may supply the exact base to show once. The match alone
 * never authorizes transmission or a later version. */
export class ChangeDesk {
  private readonly originals=new Map<string,{code:string;status:LiveStatus}>();
  private active?:Review;
  received(id:string,code:string,status:LiveStatus) {
    if (editDestination(status)) this.originals.set(id,{code,status});
    else this.forget(id);
  }
  forget(id:string) {
    this.originals.delete(id);
    if (this.active?.id===id) this.active=undefined;
  }
  review(owner:SavedWorkspace,status:LiveStatus,text:string,purpose:Purpose,fromControl=false):Review {
    const known=this.originals.get(owner.id);
    const eligible=purpose!=="new" && owner.viaAi && !isPrivateWorkspace(owner) && known?.status===status && known.code===owner.code;
    return this.active={ id:owner.id,code:owner.code,patchCount:owner.patchCount,status,text,purpose,fromControl,
      program:eligible ? originalVersion(known.code) : undefined };
  }
  cancel(review:Review) {
    if (this.active===review) this.active=undefined;
  }
  approve(review:Review,owner:SavedWorkspace,status:LiveStatus,instruction:string,kind:Purpose):Consent|undefined {
    if (this.active!==review || review.id!==owner.id || owner.status==="locked" || review.code!==owner.code ||
        review.patchCount!==owner.patchCount || review.status!==status || !readableInstruction(instruction)) return;
    if (kind==="edit") {
      const route=editDestination(status);
      const known=this.originals.get(owner.id);
      if (!route || isPrivateWorkspace(owner) || !owner.viaAi || !review.program || known?.status!==status ||
          known.code!==owner.code || review.program!==originalVersion(known.code)) return;
      this.cancel(review);
      return {kind,instruction,route,program:review.program};
    }
    const route=variantDestination(status);
    if (!route) return;
    this.cancel(review);
    return {kind,route,instruction};
  }
}
