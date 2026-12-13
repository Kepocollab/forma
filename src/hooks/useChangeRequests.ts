import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { WorkspaceContextRecord } from "@/context/types";
import { clearOrigin, freshContext } from "@/engine/originKey";
import { recognizeOriginal, rememberOriginal, type OriginalMatch } from "@/engine/originReceipt";
import { composerDrafts, watchCorrection } from "@/engine/composerDrafts";
import { LiveStreamError, variantDestination } from "@/engine/liveShared";
import type { LiveStatus, ReviewedRoute } from "@/engine/types";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import type { RunRegistry } from "./runRegistry";
import type { RunSurfaceOptions } from "./sessionHelpers";
import { ChangeDesk, editDestination, type Consent, type Purpose, type Review } from "./sessionChange";

export type Accepted = Pick<Review,"id"|"code"|"patchCount"> & {
  consent:Consent; unchanged:()=>boolean; carry?:(nextCode:string,save:()=>void)=>void;
};
export interface EditBridge {
  creation?:ReviewedRoute;
  received:(id:string,code:string)=>void;
  forget:(id:string)=>void;
  prepare:(owner:SavedWorkspace,text:string,purpose:Purpose,fromControl?:boolean)=>void;
}

export function changeProblem(error:unknown,code:string) {
  const fr=/"fr"/u.test(code) || globalThis.navigator?.language?.startsWith("fr");
  if (error==="changed") return fr ? "L’espace a changé. Vérifie la demande." : "The space changed. Review the request.";
  if (error instanceof LiveStreamError) {
    if (error.info.status===429 || error.info.type==="rate_limited") return fr ?
      "Limite de l’IA atteinte. Réessaie plus tard." : "AI limit reached. Try again later.";
    if (error.info.type==="reviewed_route_changed") return fr ?
      "La connexion IA a changé. Vérifie la destination." : "AI connection changed. Check the destination.";
  }
  return fr ? "Modification impossible sans risque. Ton espace est intact." : "Couldn’t apply this change safely. Your space is intact.";
}

type Options = {
  current:()=>SavedWorkspace|undefined; activeId:string; showHome:boolean; status:LiveStatus; live:boolean;
  registry:RunRegistry; notify:(message:string)=>void;
  flush:()=>void;
  patch:(id:string,label:string,instruction:string,local:false,accepted:Accepted)=>Promise<void>;
  start:(opts:RunSurfaceOptions)=>Promise<void>;
};

export function useChangeRequests({current,activeId,showHome,status,live,registry,notify,flush,patch,start}:Options) {
  const [desk]=useState(()=>new ChangeDesk());
  const [review,setReview]=useState<Review>();
  const epoch=useRef(0);
  const context=useRef<((id:string)=>WorkspaceContextRecord|undefined)|null>(null);
  const pending=useRef(new Map<string,Promise<void>>());
  const witness=useRef<{review:Review;match:OriginalMatch;context:WorkspaceContextRecord}|null>(null);
  const candidate=live && status.supportsCreationRevision===true ? editDestination(status) : undefined;
  const creation=candidate?.source==="env" ? candidate : undefined;

  function track(id:string,job:Promise<void>) {
    const jobs=pending.current;
    jobs.set(id,job);
    void job.finally(()=>{if (jobs.get(id)===job) jobs.delete(id);});
  }

  function cancel() {
    epoch.current++;
    if (review) desk.cancel(review);
    witness.current=null;
    setReview(undefined);
  }
  useLayoutEffect(()=>{
    epoch.current++;
    return ()=>{epoch.current++;};
  },[activeId,showHome,status,live]);
  useEffect(()=>{
    if (review && (showHome || review.id!==activeId)) { desk.cancel(review); setReview(undefined); }
  },[activeId,showHome,review,desk]);

  function prepare(owner:SavedWorkspace,text:string,purpose:Purpose,fromControl=false) {
    const {id,code,patchCount}=owner;
    if (!text.trim() || owner.status==="locked" || registry.get(id)?.phase==="streaming") return;
    if (!live || !variantDestination(status)) {
      notify(globalThis.navigator?.language?.startsWith("fr") ? "Destination IA non vérifiable. Rien n’a été envoyé."
        : "Cannot verify the AI destination. Nothing sent.");
      return;
    }
    const ticket=++epoch.current;
    const source=context.current?.(id);
    const present=(match?:OriginalMatch)=>{
      const latest=current();
      if (ticket!==epoch.current || latest?.id!==id || latest.code!==code || latest.patchCount!==patchCount ||
          latest.status==="locked" || registry.get(id)?.phase==="streaming") return;
      desk.forget(id);
      const valid=match && source && source===context.current?.(id) && freshContext(id,source) && match.current();
      if (valid) desk.received(id,code,status);
      const next=desk.review(latest,status,text,purpose,fromControl);
      witness.current=valid ? {review:next,match,context:source} : null;
      setReview(next);
    };
    if (purpose==="new" || !creation || !freshContext(id,source)) return present();
    void Promise.resolve(pending.current.get(id)).then(()=>recognizeOriginal(owner,creation)).then(present,()=>present());
  }
  function propose(text:string,purpose:Purpose) {
    const owner=current();
    if (owner) prepare(owner,text,purpose,true);
  }
  async function accept(text:string,purpose:Purpose) {
    if (!review || !live || showHome) return false;
    const ticket=++epoch.current;
    const proof=witness.current;
    const unchanged=()=>ticket===epoch.current && (purpose!=="edit" || !!proof && proof.review===review &&
      proof.context===context.current?.(review.id) && freshContext(review.id,proof.context) && proof.match.current());
    if (!unchanged() || purpose==="edit" && !await proof?.match.confirm() || !unchanged()) return false;
    flush();
    const owner=current();
    if (!owner || !unchanged() || registry.get(owner.id)?.phase==="streaming") return false;
    const consent=desk.approve(review,owner,status,text,purpose);
    if (!consent) return false;
    setReview(undefined);
    if (consent.kind==="new") {
      void start({prompt:text,pushHistory:false,localOnly:true,approvedVariant:consent.route,submittedHomePrompt:null});
      return true;
    }
    const id=owner.id;
    const draft=composerDrafts.correction(id);
    const previous=registry.get(id)?.requestId;
    const key=consent.kind==="add"?"extend-here":"refine-in-place";
    const carry=consent.kind==="edit" && proof ? (nextCode:string,save:()=>void)=>{
      const job=proof.match.carry(nextCode,save);
      desk.forget(id);
      if (job) track(id,job);
    } : undefined;
    void patch(key,text.slice(0,48),text,false,{id,code:review.code,patchCount:review.patchCount,consent,unchanged,carry});
    const run=registry.get(id);
    if (!review.fromControl && run && run.requestId!==previous && draft.text.trim()===review.text.trim()) {
      watchCorrection(registry,composerDrafts,id,draft,run);
    }
    return !!run && run.requestId!==previous;
  }
  const bridge:EditBridge={
    creation,prepare,
    received:(id,code)=>{
      if (!creation) return;
      track(id,rememberOriginal(id,code,creation));
    },
    forget:id=>{desk.forget(id);clearOrigin(id);},
  };
  return {review:review?.id===activeId && !showHome ? review : undefined, cancel, accept, propose, bridge,
    bindContext:(read:(id:string)=>WorkspaceContextRecord|undefined)=>{context.current=read;},
  };
}
