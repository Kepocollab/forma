import type { RunRegistry, WorkspaceRun } from "@/hooks/runRegistry";

export type PasteOffer = {
  text: string;
  /** Exact input value and range resulting from the browser's plain-text paste. */
  after: string;
  start: number;
  length: number;
};

export function preparePasteOffer(
  text: string, value: string, start: number | null, end: number | null,
  options: { multiline: boolean; maxLength?: number },
): PasteOffer | null {
  if (text.trim().length === 0 || text.trim().length < 24 && !/[\n\r]/.test(text)) return null;
  const from = Math.min(value.length, Math.max(0, start ?? value.length));
  const until = Math.max(from, Math.min(end ?? from, value.length));
  const normalized = options.multiline ? text.replace(/\r\n?/g, "\n") : text.replace(/[\r\n]/g, "");
  const cap = options.maxLength === undefined || options.maxLength < 0
    ? normalized.length : Math.max(0, options.maxLength - (value.length - until + from));
  let inserted = normalized.slice(0, cap);
  // A length limit may fall between the two code units of an emoji.
  if (inserted.length < normalized.length && /[\uD800-\uDBFF]$/.test(inserted)) inserted = inserted.slice(0, -1);
  return { text, after: value.slice(0, from) + inserted + value.slice(until), start: from, length: inserted.length };
}

/** Don't remove an earlier identical passage or guess what got edited afterwards. */
export function stripPastedOffer(value: string, offer: PasteOffer | null | undefined): string | null {
  if (!offer || value !== offer.after) return null;
  return value.slice(0, offer.start) + value.slice(offer.start + offer.length);
}

export const withoutAt = (value:string) => /(?:^|\s)@$/.test(value) ? value.slice(0,-1).trimEnd() : value;

type Correction = Readonly<{ text: string; version: number }>;
const EMPTY: Correction = Object.freeze({ text: "", version: 0 });

/** The compose tray is private to this tab. Only an explicit submit can forward any text. */
export function createComposerDrafts() {
  const corrections = new Map<string, Correction>();
  const offers = new Map<string, PasteOffer>();
  const listeners = new Set<() => void>();
  let version = 0;
  const emit = () => listeners.forEach(listener => listener());
  const offer = (owner: string) => offers.get(owner) ?? null;
  const correction = (owner: string) => corrections.get(owner) ?? EMPTY;
  return {
    correction, offer,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    setCorrection(owner: string, text: string): Correction {
      if (!owner || correction(owner).text === text) return correction(owner);
      const entry = { text, version: ++version };
      if (text) corrections.set(owner, entry); else corrections.delete(owner);
      emit();
      return correction(owner);
    },
    completeCorrection(owner: string, expected: Correction) {
      if (corrections.get(owner) !== expected) return;
      corrections.delete(owner);
      emit();
    },
    setOffer(owner: string, value: PasteOffer | null) {
      if (!owner || offer(owner) === value) return;
      if (value) offers.set(owner, value); else offers.delete(owner);
      emit();
    },
    takeOffer(owner: string, expected: PasteOffer | null) {
      if (!expected || offer(owner) !== expected) return false;
      offers.delete(owner);
      emit();
      return true;
    },
    forget(owner: string) {
      const offerRemoved = offers.delete(owner);
      if (corrections.delete(owner) || offerRemoved) emit();
    },
  };
}

export const composerDrafts = createComposerDrafts();

/** Observe the owning run even when its view is unmounted. Stop and failure leave the text. */
export function watchCorrection(
  registry: Pick<RunRegistry, "get" | "subscribe">,
  drafts: ReturnType<typeof createComposerDrafts>,
  owner: string,
  draft: Correction,
  run: WorkspaceRun,
) {
  if (run.kind !== "refine" || run.workspaceId !== owner || !draft.text.trim()) return;
  const requestId = run.requestId;
  const check = () => {
    const current = registry.get(owner);
    if (current?.requestId === requestId && current.phase === "streaming") return;
    remove();
    if (current?.requestId === requestId && current.phase === "done") drafts.completeCorrection(owner, draft);
  };
  const remove = registry.subscribe(check);
  check();
}
