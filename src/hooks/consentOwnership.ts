import { variantDestination } from "@/engine/liveShared";
import type { LiveStatus, StreamMode } from "@/engine/types";
import type { LocalSource, SourceExcerpt } from "@/context/types";

/** A confirmation is tied to this view's immutable source lists and its actual provider configuration.
 * Compare identities rather than serialising local data. Even a reconnect to the same model can
 * designate a different account. Never retain credentials in a request or in a draft. */
export interface ConsentScope {
  owner:string;
  mode:StreamMode;
  status:LiveStatus;
  sources?:readonly LocalSource[];
  excerpts?:readonly SourceExcerpt[];
}
export function canShareSelection(expected:ConsentScope, current:ConsentScope) {
  return current.mode==="live" && expected.mode==="live" &&
    !!variantDestination(current.status) && current.status===expected.status &&
    expected.owner===current.owner && expected.sources===current.sources && expected.excerpts===current.excerpts;
}
