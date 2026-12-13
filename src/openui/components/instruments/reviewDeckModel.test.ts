import { describe, expect, it } from "vitest";
import { editReviewPair, miniReviewCard, readReviewDeck, recordMiniReview, updateReviewDeck } from "./reviewDeckModel";

const cards = [
  { question: "Le papier ?", answer: "La fibre" },
  { question: "Le motif ?", answer: "Le calque" },
  { question: "La couleur ?", answer: "Le pigment" },
];
const old = (state: object) => JSON.stringify({ i: 0, back: false, known: [], missed: [], review: false, ...state });
const open = (raw: unknown) => readReviewDeck(cards, raw);
const turn = (raw: unknown) => updateReviewDeck(open(raw), { type: "flip" });
const score = (raw: unknown, known: boolean) => updateReviewDeck(open(raw), { type: "mark", known });

describe("A flashcard is not mastered just because it appeared or turned", () => {
  it("only grades a face that was turned and keeps its position in the full deck", () => {
    const raw = old({ i: 1, missed: [0] });
    expect(score(raw, true)).toBeNull();
    const seen = turn(raw);
    expect(open(seen).state).toMatchObject({ i: 1, back: true, known: [], missed: [0] });
    expect(open(score(seen, true)).state).toMatchObject({ i: 1, known: [1], missed: [0] });
    const moved = updateReviewDeck(open(seen), { type: "step", by: 1 });
    expect(open(moved).state).toMatchObject({ i: 2, back: false, known: [], missed: [0] });
  });

  it("reviews only misses, gives one missed pair another turn and ends instead of mixing mastered cards back in", () => {
    const start = updateReviewDeck(open(old({ known: [0], missed: [1, 2] })), { type: "toggle-review" });
    expect(open(start)).toMatchObject({ queue: [1, 2], state: { i: 1, back: false, review: true } });
    const later = score(turn(start), false);
    expect(open(later)).toMatchObject({ queue: [2, 1], state: { i: 2, back: false, review: true, known: [0] } });
    const last = score(turn(later), true);
    expect(open(last)).toMatchObject({ queue: [1], state: { i: 1, known: [0, 2], review: true, back: false } });
    const done = score(turn(last), true);
    expect(open(done)).toMatchObject({ queue: [], state: { known: [0, 2, 1], missed: [], review: true, back: false } });
    expect(open(done).current).toBeUndefined();
    expect(open(updateReviewDeck(open(done), { type: "toggle-review" })).queue).toEqual([0, 1, 2]);
  });

  it("repairs a malformed or duplicate index without treating a different pair as revealed", () => {
    const deck = open(old({ i: 99, back: true, missed: [2, 2, 8, 1, "fake"], known: [1], review: true }));
    expect(deck).toMatchObject({ queue: [2], state: { i: 2, missed: [2], known: [1], back: false } });
    expect(score("", true)).toBeNull();
    expect(score("not JSON", true)).toBeNull();
  });
});

describe("Progress and editing stay with their pair", () => {
  it("does not erase neighbours and never moves mastery after reordering or adding a pair", () => {
    const deck = open(old({ i: 1, back: true, known: [0, 1], missed: [2] }));
    const current = deck.current!;
    expect(editReviewPair(deck, current, { question: " ", answer: "x" })).toBeNull();
    const updated = editReviewPair(deck, current, { question: "Le dessin ?", answer: "Le calque corrigé" });
    const other = { question: "L’outil ?", answer: "Le crayon" };
    const reopened = readReviewDeck([other, cards[2]!, cards[0]!, cards[1]!], updated);
    expect(reopened).toMatchObject({
      cards: [other, cards[2], cards[0], { question: "Le dessin ?", answer: "Le calque corrigé" }],
      state: { i: 3, back: false, known: [2], missed: [1] },
    });
    expect(editReviewPair(reopened, current, { question: "Une autre ?", answer: "Pas cette carte" })).toBeNull();
  });

  it("keeps corrections separate for identical source pairs by occurrence", () => {
    const same = cards[0]!;
    const deck = readReviewDeck([same, same, cards[1]!], old({ i: 1, missed: [2] }));
    const edit = editReviewPair(deck, deck.current!, { question: "Seconde paire", answer: "Séparée" });
    expect(readReviewDeck([same, same, cards[1]!], edit).cards.map(c => c.question)).toEqual([
      same.question, "Seconde paire", cards[1]?.question,
    ]);
  });

  it("only records the exact revealed mini-card, once, and validates stale edits", () => {
    const raw = old({ i: 1, known: [0], missed: [1, 2] });
    const shown = miniReviewCard(cards, raw)!;
    expect(shown).toMatchObject({ ...cards[1], remaining: 2 });
    const changed = editReviewPair(open(raw), open(raw).current!, { question: "Motif corrigé ?", answer: "Calque corrigé" });
    expect(recordMiniReview(cards, changed, shown, true)).toBeNull();
    const saved = recordMiniReview(cards, raw, shown, true);
    expect(open(saved).state).toMatchObject({ known: [0, 1], missed: [2], i: 2, review: true, back: false });
    expect(recordMiniReview(cards, saved, shown, true)).toBeNull();
    expect(miniReviewCard(cards, saved)).toMatchObject({ ...cards[2], remaining: 1 });
  });
});

describe("manual edits preserve the author's exact text and local guardrails", () => {
  const pairs = [
    { question: "  Indique le bleu ?\t", answer: "\n  Indigo  \n" },
    { question: "Voisin ?", answer: "  Rien ne change  " },
  ];
  it("preserves both leading and trailing whitespace, even on the face not retouched", () => {
    const deck = readReviewDeck(pairs, "");
    const exact = { question: "  Nomme\n le bleu  ", answer: pairs[0]!.answer };
    const next = editReviewPair(deck, deck.current!, exact);
    expect(readReviewDeck(pairs, next).cards).toEqual([
      { ...exact, key: deck.current!.key }, deck.cards[1],
    ]);
  });

  it("recognizes a whitespace-only change to an otherwise nonblank face", () => {
    const original = [{ question: "Q", answer: "R" }];
    const deck = readReviewDeck(original, "");
    const next = editReviewPair(deck, deck.current!, { question:" Q ", answer:"R" });
    expect(readReviewDeck(original, next).current?.question).toBe(" Q ");
  });

  it("does not reset a mastered card or change either face on an exact no-op", () => {
    const deck = readReviewDeck(pairs, old({ known:[0] }));
    expect(editReviewPair(deck, deck.current!, pairs[0]!)).toBeNull();
    expect(deck.state.known).toEqual([0]);
  });

  it("rejects blank faces and rejects rather than truncates an oversized new face", () => {
    const deck = readReviewDeck(pairs, "");
    expect(editReviewPair(deck, deck.current!, { question:" \t\n ", answer:"Réponse" })).toBeNull();
    expect(editReviewPair(deck, deck.current!, { question:"x".repeat(481), answer:pairs[0]!.answer })).toBeNull();
    const edge = { question: "x".repeat(480), answer:pairs[0]!.answer };
    expect(readReviewDeck(pairs, editReviewPair(deck, deck.current!, edge)).current).toMatchObject(edge);
  });

  it("does not shorten a preexisting over-limit face when the other face is corrected", () => {
    const legacy = [{ question:"Question ?", answer:" ".repeat(5)+"a".repeat(600)+"\n" }];
    const deck = readReviewDeck(legacy, "");
    const exact = { question:" Nouvelle question ? ", answer:legacy[0]!.answer };
    expect(readReviewDeck(legacy, editReviewPair(deck, deck.current!, exact)).current).toMatchObject(exact);
  });
});
