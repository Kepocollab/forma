import { useId } from "react";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { useFormaHost } from "../../hostContext";

const card = z.object({ question: z.string(), answer: z.string() });
const deckShape = z.object({ i: z.number().int().min(0), back: z.boolean(), known: z.array(z.number().int().min(0)).max(32) });
function deck(raw: string) {
  try { const result = deckShape.safeParse(JSON.parse(raw)); if (result.success) return result.data; } catch { /* New deck. */ }
  return { i:0,back:false,known:[] as number[] };
}

export const ReviewDeck = defineComponent({
  name: "ReviewDeck",
  description: "A deck of real two-sided flashcards. Turn a card, step between cards and keep which are known. Supply short question/answer pairs only when the user asks for revision cards. Bind state to a fresh empty string. No fabricated facts about supplied material.",
  props: z.object({ title: z.string(), cards:z.array(card), state:reactive(z.string()), lang:z.enum(["fr","en"]) }),
  component: ({ props, bindSource }) => {
    const field = useStateField("deckState", props.state);
    const state = deck(field.value);
    const uid = useId();
    const cards = props.cards.slice(0,32).filter(c => c.question.trim() && c.answer.trim());
    const i = Math.max(0,Math.min(state.i,cards.length-1)), current=cards[i];
    const fr = props.lang === "fr", disabled = Boolean(useFormaHost()?.readOnly);
    const write = (next: typeof state) => { if (!disabled) field.setValue(JSON.stringify(next)); };
    if (!current) return <section className="fm-deck" {...bindSource?.()}><h2>{props.title}</h2><p>{fr ? "Aucune carte." : "No cards yet."}</p></section>;
    return <section className="fm-deck" data-testid="review-deck" aria-labelledby={uid} {...bindSource?.()}>
      <div className="fm-instrument-head"><h2 id={uid}>{props.title}</h2><span>{i+1} / {cards.length}</span></div>
      <button className="fm-flip" type="button" aria-pressed={state.back} data-back={state.back} disabled={disabled}
        onClick={() => write({...state,i,back:!state.back})}
        aria-label={(fr ? "Retourner la carte : " : "Turn card: ") + (state.back ? current.answer : current.question)}>
        <span className="fm-card-face fm-card-front" aria-hidden={state.back}>{current.question}</span>
        <span className="fm-card-face fm-card-back" aria-hidden={!state.back}>{current.answer}</span>
      </button>
      <div className="fm-instrument-head fm-deck-controls">
        <button type="button" className="forma-press fm-plain" aria-label={fr ? "Carte précédente" : "Previous card"} disabled={disabled || i===0}
          onClick={() => write({...state,i:i-1,back:false})}><ArrowLeft size={17}/></button>
        <button type="button" className="forma-press fm-plain" aria-pressed={state.known.includes(i)} disabled={disabled}
          onClick={() => write({...state,known:state.known.includes(i) ? state.known.filter(n => n !== i) : [...state.known,i]})}><Check size={16}/>{fr ? "Je sais" : "I know this"}</button>
        <button type="button" className="forma-press fm-plain" aria-label={fr ? "Carte suivante" : "Next card"} disabled={disabled || i===cards.length-1}
          onClick={() => write({...state,i:i+1,back:false})}><ArrowRight size={17}/></button>
      </div>
    </section>;
  },
});
