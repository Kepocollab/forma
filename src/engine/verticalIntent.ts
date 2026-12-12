import { walkAST } from "@openuidev/lang-core";
import { readRefineProgram } from "./refineLists";

export const MISSING_DAY_MEASURE = "intent: The user asked to change a number of days by dragging a vertical plot. Use a DayMeasure bound to a declared numeric $state with keyboard and touch support. Replace the mismatched chart or slider.";

export function asksForVerticalDays(prompt: string): boolean {
  const request = prompt.slice(0, 900).normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const day = /\b(days?|jours?|journees?)\b/.test(request);
  const graph = /\b(graphs?|charts?|bars?|columns?|graphiques?|barres?|colonnes?)\b/.test(request);
  const vertical = /\b(verticale?s?|haut (?:en|vers le) bas|bas (?:en|vers le) haut|up (?:and|or|\/) down|down and up)\b/.test(request);
  const gesture = /\b(drag\w*|gliss\w*|tir\w*|manipul\w*|ajout\w*|add\w*|retir\w*|remov\w*|adjust\w*|ajust\w*)\b/.test(request);
  const exclusion = /\b(?:without|no|sans|pas de)\s+(?:(?:a|an|un|une|de)\s+)?(?:vertical\w*|graphiques?|graphs?|charts?)\b/.test(request);
  return day && graph && vertical && gesture && !exclusion;
}

export function hasVerticalDayControl(code: string): boolean {
  const program = readRefineProgram(code);
  const seen = new Set<string>();
  let found = false;
  function follow(name: string) {
    const entry = program.get(name);
    if (!entry || seen.has(name) || found) return;
    seen.add(name);
    walkAST(entry.node, node => {
      if (node.k === "Ref") follow(node.n);
      if (node.k === "Comp" && node.name === "DayMeasure" && node.args[1]?.k === "StateRef") {
        const state = node.args[1].n;
        const binding = program.get(state.startsWith("$") ? state : "$" + state);
        found ||= binding?.node.k === "Num" && Number.isFinite(binding.node.v);
      }
    });
  }
  follow("root");
  return found;
}
