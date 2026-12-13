import type { NumberTransfer } from "@/openui/hostContext";
import { LiveStreamError, readReviewedRoute } from "@/engine/liveShared";
import type { LiveStatus } from "@/engine/types";
import { singleConversion } from "@/engine/measuredText";
import { suggestFieldText } from "@/engine/fieldSuggestion";

export type FieldOwner = { id:string; status:LiveStatus; code:string; patchCount:number; writable:boolean; localEdit?:boolean; peerChanged?:boolean };
export type FieldAnchor = { slot:string; stamp:string };
export type FieldDraft = FieldAnchor & { values:string[]; index:number };
type StoredDraft = Pick<FieldOwner,"code"|"patchCount"> & { draft:FieldDraft; dirty:boolean };
const same = (a:FieldAnchor,b:FieldAnchor) => a.slot===b.slot && a.stamp===b.stamp;
export type FieldView = {
  draft?:FieldDraft; baseline?:readonly string[]; measurement?:NumberTransfer;
  id:string; address:string; name:string; place:string; value:string;
  rail?:HTMLElement | null; seat?:HTMLElement | null;
  current:()=>boolean; accept?:(value:string)=>boolean; put:(value:string)=>void; focus:()=>void;
};
export type FieldSlip = Pick<FieldView,"address"|"name"|"place"|"value"> & {
  owner:FieldOwner; anchor?:FieldAnchor; phase:"compose"|"waiting"|"preview"|"error";
  instruction?:string; result?:string; problem?:string;
};
export const oneLine = (value:string) => !!value.trim() && value.length<=480 && !/[\u0000-\u001f\u007f-\u009f]/u.test(value);
export const available = (owner:FieldOwner) => owner.writable && owner.status.supportsApprovedField===true && !!readReviewedRoute(owner.status.reviewedRoute,owner.status);

/** A ticket names a local field, not a visible label or a line number. The
 * service only sees the explicit instruction and value, never this ticket.
 * Pending tickets outlive workspace navigation, but not deletion or reload. */
export class FieldDesk {
  // Kept outside every ticket and request: neighbouring inputs never leave RAM.
  private drafts=new Map<string,Map<string,StoredDraft>>();
  private slips=new Map<string,FieldSlip>();
  private pending=new Map<string,AbortController>();
  private field:FieldView|undefined;
  private numbers=new Map<symbol,string>();
  private revision=0;
  private readonly listeners=new Set<()=>void>();
  constructor(private readonly request:typeof suggestFieldText=suggestFieldText) {}

  subscribe=(listener:()=>void) => { this.listeners.add(listener); return ()=>{this.listeners.delete(listener);}; };
  version=()=>this.revision;
  private changed() { this.revision++; this.listeners.forEach(listener=>listener()); }
  get(id:string) { return this.slips.get(id); }
  get target() { return this.field; }
  // A native number stays in its input. Track only its owner while dirty.
  holdNumber(id:string) {
    const key=Symbol();
    this.numbers.set(key,id);
    this.changed();
    return ()=>{ if (this.numbers.delete(key)) this.changed(); };
  }
  isolatedNumber(id:string) {
    if (this.slips.has(id)) return false;
    for (const item of this.drafts.get(id)?.values() ?? []) if (item.dirty) return false;
    return Array.from(this.numbers.values()).filter(owner=>owner===id).length===1;
  }
  dirtyEditor(id:string) {
    for (const owner of this.numbers.values()) if (owner===id) return true;
    for (const item of this.drafts.get(id)?.values() ?? []) if (item.dirty) return true;
    return false;
  }
  unsaved(id?:string) {
    if (!id) {
      if (this.numbers.size) return true;
      for (const key of this.slips.keys()) if (this.unsaved(key)) return true;
      for (const key of this.drafts.keys()) if (this.unsaved(key)) return true;
      return false;
    }
    return !!this.slips.get(id)?.instruction?.trim() || this.dirtyEditor(id);
  }
  private store(owner:FieldOwner,draft:FieldDraft,dirty:boolean) {
    const pieces=this.drafts.get(owner.id) ?? new Map<string,StoredDraft>();
    pieces.set(draft.slot,{draft,dirty,code:owner.code,patchCount:owner.patchCount});
    this.drafts.set(owner.id,pieces);
  }
  claim(field:FieldView,owner?:FieldOwner) {
    const {draft,baseline,id}=field;
    if (draft) {
      const stored=this.drafts.get(id)?.get(draft.slot);
      const changed=baseline && draft.values.some((v,i)=>v!==baseline[i]);
      const open=this.get(id)?.anchor;
      if (stored && same(stored.draft,draft)) {
        stored.draft={ ...draft, index:open && same(open,draft) ? stored.draft.index : draft.index };
        if (changed!==undefined) stored.dirty=changed;
      } else if (changed && owner?.id===id && (owner.writable || owner.localEdit)) this.store(owner,draft,true);
    }
    this.field=field;
    this.changed();
  }

  resume(owner:FieldOwner,anchor:FieldAnchor) {
    const stored=this.drafts.get(owner.id)?.get(anchor.slot);
    if ((!owner.writable && !owner.localEdit) || !stored || owner.code!==stored.code || owner.patchCount!==stored.patchCount ||
        !same(stored.draft,anchor)) return;
    return stored.draft;
  }

