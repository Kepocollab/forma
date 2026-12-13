import { durationAt, hasUnresolvedDays, tokenize, type Token } from "./planTokens";

const ADD = ["ajoute", "ajouter", "rajoute", "rajouter", "insere", "inserer", "add", "insert", "append"];
const MORE = ["allonge", "allonger", "prolonge", "prolonger", "augmente", "increase", "extend", "lengthen"];
const LESS = ["retire", "retirer", "enleve", "enlever", "raccourcis", "raccourcir", "reduis", "reduire", "reduce", "shorten", "remove", "cut", "trim", "diminue"];
const SET = ["change", "corrige", "corriger", "remplace", "passe", "passer", "mets", "met", "fixe", "regle", "set", "make", "update", "fix", "correct"];
export const TASK_MARKERS = ["tache", "task", "etape", "step", "phase"];
const RELATION = ["after", "apres", "before", "avant", "between", "entre"];
const FILLER = new Set(["un", "une", "le", "la", "les", "l", "d", "de", "des", "du", "a", "an", "the", "of", "for", "pour", "pendant"]);
const DESTINATION = ["a", "au", "aux", "to"];

export type PlanCommand =
  | { kind: "add-task"; tokens: Token[]; at: number; days: number }
  | { kind: "duration"; tokens: Token[]; days: number; op: "add" | "subtract" | "set"; previous?: number; skip: number[] }
  | { kind: "question" | "ambiguous" | "none" };

/** Classifies a typed command, not facts found inside an attached source. */
export function classifyPlanCommand(instruction: string): PlanCommand {
  const clean = instruction.trim().replace(/^(?:(?:please|can you|could you|peux-tu|pourrais-tu|stp)[\s,]+)+/iu, "");
  const tokens = tokenize(clean);
  const command = tokens[0]?.key ?? "";
  const amounts = tokens.flatMap((_token, at) => {
    const days = durationAt(tokens, at);
    return days === null ? [] : [{ at, days }];
  });
  if (/^(?:does|do|is|are|how long|how many|what|est[- ]ce|combien|quelle est|la durée est-elle)\b/iu.test(clean)) return { kind: "question" };
  const adding = ADD.includes(command);
  const relative = MORE.includes(command) || LESS.includes(command);
  const setting = SET.includes(command);
  const first = amounts[0], second = amounts[1];
  const declaredTask = adding && tokens.some(token => TASK_MARKERS.includes(token.key));
  if (!first) return { kind: declaredTask ? "ambiguous" : "none" };
  if (!adding && !relative && !setting) return { kind: "none" };
  if (amounts.some(amount => !Number.isInteger(amount.days) || amount.days < 1 || amount.days > 365)) return { kind: "ambiguous" };

  if (setting && second && amounts.length === 2 &&
    tokens.slice(1, first.at).some(token => ["from", "de"].includes(token.key)) &&
    second.at === first.at + 3 && DESTINATION.includes(tokens[second.at - 1]?.key ?? "")) {
    return { kind: "duration", tokens, days: second.days, op: "set", previous: first.days,
      skip: [first.at, first.at + 1, second.at, second.at + 1] };
  }
  if (amounts.length !== 1 || hasUnresolvedDays(clean)) return { kind: "ambiguous" };
  if (adding) {
    const before = tokens.slice(1, first.at).some(token => token.sep === "" && !FILLER.has(token.key));
    if (declaredTask || (before && tokens.slice(first.at + 2).some(token => RELATION.includes(token.key)))) {
      return { kind: "add-task", tokens, ...first };
    }
    if (!DESTINATION.includes(tokens[first.at + 2]?.key ?? "")) return { kind: "ambiguous" };
  }
  return { kind: "duration", tokens, days: first.days, op: setting ? "set" : LESS.includes(command) ? "subtract" : "add",
    skip: [first.at, first.at + 1] };
}
