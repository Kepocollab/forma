import { foldKey } from "@/plan/planTokens";
import { asMinutes, clock } from "./clock";
import { busyText } from "./program";
import { busyName, clockPattern, durationPattern, rangeStart, readDuration } from "./prompt";
import type { BusyTime, DayPlan } from "./schedule";
import type { DayChange } from "./changes";

const meeting = new RegExp(`^(?:(annule[rz]?|supprime[rz]?|retire[rz]?|enleve[rz]?|cancel|remove|delete|ajoute[rz]?|add|decale[rz]?|deplace[rz]?|repousse[rz]?|shift|move|reschedule) )?(?:(?:un|une|la|le|ma|mon|the|a|an) )?(${busyName.source})(.*)$`);
const selectSpan = /^(?:(?:de |a |at |from )?#(?: *(?:a|to|[-–—]) *#)?)?$/;
const interval = /^(?:de |from )?# *(?:a|to|[-–—]) *#$/;
const exactDuration = new RegExp(`^(?:de |by )${durationPattern.source}$`);
const knownClock = new RegExp(clockPattern.source, "g");

function kind(name: string) {
  return foldKey(name)
    .replace(/^meetings?$/, "reunion").replace(/^calls?$/, "appel")
    .replace(/^(?:rendez-vous|appointment)$/, "rdv").replace(/^lunch$/, "dejeuner");
}

function spanText(block: BusyTime): string {
  return `${clock(block.start) || "?"}–${clock(block.end) || "?"}`;
}

function localName(key: string, word: string, fr: boolean): string {
  const known: Record<string, string> = {
    reunion: fr ? "Réunion" : "Meeting", appel: fr ? "Appel" : "Call", rdv: fr ? "Rendez-vous" : "Appointment",
    dejeuner: fr ? "Déjeuner" : "Lunch", diner: fr ? "Dîner" : "Dinner", conference: fr ? "Conférence" : "Conference",
  };
  return known[key] ?? word.charAt(0).toUpperCase() + word.slice(1);
}

function uniqueMatch(day: DayPlan, key: string, start?: number, end?: number): BusyTime | undefined {
  const matches = day.busy.filter((entry) => kind(entry.label) === key &&
    (start === undefined || start === entry.start) && (end === undefined || end === entry.end));
  return matches.length === 1 ? matches[0] : undefined;
}

export function changeBusy(text: string, day: DayPlan): DayChange | null {
  const parts = meeting.exec(text);
  if (!parts?.[2]) return null;
  const verb = parts[1] ?? "";
  const key = kind(parts[2]);
  const tail = (parts[3] ?? "").trim();
  const cancel = /(?:est annulee?|annulee?|is cancell?ed|cancell?ed)$/;
  const remove = /^(annul|supprim|retir|enlev|cancel|remove|delete)/.test(verb) || cancel.test(tail);
  const add = /^(ajout|add)/.test(verb);
  const move = Boolean(verb) && !add && !remove;
  const phrase = tail.replace(cancel, "").trim().replace(/^(?:est desormais |est maintenant |is now |now )/, "");
  const times = [...phrase.matchAll(knownClock)].map((hit) => hit[0]);
  const pattern = phrase.replace(knownClock, "#");
  const values = times.map((value, i) => times.length === 2 && i === 0 ? rangeStart(value, times[1]!) : asMinutes(value));
  if (values.some((n) => n === null)) return null;
  const [a, b, c] = values.filter((n): n is number => n !== null);
  const fr = day.lang === "fr";

  if (remove) {
    if (add || !selectSpan.test(pattern)) return null;
    const original = uniqueMatch(day, key, a, b);
    if (!original) return null;
    return {
      changes: { $dayBusy: busyText(day.busy.filter((entry) => entry !== original)) },
      summary: `${original.label} ${spanText(original)} · ${fr ? "Retrait" : "Remove"}`,
    };
  }

  let selected = uniqueMatch(day, key);
  let start: number | null = null;
  let end: number | null = null;
  const delta = move ? exactDuration.exec(phrase) : null;
  if (delta) {
    const minutes = readDuration(delta[1], delta[2], delta[3]);
    if (!minutes || !selected || selected.start === null) return null;
    start = selected.start + minutes;
  } else if (interval.test(pattern)) {
    if (move && /^(?:de|from) # (?:a|to) #$/.test(pattern)) {
      selected = uniqueMatch(day, key, a);
      start = b ?? null;
    } else {
      start = a ?? null;
      end = b ?? null;
      if (!add && !selected) selected = uniqueMatch(day, key, a);
    }
  } else if (/^(?:de |at )?# (?:passe a|est deplacee? a|moves to) #$/.test(pattern)) {
    selected = uniqueMatch(day, key, a);
    start = b ?? null;
  } else if (/^(?:de |at )?# (?:passe a|est deplacee? a|moves to) # *(?:a|to|[-–—]) *#$/.test(pattern)) {
    selected = uniqueMatch(day, key, a);
    start = b ?? null;
    end = c ?? null;
  } else if (/^(?:a |to |passe a |est deplacee? a |moves to )#$/.test(pattern)) {
    start = a ?? null;
  } else return null;

  if (start === null || (!add && !selected)) return null;
  if (end === null && !add && selected && selected.start !== null && selected.end !== null) {
    end = start + selected.end - selected.start;
  }
  if (end === null || start >= end || end >= 1440 || (add && day.busy.length >= 24)) return null;
  if (day.busy.some((entry) => kind(entry.label) === key && entry.start === start && entry.end === end)) return null;
  const label = add ? localName(key, parts[2], fr) : selected!.label;
  const block = { label, start, end };
  const next = add ? [...day.busy, block] : day.busy.map((entry) => entry === selected ? block : entry);
  const before = add ? (fr ? "Ajouter " : "Add ") : "";
  const from = !add && selected ? `${spanText(selected)} → ` : "";
  return { changes: { $dayBusy: busyText(next) }, summary: `${before}${label} ${from}${spanText(block)}` };
}