  discard(id:string,anchor:FieldAnchor) {
    const pieces=this.drafts.get(id);
    const stored=pieces?.get(anchor.slot);
    if (!stored || !pieces || !same(stored.draft,anchor)) return;
    pieces.delete(anchor.slot);
    if (!pieces.size) this.drafts.delete(id);
    const slip=this.get(id);
    if (slip?.anchor && same(slip.anchor,anchor)) this.close(slip);
    else this.changed();
  }
  release(field:FieldView) {
    if (field!==this.field) return;
    this.field=undefined;
    this.changed();
  }

  open(field:FieldView, owner:FieldOwner) {
    if (field.measurement || !available(owner) || field.id!==owner.id || !field.current() || !oneLine(field.value) || this.slips.has(owner.id)) return;
    const { address, name, place, value }=field;
    const {draft}=field;
    if (draft) this.store(owner,draft,this.drafts.get(owner.id)?.get(draft.slot)?.dirty ?? false);
    const anchor=draft && {slot:draft.slot,stamp:draft.stamp};
    const slip:FieldSlip={ address, name, place, value, owner, anchor, phase:"compose" };
    this.slips.set(owner.id,slip);
    this.changed();
    return slip;
  }

  matches(slip:FieldSlip,owner:FieldOwner,field?:FieldView) {
    const prior=slip.owner;
    return this.slips.get(owner.id)===slip && available(owner) && prior.id===owner.id &&
      prior.status===owner.status && prior.code===owner.code && prior.patchCount===owner.patchCount &&
      field?.id===owner.id && field.address===slip.address && field.value===slip.value && field.current();
  }

  writeInstruction(slip:FieldSlip, instruction:string) {
    if ((slip.phase!=="compose" && slip.phase!=="error") || this.get(slip.owner.id)!==slip) return;
    this.slips.set(slip.owner.id,{...slip, instruction});
    this.changed();
  }

  retarget(slip:FieldSlip, owner:FieldOwner, field:FieldView|undefined, status:LiveStatus) {
    if (slip.phase!=="error" || slip.problem!=="reviewed_route_changed" ||
        !this.matches(slip,owner,field) || !available({...owner,status}) ||
        slip.owner.status.reviewedRoute?.revision===status.reviewedRoute?.revision) return false;
    this.slips.set(owner.id,{...slip, owner:{...owner,status}, phase:"compose", problem:undefined});
    this.changed();
    return true;
  }

  async ask(slip:FieldSlip, owner:FieldOwner, field:FieldView|undefined, instruction:string) {
    if (slip.problem==="reviewed_route_changed" || slip.phase!=="compose" && slip.phase!=="error" || !this.matches(slip,owner,field) || !instruction.trim()) return;
    const route=readReviewedRoute(slip.owner.status.reviewedRoute,slip.owner.status);
    if (!route) return;
    const controller=new AbortController();
    const current:FieldSlip={ ...slip, instruction, problem:undefined, phase:"waiting" };
    this.pending.set(owner.id,controller);
    this.slips.set(owner.id,current);
    this.changed();
    let answer:FieldSlip;
    try {
      const result=await this.request({ route, value:slip.value, instruction, signal:controller.signal });
      const conversion=singleConversion(slip.value,instruction,result);
      answer=conversion==="wrong" || conversion==="unverified"
        ? { ...current, phase:"error", problem:"field_unit_"+conversion }
        : { ...current, phase:"preview", result };
    } catch (failure) {
      const problem=failure instanceof LiveStreamError
        ? failure.info.status===429 ? "rate_limited" : failure.info.type
        : "network_error";
      answer={ ...current, phase:"error", problem };
    }
    if (this.pending.get(owner.id)!==controller || this.slips.get(owner.id)!==current) return;
    this.pending.delete(owner.id);
    this.slips.set(owner.id,answer);
    this.changed();
  }

  insert(slip:FieldSlip, owner:FieldOwner, field?:FieldView) {
    if (!field || slip.phase!=="preview" || !slip.result || !this.matches(slip,owner,field) ||
        !oneLine(slip.result) || field.accept?.(slip.result)===false) return false;
    const stored=field.draft && this.drafts.get(owner.id)?.get(field.draft.slot);
    if (field.draft && stored && same(field.draft,stored.draft)) {
      const draft=stored.draft;
      stored.draft={ ...draft, values:draft.values.map((value,index)=>index===draft.index ? slip.result! : value) };
      stored.dirty=stored.draft.values.some((v,i)=>v!==field.baseline?.[i]);
    }
    this.close(slip);
    field.put(slip.result);
    field.focus();
    return true;
  }

  close(slip:FieldSlip) {
    const id=slip.owner.id;
    if (this.slips.get(id)!==slip) return;
    this.pending.get(id)?.abort();
    this.pending.delete(id);
    this.slips.delete(id);
    this.changed();
  }

  keepOwners(ids:ReadonlySet<string>) {
    const size=this.drafts.size+this.numbers.size;
    for (const [key,id] of this.numbers) if (!ids.has(id)) this.numbers.delete(key);
    for (const id of this.drafts.keys()) if (!ids.has(id)) this.drafts.delete(id);
    if (size!==this.drafts.size+this.numbers.size) this.changed();
    for (const [id,slip] of this.slips) if (!ids.has(id)) this.close(slip);
  }
}
