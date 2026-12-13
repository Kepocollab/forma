import { loadWorkspaceContext } from "@/context/sources/contextDb";
import { readReviewedRoute } from "./liveShared";
import { clearOrigin, freshContext, originKey } from "./originKey";
import type { ReviewedRoute } from "./types";
import { isPrivateWorkspace, readCheckedMirror, type SavedWorkspace } from "./workspaceStore";

export interface OriginalMatch {
  current:()=>boolean;
  confirm:()=>Promise<boolean>;
  carry:(nextCode:string,save:()=>void)=>Promise<void>|undefined;
}

function stillOriginal(id:string,code:string,version:number) {
  const items=readCheckedMirror()?.filter(item=>item.id===id);
  if (items?.length!==1) return false;
  const owner=items[0];
  return owner?.code===code && owner.viaAi===true && !owner.run && owner.patchCount===version &&
    !isPrivateWorkspace(owner);
}

function token(id:string):string|undefined {
  try { return localStorage.getItem(originKey(id)) ?? undefined; } catch { return; }
}

async function bare(id:string) {
  try {
    if (typeof indexedDB==="undefined") return false;
    const record=await loadWorkspaceContext(id,{requireReadable:true});
    if (record===null || freshContext(id,record)) return true;
    clearOrigin(id);
  } catch { /* Unknown is not the same as empty. */ }
  return false;
}

async function digest(id:string,code:string,route:ReviewedRoute,version:number) {
  // Version zero retains compatibility with the first creation receipt.
  const tag=version===0 ? "forma-creation-v1" : "forma-reviewed-v1:"+version;
  const input=JSON.stringify([tag,id,route.origin,route.provider,route.model,route.source,route.revision,code]);
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(input));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}

/** Only a first, route-pinned creation starts a lineage. A later receipt
 * requires the prior match at the instant of the successful replacement. */
export function rememberOriginal(id:string,code:string,route:ReviewedRoute) {
  return remember(id,code,route,0);
}

/** During hashing an opaque token lets deletion or attachment win.
 * This is only a local equality check, never a signature or consent. */
async function remember(id:string,code:string,route:ReviewedRoute,version:number) {
  let pending:string|undefined;
  try {
    if (code.length>8000 || !code.trim() || readReviewedRoute(route)?.source!=="env" || !stillOriginal(id,code,version)) return;
    pending="pending:"+crypto.randomUUID();
    localStorage.setItem(originKey(id),pending);
    const [match,clear]=await Promise.all([digest(id,code,route,version),bare(id)]);
    if (clear && token(id)===pending && stillOriginal(id,code,version)) localStorage.setItem(originKey(id),match);
  } catch {
    // Missing local crypto, denied storage or full quota: don't store raw fallbacks.
  } finally {
    if (pending && token(id)===pending) clearOrigin(id);
  }
}

/** The reference is never serialized into the workspace, its snapshots or exports. */
export async function recognizeOriginal(owner:SavedWorkspace,route:ReviewedRoute):Promise<OriginalMatch|undefined> {
  const {id,code,patchCount:version}=owner;
  const known=token(id);
  if (!known || !/^[a-f0-9]{64}$/u.test(known) || code.length>8000 || !code.trim() || owner.run ||
      !Number.isSafeInteger(version) || version<0 || !owner.viaAi || isPrivateWorkspace(owner) || readReviewedRoute(route)?.source!=="env") return;
  const current=()=>token(id)===known && stillOriginal(id,code,version);
  const confirm=async()=>await bare(id) && current();
  function carry(nextCode:string,save:()=>void) {
    // No await here. A failed commit leaves the old receipt alone, a real
    // change removes it, and another writer's receipt is never overwritten.
    const eligible=current();
    save();
    if (eligible && !token(id)) return remember(id,nextCode,route,version+1);
  }
  try {
    if (await digest(id,code,route,version)===known && await confirm()) return {current,confirm,carry};
  } catch { /* Without the digest only an independent addition is possible. */ }
}
