import { containsExfiltrationAttempt } from "@/engine/openuiSanitize";
import { matchMemeBrand, type MemeBrandId } from "./memeBrands";

export type TraitMemeKind = "mog" | "swarm" | "tung";

export interface TraitMemeRequest {
  readonly kind: TraitMemeKind;
  readonly brandId?: MemeBrandId;
  readonly prompt: string;
  readonly onDone?: () => void;
}

type TraitMemeListener = (req: TraitMemeRequest) => boolean;

const URL_STRIP_RE = /(?:https?:\/\/|www\.)\S+/gi;

const SWARM_TRIGGER_RE =
  /(?:^|[^\p{L}\p{N}_])(?:m[eéèê]g+a+[\s\-–—]*swarm(?:ing|ed|er|ez|es|[eé]e?s?|e|s)?|swarm(?:er|ez|es|e)?[\s\-–—]+(?:it|moi))(?=$|[^\p{L}\p{N}_])/iu;

const MOG_TRIGGER_RE =
  /(?:^|[^\p{L}\p{N}_])mog(?:ging|ged|geurs?|gers?|gons|gez|ges|gent|g[eé]e?s?|ge|g|ueurs?|uons|uer|uez|ues|uent|u[eé]e?s?|ue|eons|er|ez|es|ent|[eé]e?s?|e|s)?(?=$|[^\p{L}\p{N}_])/iu;

const TUNG_TRIGGER_RE =
  /(?:^|[^\p{L}\p{N}_])(?:tung(?:[\s,.\-–—·]+tung)+(?:[\s,.\-–—·]+sah(?:u+|oo|ou)r)?|tung[\s,.\-–—·]+sah(?:u+|oo|ou)r|sah(?:u+|oo|ou)r|kentongan)(?=$|[^\p{L}\p{N}_])/iu;

const listeners: TraitMemeListener[] = [];
let memeActive = false;

function matchStart(m: RegExpExecArray): number {
  const head = m[0]?.[0];
  return head && !/[\p{L}\p{N}_]/u.test(head) ? m.index + 1 : m.index;
}

/**
 * Strict, zero-false-positive trigger matching:
 * - Normalizes NFC (macOS NFD accents), rejects security exfiltration attempts, and ignores URLs.
 * - "swarm" requires explicit "mega swarm" / "megaswarm" / "méga-swarm" or "swarm it" / "swarm moi".
 * - "mog" requires the standalone word "mog" or its direct EN/FR inflections (e.g. moge/mogue/mogged/moggez).
 * - "tung" requires repeated "tung tung...", "tung sahur", standalone "sahur/sahoor/sahour", or "kentongan".
 */
export function matchTraitMemePrompt(raw: string): Omit<TraitMemeRequest, "onDone"> | null {
  const prompt = raw.normalize("NFC").trim();
  if (!prompt || containsExfiltrationAttempt(prompt)) return null;

  const cleaned = prompt.replace(URL_STRIP_RE, " ");
  const candidates: Array<{ kind: TraitMemeKind; idx: number }> = [];
  const swarmMatch = SWARM_TRIGGER_RE.exec(cleaned);
  if (swarmMatch) candidates.push({ kind: "swarm", idx: matchStart(swarmMatch) });
  const mogMatch = MOG_TRIGGER_RE.exec(cleaned);
  if (mogMatch) candidates.push({ kind: "mog", idx: matchStart(mogMatch) });
  const tungMatch = TUNG_TRIGGER_RE.exec(cleaned);
  if (tungMatch) candidates.push({ kind: "tung", idx: matchStart(tungMatch) });
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => a.idx - b.idx);
  const first = candidates[0];
  if (!first) return null;

  if (first.kind === "swarm") {
    const brandId = matchMemeBrand(cleaned);
    return brandId ? { kind: "swarm", brandId, prompt } : { kind: "swarm", prompt };
  }
  return { kind: first.kind, prompt };
}

export function onTraitMeme(listener: TraitMemeListener): () => void {
  listeners.push(listener);
  return () => {
    const idx = listeners.indexOf(listener);
    if (idx !== -1) listeners.splice(idx, 1);
  };
}

/** Dispatches to the most recently registered host first (Desktop overrides Home while mounted). */
export function triggerTraitMeme(req: TraitMemeRequest): boolean {
  for (let i = listeners.length - 1; i >= 0; i -= 1) {
    const listener = listeners[i];
    if (listener && listener(req)) return true;
  }
  return false;
}

export function isTraitMemeActive(): boolean {
  return memeActive;
}

export function setTraitMemeActive(active: boolean): void {
  memeActive = active;
}
