import { foldKey } from "@/plan/planTokens";
import type { PlanLang, PlanTaskSpec } from "@/plan/planTypes";
import { parseNumberWord } from "./briefDates";

const LEAD_ARTICLES = /^(?:(?:il\s+faut|il\s+faudra|prevoir|prévoir|compter|puis|ensuite|enfin|et|then|next|finally|and)(?:\s+|$))*(?:(?:le|la|les|l'|un|une|des|du|de\s+la|de\s+l'|the|a|an)(?:\s+|$))*/i;

const SYNONYM_STEMS: Record<string, string> = {
  test: "test", tests: "test", testing: "test", qa: "test", recette: "test",
  prepar: "prepar", preparation: "prepar", preparer: "prepar", prep: "prepar",
  repetit: "repetit", repetition: "repetit", repetitions: "repetit", rehearsal: "repetit", rehearsals: "repetit",
  montag: "montag", montage: "montag", edit: "montag", editing: "montag",
  diffus: "diffus", diffusion: "diffus", broadcast: "diffus",
  publicat: "sortie", publication: "sortie", sortie: "sortie", launch: "sortie", release: "sortie",
};

export function canonicalStem(word: string): string {
  const folded = foldKey(word).replace(/[^a-z0-9]/g, "");
  const trimmed = folded.length > 3 && (folded.endsWith("s") || folded.endsWith("x")) ? folded.slice(0, -1) : folded;
  if (SYNONYM_STEMS[folded]) return SYNONYM_STEMS[folded];
  if (SYNONYM_STEMS[trimmed]) return SYNONYM_STEMS[trimmed];
  for (const [k, v] of Object.entries(SYNONYM_STEMS)) {
    if (k.length >= 5 && trimmed.startsWith(k)) return v;
  }
  return trimmed;
}

export function taskMatchesTokens(task: PlanTaskSpec, text: string): boolean {
  const textStems = new Set(foldKey(text).split(/[^a-z0-9]+/).filter((w) => w.length >= 2).map(canonicalStem));
  const words = [...foldKey(task.name).split(/[^a-z0-9]+/), ...foldKey(task.id).split(/[^a-z0-9]+/)].filter((w) => w.length >= 2);
  for (const word of words) {
    const stem = canonicalStem(word);
    if (textStems.has(stem)) return true;
    for (const candidate of textStems) {
      if (stem.length >= 4 && candidate.length >= 4 && (stem.startsWith(candidate) || candidate.startsWith(stem))) return true;
    }
  }
  return false;
}

export function findMatchingTasks(text: string, tasks: readonly PlanTaskSpec[], includeFixed = false): PlanTaskSpec[] {
  return (includeFixed ? tasks : tasks.filter((t) => !t.fixed)).filter((task) => taskMatchesTokens(task, text));
}

export function extractDurationDays(sentence: string): { days: number; matchStart: number; matchEnd: number } | null {
  const re = /\b(\d+|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|quinze|vingt|trente|one|two|three|four|five|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|a|an)(?:(?<=\d)[‐‑-]?|\s+)(?:(?:extra|more|additional|fewer|less|business|working|calendar)\s+)?(jours?|journ[ée]es?|j\b|days?|d\b|semaines?|weeks?)(?!\p{L})/iu;
  const m = re.exec(sentence);
  if (!m?.[1] || !m[2] || m.index === undefined) return null;
  const n = parseNumberWord(m[1]);
  if (n === null || n < 1) return null;
  const unit = foldKey(m[2]);
  return { days: n * (unit.startsWith("sem") || unit.startsWith("week") ? 7 : 1), matchStart: m.index, matchEnd: m.index + m[0].length };
}

export function cleanTaskName(raw: string, lang: PlanLang): string {
  let s = raw.replace(/^[\s#*\-–—:•]+/, "").replace(/[\s:;,.\-–—]+$/, "");
  s = s.replace(LEAD_ARTICLES, "")
    .replace(/\b(?:dure|durera|prend|prendra|takes?|lasting|lasts?|runs?|needs?|a\s+partir|à\s+partir|des\s+le|dès\s+le|starting|from|pendant|for)\b.*$/i, "")
    .replace(/\b(?:le|du|on)\s+\d{1,2}\b.*$/i, "")
    .trim();
  s = s.replace(/^(?:pour|for|de|d'|of)\s+/i, "").trim();
  if (/^prepar(?:er|ation)\b/.test(foldKey(s))) return lang === "fr" ? "Préparation" : "Preparation";
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
}

export function extractNameForDuration(sentence: string, start: number, end: number, lang: PlanLang): string {
  const before = cleanTaskName(sentence.slice(0, start), lang);
  if (before && before.length <= 42 && !/^(?:il\s+faut|we\s+need|allow|budget)$/i.test(before)) return before;
  const afterRaw = sentence.slice(end).replace(/\b(?:apres|après|after|avant|before|pendant|during|en\s+parallele|en\s+parallèle|in\s+parallel)\b.*$/i, "").trim();
  return cleanTaskName(afterRaw, lang) || before;
}

export function milestoneNameFrom(sentence: string, fullText: string, lang: PlanLang): string {
  const f = foldKey(sentence);
  if (f.includes("diffusion")) return "Diffusion";
  if (f.includes("livraison")) return "Livraison";
  if (f.includes("publication")) return foldKey(fullText).includes("sortie") ? "Sortie" : "Publication";
  if (f.includes("sortie")) return "Sortie";
  if (f.includes("delivery")) return "Delivery";
  if (f.includes("release")) return "Release";
  if (f.includes("launch")) return "Launch";
  return lang === "fr" ? "Sortie" : "Release";
}

export function explicitDepsIn(sentence: string, tasks: readonly PlanTaskSpec[]): string[] {
  const depClause = /(?:apres|après|after|attendre\s+la\s+fin\s+(?:de|des|du)|wait(?:ing)?\s+for|following|suite\s+[àa]|lendemain\s+de(?:\s+la\s+fin\s+(?:de|des|du))?)(.+)$/i.exec(sentence);
  return depClause?.[1] ? findMatchingTasks(depClause[1], tasks, false).map((t) => t.id) : [];
}
