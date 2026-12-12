import { defineComponent, reactive, useStateField } from "@openuidev/react-lang";
import { z } from "zod";
import { isElementNode } from "@openuidev/lang-core";
import { QuotePanel } from "./QuotePanel";
import { bookTable, decodeBook } from "@/context/impact/quoteModel";
import { MetricTile } from "../blocks/MetricBlocks";

export const QuoteDecision = defineComponent({
  name: "QuoteDecision",
  description: "Local offer comparison. Only use with a verified quote book, prices in cents, delivery days and editable constraints.",
  props: z.object({
    book: z.string(), costs: z.array(z.number()), delays: z.array(z.number()),
    filter: reactive(z.boolean()), days: reactive(z.number()), strict: reactive(z.boolean()),
    budget: reactive(z.number()), reply: reactive(z.string()), best: MetricTile.ref, gap: MetricTile.ref,
  }),
  component: ({ props, bindSource }) => {
    const book = decodeBook(props.book);
    const filter = useStateField("filter", props.filter);
    const days = useStateField("days", props.days);
    const strict = useStateField("strict", props.strict);
    const budget = useStateField("budget", props.budget);
    const reply = useStateField("reply", props.reply);
    if (!book) return null;
    const values: Record<string, number | undefined> = {};
    book.offers.forEach((_, i) => {
      values[`$lead${i}`] = props.delays?.[i];
      book.columns.forEach((_, c) => { values[`$q${i}_${c}`] = props.costs?.[i * book.columns.length + c]; });
    });
    const table = bookTable(book, (key) => values[key]);
    const limits = { maxDays: Number(days.value), filterDelay: filter.value === true, strictDays: strict.value === true, budgetCents: Number(budget.value) };
    const readValue = (node: unknown) => isElementNode(node) ? String(node.props.value ?? "—") : "—";
    return <div {...bindSource?.()}>
      <QuotePanel model={{ table, book, limits, reply: String(reply.value ?? "") }} saveReply={reply.setValue}
        winnerName={readValue(props.best)} gap={readValue(props.gap)}
        update={(patch) => {
          if (patch.maxDays !== undefined) days.setValue(patch.maxDays);
          if (patch.filterDelay !== undefined) filter.setValue(patch.filterDelay);
          if (patch.strictDays !== undefined) strict.setValue(patch.strictDays);
          if (patch.budgetCents !== undefined) budget.setValue(patch.budgetCents);
        }} />
    </div>;
  },
});
