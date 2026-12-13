import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Plus, RotateCw } from "lucide-react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { peerWarning, useReturningField, useWritingField } from "@/components/dock/useWritingField";
import { useFormaHost } from "../../hostContext";
import { MAX_REVIEW_FACE, editReviewPair, readReviewDeck, updateReviewDeck, type ReviewPair } from "./reviewDeckModel";
import { usePaperTurn } from "./usePaperTurn";

const card = z.object({ question: z.string(), answer: z.string() });
type Draft = ReviewPair & { original:string; before: ReviewPair & { key: string } };
function readAddedCards(raw: unknown): ReviewPair[] {
  if (typeof raw !== "string" || !raw) return [];
  try {
    const parsed = JSON.parse(raw) as { added?: unknown };
    if (!Array.isArray(parsed?.added)) return [];
    return parsed.added.filter((c): c is ReviewPair =>
      Boolean(c && typeof c === "object" && typeof (c as ReviewPair).question === "string" &&
        (c as ReviewPair).question.trim() && typeof (c as ReviewPair).answer === "string" && (c as ReviewPair).answer.trim())
    ).slice(0, 20);
  } catch { return []; }
}
function withAddedCards(rawJson: string, added: ReviewPair[]): string {
  if (!added.length) return rawJson;
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    return JSON.stringify({ ...parsed, added });
  } catch { return rawJson; }
}
const label = {
  fr: {
    flip: "Retourner", question: "Question", answer: "Réponse", again: "À revoir", nextAgain: "À revoir, suivante",
    known: "Je sais", nextKnown: "Je sais, suivante", missed: "À revoir", all: "Toutes les cartes", done: "Révision terminée",
    empty: "Aucune carte.", previous: "Carte précédente", next: "Carte suivante", edit: "Modifier cette carte", editLabel: "Modifier",
    add: "Ajouter une carte", addLabel: "Ajouter", newQ: "Nouvelle question", newA: "Nouvelle réponse",
    keysHint: "Espace retourner · ←/→ naviguer",
    cancel: "Annuler", save: "Enregistrer", stale: "Cette carte a changé. Annule pour rouvrir la bonne version.",
    position: (i: number, total: number) => "Carte " + i + " sur " + total, progress: (n: number) => n + (n === 1 ? " acquise" : " acquises"),
  },
  en: {
    flip: "Flip", question: "Question", answer: "Answer", again: "Again", nextAgain: "Again, next card",
    known: "I know this", nextKnown: "I know this, next card", missed: "Review missed", all: "All cards", done: "Review complete",
    empty: "No cards yet.", previous: "Previous card", next: "Next card", edit: "Edit this card", editLabel: "Edit",
    add: "Add a card", addLabel: "Add card", newQ: "New question", newA: "New answer",
    keysHint: "Space flip · ←/→ step",
    cancel: "Cancel", save: "Save", stale: "This card changed. Cancel and reopen it to edit the latest version.",
    position: (i: number, total: number) => "Card " + i + " of " + total, progress: (n: number) => n + " known",
  },
};

