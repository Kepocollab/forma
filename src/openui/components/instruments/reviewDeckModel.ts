export type ReviewPair = { question: string; answer: string };
type DeckCard = ReviewPair & { key: string };
type DeckState = {
  i: number; back: boolean; known: number[]; missed: number[]; review: boolean;
  basis: string[]; edits: Record<string, ReviewPair>;
};
type DeckAction = { type: "flip" | "toggle-review" }
  | { type: "step"; by: -1 | 1 } | { type: "mark"; known: boolean };
const LIMIT = 40;
export const MAX_REVIEW_FACE = 480;
const CARD_KEY = /^[\da-z]+-[\da-z]+-\d+$/;

function object(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function read(raw: unknown) {
  if (typeof raw !== "string") return {};
  try { return object(JSON.parse(raw)); } catch { return {}; }
}

// The identity belongs to the source pair, not its position or its local edit.
function keyOf(card: ReviewPair) {
  const serialized = JSON.stringify([card.question, card.answer]);
  let q = 0x811c9dc5, a = 0x9e3779b9;
  for (let i = 0; i < serialized.length; i++) {
    q = Math.imul(q ^ serialized.charCodeAt(i), 0x01000193);
    a = Math.imul(a ^ serialized.charCodeAt(i), 0x85ebca6b);
  }
  return (q >>> 0).toString(36) + "-" + (a >>> 0).toString(36);
}

function cleanPair(value: unknown): ReviewPair | null {
  const { question, answer } = object(value);
  return typeof question === "string" && question.trim() && typeof answer === "string" && answer.trim()
    ? { question, answer } : null;
}

export function readReviewDeck(pairs: readonly ReviewPair[], raw: unknown) {
  const saved = read(raw);
  const edits: DeckState["edits"] = {};
  for (const [key, value] of Object.entries(object(saved.edits))) {
    const pair = cleanPair(value);
    if (CARD_KEY.test(key) && pair) edits[key] = pair;
  }
  const occurrences = new Map<string, number>();
  const cards: DeckCard[] = [];
  for (const card of pairs.slice(0, LIMIT)) {
    if (!cleanPair(card)) continue;
    const hash = keyOf(card);
    const count = occurrences.get(hash) ?? 0;
    occurrences.set(hash, count + 1);
    const key = hash + "-" + count;
    cards.push({ ...(edits[key] ?? card), key });
  }
  const basis = cards.map(card => card.key);
  const prior = Array.isArray(saved.basis) ? saved.basis : null;
  function index(value: unknown): number {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value >= LIMIT) return -1;
    return prior ? basis.indexOf(prior[value]) : value < cards.length ? value : -1;
  }
  const indices = (value: unknown) => Array.isArray(value)
    ? [...new Set(value.slice(0, LIMIT).map(index).filter(i => i >= 0))] : [];
  const known = indices(saved.known);
  const missed = indices(saved.missed).filter(i => !known.includes(i));
  const review = saved.review === true;
  const queue = review ? missed : cards.map((_, i) => i);
  const active = index(saved.i);
  const position = Math.max(0, queue.indexOf(active));
  const i = queue[position] ?? -1;
  const state: DeckState = { i, back: i >= 0 && i === active && saved.back === true, known, missed, review, basis, edits };
  return { cards, state, queue, position, current: cards[i] };
}

type Deck = ReturnType<typeof readReviewDeck>;

function result(state: DeckState, index: number, known: boolean) {
  const passed = state.known.filter(i => i !== index), missed = state.missed.filter(i => i !== index);
  if (known) passed.push(index); else missed.push(index);
  return { ...state, known: passed, missed };
}

/** Only an explicit mark after turning the current card can register a result. */
export function updateReviewDeck(deck: Deck, action: DeckAction): string | null {
  const { state, position, queue, current } = deck;
  if (action.type === "toggle-review") {
    if (state.review) return JSON.stringify({ ...state, review: false, back: false });
    if (!state.missed.length) return null;
    return JSON.stringify({ ...state, i: state.missed[0], review: true, back: false });
  }
  if (!current) return null;
  if (action.type === "flip") return JSON.stringify({ ...state, back: !state.back });
  if (action.type === "step") {
    const i = queue[position + action.by];
    return i === undefined ? null : JSON.stringify({ ...state, i, back: false });
  }
  if (action.type !== "mark" || !state.back) return null;
  const next = result(state, state.i, action.known);
  if (!state.review) return JSON.stringify(next);
  const i = queue[(position + 1) % queue.length] ?? state.i;
  return JSON.stringify({ ...next, i: next.missed.length ? i : -1, back: false });
}

export function editReviewPair(deck: Deck, before: DeckCard, value: ReviewPair): string | null {
  const { current, state } = deck;
  if (!current || current.key !== before.key || current.question !== before.question || current.answer !== before.answer) return null;
  const pair = cleanPair(value); // Validate nonblank faces without normalizing the user’s exact text.
  if (pair && ((pair.question !== current.question && pair.question.length > MAX_REVIEW_FACE) ||
               (pair.answer !== current.answer && pair.answer.length > MAX_REVIEW_FACE))) return null;
  if (!pair || pair.question === current.question && pair.answer === current.answer) return null;
  return JSON.stringify({
    ...state, back: false, known: state.known.filter(i => i !== state.i), edits: { ...state.edits, [current.key]: pair },
  });
}

function nextMissed({ cards, state }: Deck) {
  const index = state.review && state.missed.includes(state.i) ? state.i : state.missed[0] ?? -1;
  const card = cards[index];
  return card ? { ...card, remaining: state.missed.length } : null;
}

export function miniReviewCard(pairs: readonly ReviewPair[], raw: unknown) {
  return nextMissed(readReviewDeck(pairs, raw));
}

/** Call only after the visitor reveals this exact pair and chooses a result. */
export function recordMiniReview(pairs: readonly ReviewPair[], raw: unknown, seen: ReviewPair & { key: string }, known: boolean) {
  const deck = readReviewDeck(pairs, raw);
  const now = nextMissed(deck);
  if (!now || now.key !== seen.key || now.question !== seen.question || now.answer !== seen.answer) return null;
  const i = deck.cards.findIndex(card => card.key === now.key);
  return updateReviewDeck(
    { ...deck, current: deck.cards[i], queue: deck.state.missed, position: deck.state.missed.indexOf(i),
      state: { ...deck.state, i, back: true, review: true } },
    { type: "mark", known },
  );
}
