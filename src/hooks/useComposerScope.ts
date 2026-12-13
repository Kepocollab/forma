import { useCallback, useRef, useState, useSyncExternalStore, type SetStateAction } from "react";
import { composerDrafts, type PasteOffer } from "@/engine/composerDrafts";

/** Hide and close a pane when its owner leaves the screen, even for an old callback. */
export function useScopedPane<T>(owner: string, initial: T) {
  const [stamp, setStamp] = useState({ owner, value: initial });
  if (stamp.owner !== owner) setStamp({ owner, value: initial });
  const write = useCallback((next: SetStateAction<T>) => {
    setStamp(previous => {
      if (previous.owner !== owner) return previous;
      const value = typeof next === "function" ? (next as (value: T) => T)(previous.value) : next;
      return { owner, value };
    });
  }, [owner]);
  return [stamp.owner === owner ? stamp.value : initial, write] as const;
}

export function useComposerScope(owner: string) {
  const current = useRef(owner);
  current.current = owner;
  const isCurrent = useCallback(() => current.current === owner, [owner]);
  const pastedOffer = useSyncExternalStore(composerDrafts.subscribe, () => composerDrafts.offer(owner), () => null);
  const setPastedOffer = useCallback((value: PasteOffer | null) => composerDrafts.setOffer(owner, value), [owner]);
  const [pasteModalOpen, setPasteModalOpen] = useScopedPane(owner, false);
  const [mentionOpen, setMentionOpen] = useScopedPane(owner, false);
  return { isCurrent, pastedOffer, setPastedOffer, pasteModalOpen, setPasteModalOpen, mentionOpen, setMentionOpen };
}
