/* Follow-up AST argument merging for the 20 Outils when patching an open tool in place. */
import type { ASTNode } from "@openuidev/lang-core";
import type { OutilCustomArgs, OutilId } from "./outilsCatalog";

const strLit = (n?: ASTNode): string | undefined => (n?.k === "Str" ? n.v : undefined);
const numLit = (n?: ASTNode): number | undefined => (n?.k === "Num" ? n.v : undefined);
const arrStrLit = (n?: ASTNode): string[] | undefined => (n?.k === "Arr" ? n.els.flatMap((e) => (e.k === "Str" ? [e.v] : [])) : undefined);
const arrNumLit = (n?: ASTNode): number[] | undefined => (n?.k === "Arr" ? n.els.flatMap((e) => (e.k === "Num" ? [e.v] : [])) : undefined);

const normKey = (s: string): string =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

function mergeByColonKey(oldList: readonly string[], added: readonly string[]): string[] {
  const out = [...oldList];
  const indexByKey = new Map<string, number>();
  oldList.forEach((entry, idx) => {
    const key = normKey(entry.split(":")[0] ?? entry);
    if (key) indexByKey.set(key, idx);
  });
  for (const entry of added) {
    const key = normKey(entry.split(":")[0] ?? entry);
    if (!key) continue;
    const existing = indexByKey.get(key);
    if (existing !== undefined) out[existing] = entry;
    else {
      indexByKey.set(key, out.length);
      out.push(entry);
    }
  }
  return out;
}

function mergeUniqueLabels(oldList: readonly string[], added: readonly string[]): string[] {
  const seen = new Set(oldList.map(normKey));
  const out = [...oldList];
  for (const item of added) {
    const key = normKey(item);
    if (key && !seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

/** Merges newly extracted follow-up args with existing AST args from the open tool call. */
export function mergeExtractedArgs(
  toolId: OutilId,
  prev: readonly ASTNode[],
  next: OutilCustomArgs,
  prompt: string,
): OutilCustomArgs {
  const addMode = /\b(?:ajoute(?:r)?|rajoute(?:r)?|add|plus|also)\b/i.test(prompt);
  if (toolId === "minuteur") {
    return {
      title: next.title ?? strLit(prev[0]),
      minutes: next.minutes ?? numLit(prev[1]),
      ...(next.seconds !== undefined ? { seconds: next.seconds } : {}),
    };
  }
  if (toolId === "routine") {
    return { departure: next.departure ?? strLit(prev[0]), steps: next.steps ?? arrStrLit(prev[1]) };
  }
  if (toolId === "partir") {
    return {
      event: next.event ?? strLit(prev[0]),
      at: next.at ?? strLit(prev[1]),
      mode: next.mode ?? strLit(prev[2]),
      margin: next.margin ?? numLit(prev[3]),
    };
  }
  if (toolId === "sommeil") {
    return { wake: next.wake ?? strLit(prev[0]), mode: next.mode ?? strLit(prev[1]) };
  }
  if (toolId === "rebours") {
    const old = arrStrLit(prev[0]) ?? [];
    return { events: next.events ? mergeByColonKey(old, next.events) : old };
  }
  if (toolId === "enveloppes") {
    const old = arrStrLit(prev[0]) ?? [];
    const prevP = strLit(prev[3]);
    const period = next.period ?? (prevP === "month" || prevP === "week" ? prevP : undefined);
    const envelopes = next.envelopes?.length ? mergeByColonKey(old, next.envelopes) : old;
    return { envelopes, ...(period ? { period } : {}) };
  }
  if (toolId === "addition") {
    return {
      place: next.place ?? strLit(prev[0]),
      people: next.people ?? arrStrLit(prev[1]),
      items: next.items ?? arrStrLit(prev[2]),
      tip: next.tip ?? numLit(prev[3]),
      alreadyPaid: next.alreadyPaid ?? arrNumLit(prev[6]),
    };
  }
  if (toolId === "abonnements") {
    const old = arrStrLit(prev[0]) ?? [];
    return { subs: next.subs?.length ? (addMode ? mergeByColonKey(old, next.subs) : next.subs) : old };
  }
  if (toolId === "tirelire") {
    const prevSaved = numLit(prev[2]) ?? 0;
    const extra = addMode ? /[$€£]?\s*(\d{1,5})\s*(?:[$€£]|eur|euros?|usd|dollars?)?/i.exec(prompt)?.[1] : undefined;
    return {
      goal: next.goal ?? strLit(prev[0]),
      target: addMode ? numLit(prev[1]) : (next.target ?? numLit(prev[1])),
      saved: extra ? prevSaved + Number(extra) : (next.saved ?? prevSaved),
      weekly: next.weekly ?? numLit(prev[3]),
    };
  }
  if (toolId === "courses") {
    const old = arrStrLit(prev[1]) ?? [];
    return {
      title: next.title ?? strLit(prev[0]),
      items: next.items?.length ? (addMode ? mergeUniqueLabels(old, next.items) : next.items) : old,
    };
  }
  if (toolId === "recette") {
    return {
      title: next.title ?? strLit(prev[0]),
      servings: next.servings ?? numLit(prev[1]),
      ingredients: next.ingredients ?? arrStrLit(prev[2]),
      steps: next.steps ?? arrStrLit(prev[3]),
    };
  }
  if (toolId === "eau") {
    return {
      goalMl: next.goalMl ?? numLit(prev[0]),
      drinks: next.drinks ? [...(arrNumLit(prev[1]) ?? []), ...next.drinks] : (arrNumLit(prev[1]) ?? []),
    };
  }
  return next;
}