export const ReviewDeck = defineComponent({
  name: "ReviewDeck",
  description: "A deck of real two-sided flashcards. Turn a card, step between cards and keep which are known. Supply short question/answer pairs only when the user asks for revision cards. Bind state to a fresh empty string. No fabricated facts about supplied material.",
  props: z.object({ title: z.string(), cards: z.array(card), state: reactive(z.string()), lang: z.enum(["fr", "en"]) }),
  component: ({ props, bindSource, statementId }) => {
    const field = useStateField("deckState", props.state);
    const addedCards = useMemo(() => readAddedCards(field.value), [field.value]);
    const allPairs = useMemo(() => [...props.cards, ...addedCards], [props.cards, addedCards]);
    const deck = readReviewDeck(allPairs, field.value);
    const { state, cards, current, position, queue } = deck;
    const c = label[props.lang];
    const uid = useId();
    const host = useFormaHost();
    const disabled = Boolean(host?.readOnly);
    const resolve=host?.reviewEdit;
    const commit=useMemo(()=>resolve?.(statementId),[resolve,statementId]);
    const [failure, setFailure]=useState(false);
    const fr=props.lang==="fr";
    const [draft, setDraft] = useState<Draft>();
    const editing = Boolean(draft && !disabled);
    const flip = useRef<HTMLButtonElement>(null);
    const revise = useRef<HTMLButtonElement>(null);
    const input = useRef<HTMLTextAreaElement>(null);
    const answerInput = useRef<HTMLTextAreaElement>(null);
    const focus = useRef(false);
    const focusWhenMounted = useRef(false);
    const resumeAnswer = useRef(false);
    const returning = useReturningField();
    const anchor = (before: Draft["before"], original: string) => ({
      slot: JSON.stringify(["card", statementId, before.key]),
      stamp: JSON.stringify([original, before.question, before.answer]),
    });
    useLayoutEffect(() => {
      if (draft || disabled || !commit || !current) return;
      const stored = returning.read(anchor(current,field.value));
      if (!stored || stored.values.length !== 2) return;
      resumeAnswer.current = stored.index === 1;
      focusWhenMounted.current = true;
      setDraft({ before: current, original: field.value, question: stored.values[0]!, answer: stored.values[1]! });
    });

    useLayoutEffect(() => {
      if (editing && focusWhenMounted.current) { focus.current = true; focusWhenMounted.current = false; }
      if (!focus.current) return;
      focus.current = false;
      const target = editing ? (resumeAnswer.current ? answerInput.current : input.current) : flip.current ?? revise.current;
      if (editing) resumeAnswer.current = false;
      target?.focus({ preventScroll: true });
    });
    function update(action: Parameters<typeof updateReviewDeck>[1]) {
      if (disabled || editing) return;
      const value = updateReviewDeck(deck, action);
      if (value === null) return;
      if (action.type === "toggle-review" || action.type === "step" || action.type === "mark" && state.review) focus.current = true;
      field.setValue(withAddedCards(value, addedCards));
    }
    const paperTurn=usePaperTurn(current?.key,state.back,()=>update({type:"flip"}));
    function closeEdit() {
      if (draft) returning.discard(anchor(draft.before,draft.original));
      focus.current = true;
      setFailure(false);
      setDraft(undefined);
    }
    const stale = Boolean(draft && (!current || draft.original!==field.value || draft.before.key !== current.key ||
      draft.before.question !== current.question || draft.before.answer !== current.answer));
    const claim = useWritingField(editing && !stale && !returning.peerChanged && !!commit);
    function connect(node: HTMLTextAreaElement, side: keyof ReviewPair) {
      if (!draft) return;
      setFailure(false);
      claim(node, {
        baseline:[draft.before.question,draft.before.answer],
        draft: { ...anchor(draft.before,draft.original), index:side==="question" ? 0 : 1, values:[draft.question,draft.answer] },
        address: JSON.stringify(["card", statementId, draft.before.key, side]),
        place: (props.lang === "fr" ? "Carte " : "Card ") + (position + 1), name: c[side],
        put: value => setDraft(prev => prev ? { ...prev, [side]: value } : prev),
      });
    }
    const tooLong=draft && (["question","answer"] as const).find(side=>
      draft[side]!==draft.before[side] && draft[side].length>MAX_REVIEW_FACE);
    const changed=draft && (draft.question!==draft.before.question || draft.answer!==draft.before.answer);
    const valid = draft && changed && draft.question.trim() && draft.answer.trim() && !stale && !returning.peerChanged && !tooLong && (!host || !!commit);
    const spoken = uid + (state.back ? "-answer" : "-question");
    const canWrite = !disabled && (!host || !!commit);
    function addCard() {
      if (!canWrite || editing || cards.length >= 40) return;
      const nextAdded = [...addedCards, { question: c.newQ, answer: c.newA }];
      const nextDeck = readReviewDeck([...props.cards, ...nextAdded], field.value);
      const newIndex = nextDeck.cards.length - 1;
      const newCard = nextDeck.cards[newIndex];
      if (!newCard) return;
      const nextRaw = withAddedCards(JSON.stringify({ ...nextDeck.state, i: newIndex, back: false, review: false }), nextAdded);
      if (host && !commit?.(field.value, nextRaw)) { setFailure(true); return; }
      field.setValue(nextRaw);
      focus.current = true;
      setDraft({ before: newCard, original: nextRaw, question: newCard.question, answer: newCard.answer });
    }

    return <section className="fm-deck rd-deck" data-testid="review-deck" aria-labelledby={uid} {...bindSource?.()}
      onKeyDown={e => {
        if (editing || disabled || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        if (e.target instanceof HTMLElement && /^(TEXTAREA|INPUT)$/.test(e.target.tagName)) return;
        e.preventDefault();
        e.stopPropagation();
        update({ type: "step", by: e.key === "ArrowLeft" ? -1 : 1 });
      }}>
      <header className="rd-heading">
        <h2 id={uid}>{props.title}</h2>
        <div className="rd-tools">
          {(state.review || state.missed.length > 0) && <button type="button" className="rd-tool forma-press" data-testid="deck-review"
            aria-pressed={state.review} disabled={disabled || editing} ref={revise} onClick={() => update({ type: "toggle-review" })}>
            {state.review ? c.all : c.missed + " (" + state.missed.length + ")"}
          </button>}
          {canWrite && cards.length < 40 && <button type="button" className="rd-tool rd-add-trigger forma-press" data-testid="deck-add"
            aria-label={c.add} title={c.add} disabled={editing} onClick={addCard}>
            <Plus size={15} aria-hidden="true"/><span>{c.addLabel}</span>
          </button>}
          {current && canWrite && <button type="button" className="rd-tool rd-edit-trigger forma-press" aria-label={c.edit} title={c.edit}
            disabled={editing} onClick={() => {
              focus.current = true;
              setDraft({ before: current, original:field.value, question: current.question, answer: current.answer });
            }}>{c.editLabel}</button>}
        </div>
      </header>
      {cards.length > 0 && <div className="rd-mastery" aria-label={c.progress(state.known.length) + " / " + cards.length}>
        <div className="rd-progress-track" aria-hidden="true">
          <span className="rd-progress-fill" style={{ transform: `scaleX(${Math.min(1, state.known.length / cards.length)})` }} />
        </div>
        <span className="rd-mastery-label tabular-nums">{state.known.length} / {cards.length} {fr ? "acquises" : "known"}</span>
      </div>}
      {current ? <div className="rd-sheet" data-editing={editing}>
        <button type="button" className="rd-turn" data-testid="deck-flip" data-back={state.back} ref={flip}
          disabled={disabled || editing} aria-hidden={editing || undefined} aria-label={c.flip} aria-pressed={state.back}
          aria-describedby={spoken} aria-keyshortcuts="ArrowLeft ArrowRight"
          data-long={Math.max(current.question.length,current.answer.length)>54} {...paperTurn}>
          <span className="rd-rotor" key={current.key}>
            <span className="rd-face" id={uid + "-question"} data-face="question" aria-hidden={state.back}>{current.question}</span>
            <span className="rd-face" id={uid + "-answer"} data-face="answer" aria-hidden={!state.back}>{current.answer}</span>
          </span>
          {!disabled && <span className="rd-turn-hint" aria-hidden="true"><RotateCw size={15}/><span>{c.flip}</span></span>}
        </button>
        {editing && draft && <form className="rd-editor" aria-label={c.edit} onKeyDown={e => {
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeEdit(); }
        }} onSubmit={e => {
          e.preventDefault();
          if (!valid || e.currentTarget.querySelector("[data-field-rail] .field-retouch")) return;
          const edited = editReviewPair(deck, draft.before, draft);
          const value = edited === null ? null : withAddedCards(edited, addedCards);
          if (value===null || host && !commit?.(draft.original,value)) { setFailure(true); return; }
          field.setValue(value);
          closeEdit();
        }}>
          <div data-pickup-row=""><label>{c.question}<textarea readOnly={returning.peerChanged} ref={input} value={draft.question} rows={2} required
            onFocus={e => connect(e.currentTarget, "question")}
            onChange={e => { connect(e.currentTarget, "question"); setDraft({ ...draft, question: e.target.value }); }}/></label><span data-pickup-seat="" /></div>
          <div data-pickup-row=""><label>{c.answer}<textarea readOnly={returning.peerChanged} ref={answerInput} value={draft.answer} rows={2} required
            onFocus={e => connect(e.currentTarget, "answer")}
            onChange={e => { connect(e.currentTarget, "answer"); setDraft({ ...draft, answer: e.target.value }); }}/></label><span data-pickup-seat="" /></div>
          {returning.peerChanged ? <span role="alert">{peerWarning(fr)}</span> : stale ? <span role="alert">{c.stale}</span>
            : tooLong ? <span role="alert">{c[tooLong]} : {fr ? "480 caractères maximum." : "480 characters maximum."}</span>
            : failure ? <span role="alert">{fr ? "Enregistrement impossible. Ton texte reste ici." : "Can’t save. Your text is still here."}</span>
            : null}
          <div className="rd-editor-actions">
            <div data-field-rail="" />
            <button type="button" className="rd-tool forma-press" onClick={closeEdit}>{c.cancel}</button>
            <button type="submit" className="rd-tool rd-save forma-press" disabled={!valid}>{c.save}</button>
          </div>
        </form>}
      </div> : <div className="rd-empty" role="status">{state.review && cards.length ? c.done : c.empty}</div>}
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {!editing && state.back && current ? c.answer + " : " + current.answer : ""}
      </span>
      {current && <div className="rd-controls" role="group" aria-label={c.position(position + 1, queue.length)}>
        <button type="button" className="rd-tool forma-press" aria-label={c.previous} disabled={disabled || editing || position === 0}
          onClick={() => update({ type: "step", by: -1 })}><ArrowLeft size={17} aria-hidden/></button>
        <button type="button" className="rd-tool forma-press" data-testid="deck-missed" aria-pressed={!state.review && state.missed.includes(state.i)}
          disabled={disabled || editing || !state.back} onClick={() => update({ type: "mark", known: false })}>
          {state.review && queue.length > 1 ? c.nextAgain : c.again}
        </button>
        <button type="button" className="rd-tool forma-press" data-testid="deck-known" aria-pressed={!state.review && state.known.includes(state.i)}
          disabled={disabled || editing || !state.back} onClick={() => update({ type: "mark", known: true })}>
          <Check size={16} aria-hidden/>{state.review && queue.length > 1 ? c.nextKnown : c.known}
        </button>
        <button type="button" className="rd-tool forma-press" aria-label={c.next} disabled={disabled || editing || position === queue.length - 1}
          onClick={() => update({ type: "step", by: 1 })}><ArrowRight size={17} aria-hidden/></button>
        <div className="rd-tally-wrap">
          <p className="rd-tally" role="status" aria-label={c.position(position + 1, queue.length) + " · " + c.progress(state.known.length)}>
            {position + 1} / {queue.length}<span aria-hidden="true"> · </span>{c.progress(state.known.length)}
          </p>
          {!disabled && <p className="rd-keys" aria-hidden="true">
            <kbd>Space</kbd> {fr ? "retourner" : "flip"} · <kbd>←</kbd>/<kbd>→</kbd> {fr ? "naviguer" : "step"}
          </p>}
        </div>
      </div>}
    </section>;
  },
});
