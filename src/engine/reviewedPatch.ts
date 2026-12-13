import { selectReviewedEdits } from "./reviewedEdits";
import type { Consent } from "@/hooks/sessionChange";
import { changedBinding, hasGeneratedContent } from "@/hooks/sessionRunSafety";
import { appendTool } from "./appendTool";
import { hasSessionLiveKey, streamLiveOpenUi } from "./liveClient";
import { guardDestructivePatch, sanitizeOpenUiOutput, validateOpenUiProgram } from "./liveRepair";
import { LiveStreamError } from "./liveShared";
import { changedDestination, postApproved } from "./liveWire";
import { readReviewedLiteral } from "./reviewedLiteral";
import { abortError, now } from "./transport";
import type { StreamedPatch } from "./patchClient";

// The marker belongs only to this object in this run. A reconstructed
// patch, an extra tool or a local change must not extend the reference.
const reviewedResults=new WeakMap<StreamedPatch,string>();
export const isReviewedResult=(result:StreamedPatch)=>reviewedResults.get(result)===result.mergedCode;

function invalid() {
  return new LiveStreamError({type:"change_not_applied",message:"The requested change could not be applied safely."});
}

async function editReference(consent:Extract<Consent,{kind:"edit"}>,signal:AbortSignal) {
  if (hasSessionLiveKey()) throw changedDestination();
  const {program,instruction,route}=consent;
  const reply=await postApproved({program,instruction},route,signal);
  if (!reply.ok) {
    await reply.body?.cancel().catch(()=>undefined);
    if (reply.status===409) throw changedDestination();
    throw new LiveStreamError({type:reply.status===429?"rate_limited":"upstream_error",status:reply.status,message:"Edit declined."});
  }
  return sanitizeOpenUiOutput(await readReviewedLiteral(reply,signal,true));
}

/** The live state is only used below this boundary for conflict detection, never transport. */
export async function reviewedPatch(consent:Consent,currentCode:string,local:Record<string,unknown>,signal:AbortSignal):Promise<StreamedPatch> {
  const started=now();
  if (signal.aborted) throw abortError();
  if (consent.kind==="new") throw invalid();
  const {instruction}=consent;
  if (consent.kind==="add") {
    const extra=await streamLiveOpenUi({ prompt:instruction,approvedVariant:consent.route,reviewedSelection:true,
      signal,onChunk:()=>undefined });
    if (signal.aborted) throw abortError();
    const patch=appendTool(currentCode,extra.code);
    if (!patch || !hasGeneratedContent(extra.code) ||
        Object.keys(changedBinding(patch.mergedCode,patch.patchCode)).some(key=>Object.hasOwn(local,key))) throw invalid();
    return {...patch,engine:"live-gateway",durationMs:now()-started};
  }
  if (consent.kind!=="edit") throw invalid();
  const reply=await editReference(consent,signal);
  if (signal.aborted) throw abortError();
  const selected=selectReviewedEdits(sanitizeOpenUiOutput(currentCode),reply,consent.program,instruction,local);
  if (!selected) throw invalid();
  const {source,merged,direct}=selected;
  const guard=guardDestructivePatch({ currentCode,patchCode:source,mergedCode:merged,instruction,liveState:local });
  if (guard.shouldRepair || !guard.patchCode.trim() || !direct && guard.mergedCode.trim()===currentCode.trim() ||
      !validateOpenUiProgram(guard.mergedCode).ok || !hasGeneratedContent(guard.mergedCode)) throw invalid();
  const result:StreamedPatch={patchCode:guard.patchCode,mergedCode:guard.mergedCode,engine:"live-gateway",durationMs:now()-started};
  if (!guard.repaired && guard.mergedCode===sanitizeOpenUiOutput(merged)) reviewedResults.set(result,result.mergedCode);
  return result;
}
