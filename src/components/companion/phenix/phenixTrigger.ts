/** Returns true when the egg handled the request (started, or already playing). */
type PhenixListener = () => boolean;
const listeners = new Set<PhenixListener>();

/** The home companion registers here while it is on screen. */
export function onPhenix(listener: PhenixListener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Called by the Forma logo on the home screen. False means nobody could play it: keep the usual behaviour. */
export function triggerPhenix(): boolean {
  for (const listener of listeners) if (listener()) return true;
  return false;
}
