import { manualProjectSummary } from "@/plan/manualProject";
import { readPlanFromCode } from "@/plan/planCode";
import { schedulePlan } from "@/plan/planSchedule";
import { formatDay } from "@/plan/planDates";
import type { SavedWorkspace } from "./workspaceStore";
import type { WorkspaceVerdict } from "./workspaceVerdict";
import { quoteStatus, quoteSummary, readQuotes } from "@/context/impact/quoteModel";
import { decideQuote, quoteDraft, readDraft } from "@/context/impact/quoteReply";
import { clock, dayMinuteText, timeLabel } from "@/day/clock";
import { daySummary, readDay } from "@/day/program";
import { scheduleDay } from "@/day/schedule";
import { categoryName } from "@/ledger/classify";
import { money, monthLabel } from "@/ledger/format";
import { ledgerView } from "@/ledger/model";
import { ledgerSummary } from "@/ledger/program";
import { evidenceDetails, evidenceVerdict } from "@/openui/components/evidence/evidenceModel";
import { formatCentsValue } from "@/openui/contextFunctions";

type Workspace = Pick<SavedWorkspace, "code" | "state">;

/** Only display fields come out of this module. A draft, source ID or batch never becomes a cell. */
export function utilityVerdict({ code, state }: Workspace): WorkspaceVerdict | null {
  const project = manualProjectSummary(code, state);
  if (project) return { pill: project.split(" · ")[0] ?? "", headline: project, numericValue: null, unit: "" };
  if (code.includes("EvidenceGrid(")) return evidenceVerdict(code, state);
  if (code.includes("DayPlanner(")) {
    const headline = daySummary(state);
    return { pill: headline.split(" · ")[0] ?? "", headline, numericValue: null, unit: "" };
  }
  if (code.includes("MonthlyLedger(")) {
    const view = ledgerView(state);
    const headline = ledgerSummary(state, view);
    const pill = view && view.net !== null ? money(view.net, view) : headline.split(" · ").at(-1) ?? "";
    return { pill, headline, numericValue: null, unit: "" };
  }
  const model = readQuotes(code, state);
  if (!model) return null;
  const { winner } = decideQuote(model);
  const headline = quoteSummary(model);
  return {
    pill: winner?.name ?? headline.split(" · ")[0] ?? "",
    headline,
    numericValue: winner?.totalCents != null ? winner.totalCents / 100 : null,
    unit: model.book.currency,
  };
}

export function utilityDetails({ code, state }: Workspace): Map<string, string> | null {
  const values = new Map<string, string>();
  if (code.includes("ProjectPlan(")) {
    const plan = readPlanFromCode(code, state);
    if (!plan) return values;
    const result = schedulePlan(plan.start, plan.tasks);
    const fr = plan.lang === "fr";
    values.set(fr ? "Début" : "Start", plan.start);
    if (result.ok) for (const [i, task] of result.schedule.tasks.entries()) {
      const dates = [task.start, task.end].map(day => formatDay(day, plan.lang, false));
      const status = task.status === "done" ? fr ? "Terminé" : "Done" : task.status === "doing" ? fr ? "En cours" : "In progress" : fr ? "À faire" : "To do";
      values.set(`${i + 1}. ${task.name}`, `${dates.join("–")} · ${status}`);
    }
    return values;
  }
  if (code.includes("EvidenceGrid(")) return evidenceDetails(code, state) ?? values;
  if (code.includes("DayPlanner(")) {
    const day = readDay(state);
    const plan = scheduleDay(day);
    const fr = day.lang === "fr";
    if (day.date) values.set("Date", day.date);
    values.set(fr ? "Début" : "Start", clock(day.start));
    if (day.deadline !== null) values.set(fr ? "Limite" : "Deadline", dayMinuteText(day.deadline));
    values.set(fr ? "Fractionnement" : "Splitting", day.split ? fr ? "Oui" : "Yes" : fr ? "Non" : "No");
    day.busy.forEach((span, i) => values.set(`${fr ? "Indisponible" : "Busy"} ${i + 1}`, `${dayMinuteText(span.start)}–${dayMinuteText(span.end)}`));
    day.tasks.forEach((task, i) => {
      const slots = plan.ready ? plan.slots.filter(slot => slot.task === i) : [];
      const times = slots.map(slot => `${timeLabel(slot.start)}–${timeLabel(slot.end)}`);
      values.set(`${i + 1}. ${task.label}`, [`${task.minutes ?? "—"} min`, ...times].join(" · "));
    });
    return values;
  }
  if (code.includes("MonthlyLedger(")) {
    const view = ledgerView(state);
    if (!view) return values;
    const fr = view.lang === "fr";
    values.set(fr ? "Mois" : "Month", monthLabel(view.month, view.lang));
    if (view.budget >= 0) values.set("Budget", money(view.budget, view));
    if (view.left !== null) values.set(fr ? "Reste" : "Left", money(view.left, view));
    if (view.net !== null) for (const group of view.groups) {
      if (group.category !== "credit") values.set(categoryName(group.category, view.lang), money(group.net, view));
    }
    return values;
  }
  if (!code.includes("QuoteDecision(")) return null;
  const model = readQuotes(code, state);
  if (!model) return values;
  const { limits, table, book } = model;
  const fr = book.lang === "fr";
  const price = (c: number) => formatCentsValue(c, book.currency);
  const days = (n: number) => `${n} ${fr ? "j" : "d"}`;
  if (limits.filterDelay) values.set(fr ? "Réception" : "Arrival", `${limits.strictDays ? "<" : "≤"} ${days(limits.maxDays)}`);
  if (limits.budgetCents >= 0) values.set("Budget", price(limits.budgetCents));
  for (const offer of table.offers) {
    const cost = offer.totalCents === null ? "" : price(offer.totalCents);
    const arrival = offer.deliveryDays === null ? "" : days(offer.deliveryDays);
    const status = quoteStatus(offer, limits, fr);
    values.set(offer.name, [cost, arrival, status === "—" ? "" : status].filter(Boolean).join(" · "));
  }
  return values;
}

export function resumeHint({ code, state }: Workspace) {
  const model = readQuotes(code, state);
  if (model) {
    const fr = model.book.lang === "fr";
    const draft = readDraft(model.reply, quoteDraft(model));
    if (draft.stale) return fr ? "Revoir le brouillon" : "Review draft";
    if (draft.edited) return fr ? "Reprendre la réponse" : "Continue draft";
  }
  return "";
}
