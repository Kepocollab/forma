import { LiveStreamError, readReviewedRoute, readHttpError } from "./liveShared";
import { abortError, fetchWithTimeout } from "./transport";
import type { LiveKeyConfig } from "./types";

async function send(body:Record<string,unknown>,signal:AbortSignal) {
  if (signal.aborted) throw abortError();
  try {
    return await fetchWithTimeout("/api/live",{
      method:"POST",headers:{"Content-Type":"application/json",Accept:"text/event-stream"},
      redirect:"error",referrerPolicy:"no-referrer",body:JSON.stringify(body),
    },signal,48_000);
  } catch (error) {
    if (signal.aborted) throw abortError();
    if (error instanceof Error && error.name==="AbortError") throw new LiveStreamError({type:"timeout",message:"The live gateway did not respond in time."});
    throw new LiveStreamError({type:"network_error",message:"Could not reach the live gateway."});
  }
}

export function postLiveRequest(prompt:string,currentCode:string|undefined,model:string|undefined,signal:AbortSignal,
  byok?:LiveKeyConfig|null,extra?:Record<string,unknown>) {
  return send({ prompt,currentCode:currentCode??null,model:model??null,...extra,...(byok?{byok}:{}) },signal);
}

export function changedDestination() {
  return new LiveStreamError({type:"reviewed_route_changed",message:"Review the AI destination before sending."});
}

/** No root-level prompt. Older servers can reject the request, never pass a
 * private selection on as ordinary generation, even during a deployment. */
export function postApproved(input:string|{value:string;instruction:string}|{program:string;instruction:string},target:unknown,signal:AbortSignal) {
  const route=readReviewedRoute(target);
  if (!route) throw changedDestination();
  const choice=typeof input==="string" ? {approvedVariant:{route,prompt:input}} :
    "program" in input ? {approvedEdit:{route,program:input.program,instruction:input.instruction}} :
    {approvedField:{route,value:input.value,instruction:input.instruction}};
  return send({...choice,currentCode:null,model:null},signal);
}

/** A route receipt cannot promote an ordinary request, or survive a truncated stream. */
export async function postCreation(prompt:string,target:unknown,signal:AbortSignal) {
  const route=readReviewedRoute(target);
  if (!route || route.source!=="env") throw changedDestination();
  const response=await send({approvedCreation:{route,prompt},currentCode:null,model:null},signal);
  if (!response.ok) throw await readHttpError(response);
  if (response.status!==200 || response.redirected || response.headers.get("X-Forma-Creation-Revision")!==route.revision ||
      response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase()!=="text/event-stream") {
    await response.body?.cancel().catch(()=>undefined);
    throw changedDestination();
  }
  return response;
}
