import { findStartDate } from "./planStart";
import { durationAt, hasKey, hasPair, hasUnresolvedDays, splitClauses, splitSentences, tokenize, type Token } from "./planTokens";
export { findStartDate } from "./planStart";
import type { PlanLang, PlanTaskSpec, TaskStatus } from "./planTypes";
import { iconForName, slugId } from "./planNames";

export interface ParsedPlan {
  lang: PlanLang;
  title: string;
  start: string;
  tasks: PlanTaskSpec[];
}

const STOP = new Set([
  "a", "au", "aux", "apres", "aussi", "avec", "avant", "ce", "cette", "d", "de", "des", "du", "dans", "en", "enfin",
  "et", "faire", "fais", "il", "j", "je", "l", "la", "le", "les", "leur", "ma", "mais", "me", "mes", "mon", "nous",
  "on", "ou", "par", "parallele", "parallelement", "pendant", "plus", "pour", "prepare", "preparer", "prevois",
  "prevoir", "qu", "que", "qui", "sa", "se", "ses", "son", "sur", "ta", "tes", "ton", "un", "une", "vos", "votre",
  "y", "ajoute", "ajouter", "commence", "commencer", "abord", "seulement", "planifie", "planifier", "organise",
  "organiser", "faut", "environ", "an", "and", "after", "also", "as", "at", "be", "before", "by", "do", "for",
  "from", "in", "into", "is", "it", "my", "of", "on", "once", "only", "or", "our", "over", "plan", "prepare",
  "run", "start", "starting", "the", "to", "with", "add", "first", "finally", "next", "schedule", "parallel",
  "same", "time", "while", "meanwhile", "simultaneously", "simultanement", "about", "around", "est", "sont",
  "is", "are", "lance", "lancer", "launch", "dure", "durera", "takes", "take", "lasting", "long",
]);
const AFTER_KEYS = ["apres", "after", "once", "following", "suite"];
const PARALLEL_KEYS = ["parallele", "parallelement", "parallel", "meanwhile", "simultanement", "simultaneously", "alongside"];
/** Launch nouns reused verbatim as the milestone name ("Livraison après la recette" → Livraison). */
const MILESTONE_NOUNS = ["sortie", "livraison", "publication", "release", "launch", "delivery"];
const LAUNCH_KEYS = ["delivery", "lance", "lancer", "lancement", "lancons", "lancez", "sortie", "sortir", "release", "launch", "launching", "ship", "livraison", "livrer", "publication", "publier"];
const DONE_KEYS = ["termine", "terminee", "termines", "terminees", "fini", "finie", "fait", "faite", "done", "finished", "complete", "completed"];
const DOING_KEYS = ["commence", "demarre", "started", "ongoing", "underway"];
const FR_MARKERS = ["jours", "jour", "semaine", "semaines", "puis", "apres", "avec", "pour", "les", "des", "une", "mon", "prepare", "planifie", "lance", "lancement", "sortie", "seulement", "aussi", "parallele", "ensuite", "et", "le", "la", "du", "de"];
const EN_MARKERS = ["days", "day", "week", "weeks", "then", "after", "with", "for", "the", "my", "prepare", "plan", "launch", "release", "only", "also", "parallel", "and", "of", "a"];

export function detectLang(tokens: readonly Token[]): PlanLang {
  const fr = tokens.filter((token) => FR_MARKERS.includes(token.key)).length;
  const en = tokens.filter((token) => EN_MARKERS.includes(token.key)).length;
  return fr > en ? "fr" : "en";
}

function eligible(token: Token | undefined): boolean {
  return token !== undefined && token.sep === "" && token.num === null && !STOP.has(token.key) && token.key.length > 1;
}

function displayName(words: readonly Token[]): string {
  const raw = words.map((token) => token.raw).join(" ");
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** Name run closest before the number, else the run right after the unit ("a 5-day video", "2 jours de cadrage"). */
function nameAround(tokens: readonly Token[], from: number, numIndex: number): Token[] {
  const before: Token[] = [];
  for (let k = numIndex - 1; k >= from; k -= 1) {
    const token = tokens[k];
    if (!token || !eligible(token)) {
      if (before.length > 0) break;
      continue;
    }
    before.unshift(token);
    if (before.length === 3) break;
  }
  if (before.length > 0) return before;
  const after: Token[] = [];
  let k = numIndex + 2;
  while (["de", "d", "of", "du"].includes(tokens[k]?.key ?? "")) k += 1;
  for (let token = tokens[k]; token && eligible(token) && after.length < 3; token = tokens[k]) {
    after.push(token);
    k += 1;
  }
  return after;
}

function stem(key: string): string {
  return key.endsWith("s") || key.endsWith("x") ? key.slice(0, -1) : key;
}

function matchTask(key: string, tasks: readonly PlanTaskSpec[]): PlanTaskSpec | undefined {
  const wanted = stem(key);
  return tasks.find((task) => task.name.split(" ").some((word) => {
    const k = stem(tokenize(word)[0]?.key ?? "");
    return k === wanted || (wanted.length >= 4 && k.startsWith(wanted)) || (k.length >= 4 && wanted.startsWith(k));
  }));
}

function refsIn(tokens: readonly Token[], tasks: readonly PlanTaskSpec[]): string[] {
  const at = tokens.findIndex((token) => AFTER_KEYS.includes(token.key));
  if (at < 0) return [];
  const ids: string[] = [];
  for (let k = at + 1; k < tokens.length; k += 1) {
    const token = tokens[k];
    if (durationAt(tokens, k) !== null || !token) break;
    if (!eligible(token)) continue;
    const hit = matchTask(token.key, tasks);
    if (hit && !ids.includes(hit.id)) ids.push(hit.id);
  }
  return ids;
}

function statusIn(tokens: readonly Token[]): TaskStatus | null {
  if (hasKey(tokens, DONE_KEYS)) return "done";
  if (hasKey(tokens, DOING_KEYS) || hasPair(tokens, "en", "cours") || hasPair(tokens, "in", "progress")) return "doing";
  return null;
}

function isParallel(tokens: readonly Token[]): boolean {
  return hasKey(tokens, PARALLEL_KEYS) || (hasPair(tokens, "meme", "temps")) || hasPair(tokens, "same", "time");
}

export function countDurations(tokens: readonly Token[]): number {
  return tokens.reduce((sum, _token, index) => sum + (durationAt(tokens, index) !== null ? 1 : 0), 0);
}

const MILESTONE_NAMES: Record<PlanLang, string> = { fr: "Sortie", en: "Launch" };

function defaultTasks(lang: PlanLang): PlanTaskSpec[] {
  const names = lang === "fr" ? ["Cadrage", "Prototype", "Tests", "Film"] : ["Scoping", "Prototype", "Testing", "Film"];
  const rows: Array<[number, number]> = [[2, -1], [5, 0], [3, 1], [6, 0]];
  const ids = names.map((name) => slugId(name, new Set()));
  return rows.map(([days, dep], index) => {
    const name = names[index] ?? "";
    return { id: ids[index] ?? name, name, days, after: dep >= 0 ? [ids[dep] ?? ""] : [], status: "todo", icon: iconForName(name), fixed: false };
  });
}

/**
 * Natural-language plan parser (FR/EN). Tasks come from "<name> N jours" or "a N-day <name>" mentions;
 * "puis/then" chains, "après X" sets explicit predecessors, "en parallèle" keeps the chain tail.
 * A launch word adds a fixed one-day milestone after the referenced (or final) tasks.
 */
export function parsePlanPrompt(prompt: string, today: string): ParsedPlan | null {
  if (hasUnresolvedDays(prompt)) return null;
  const tokens = tokenize(prompt);
  const lang = detectLang(tokens);
  const used = new Set<number>();
  const start = findStartDate(prompt, tokens, today, used) ?? today;
  const live = tokens.map((token, index) => (used.has(index) ? { ...token, key: "", raw: "", num: null } : token));
  const tasks: PlanTaskSpec[] = [];
  const taken = new Set<string>();
  let chainTail: PlanTaskSpec | null = null;
  let milestoneRefs: string[] = [];
  const wantsLaunch = hasKey(tokens, LAUNCH_KEYS);

  for (const sentence of splitSentences(live)) {
    let pendingRefs: string[] = [];
    let pendingParallel = false;
    let branchTail: PlanTaskSpec | null = null;
    let parallelEnds: string[] = [];
    const sentenceLaunch = hasKey(sentence, LAUNCH_KEYS) && countDurations(sentence) === 0;
    for (const clause of splitClauses(sentence)) {
      const words = clause.tokens;
      const durations: Array<{ at: number; days: number }> = [];
      words.forEach((_token, index) => {
        const days = durationAt(words, index);
        if (days !== null) durations.push({ at: index, days });
      });
      const refs = refsIn(words, tasks);
      const parallel = isParallel(words);
      const status = statusIn(words);
      if (durations.length === 0) {
        if (refs.length > 0) pendingRefs = refs;
        pendingParallel = pendingParallel || parallel;
        if (sentenceLaunch && refs.length > 0) milestoneRefs = refs;
        if (status) {
          for (const token of words) {
            const hit = eligible(token) ? matchTask(token.key, tasks) : undefined;
            if (hit) hit.status = status;
          }
        }
        continue;
      }
      const siblings = (parallel || pendingParallel) && durations.length > 1;
      const main = chainTail as PlanTaskSpec | null;
      const branch = branchTail as PlanTaskSpec | null;
      const continuation = parallelEnds.length > 0 ? parallelEnds : branch ? [branch.id] : main ? [main.id] : [];
      const shared = clause.sequential ? continuation : main ? [...main.after] : [];
      const joined = !siblings && clause.sequential ? parallelEnds : [];
      const created: string[] = [];
      let from = 0;
      for (const { at, days } of durations) {
        if (days < 1 || days > 365) return null;
        const nameTokens = nameAround(words, from, at);
        from = at + 2;
        if (nameTokens.length === 0) return null;
        const name = displayName(nameTokens);
        const id = slugId(name, taken);
        taken.add(id);
        const explicit = refs.length > 0 ? refs : pendingRefs;
        const inParallel = parallel || pendingParallel;
        const tail: PlanTaskSpec | null = chainTail;
        const fork = explicit.length > 0 && tail !== null && !explicit.includes(tail.id);
        const after = explicit.length > 0 ? explicit : siblings ? shared : joined.length ? joined
          : branchTail ? [branchTail.id] : inParallel ? (tail ? [...tail.after] : []) : tail ? [tail.id] : [];
        const task: PlanTaskSpec = {
          id, name, days, after: after.filter((dep) => dep !== id),
          status: status ?? "todo", icon: iconForName(name), fixed: false,
        };
        tasks.push(task);
        created.push(id);
        if (inParallel || fork || branchTail) branchTail = task;
        else chainTail = task;
      }
      parallelEnds = siblings ? created : [];
      pendingRefs = [];
      pendingParallel = false;
    }
  }

  const planWords = hasKey(tokens, ["planifie", "planning", "plan", "roadmap", "retroplanning", "gantt", "kanban", "jalons", "milestones", "etapes", "steps"]);
  if (tasks.length === 0) {
    if (!(wantsLaunch && planWords)) return null;
    tasks.push(...defaultTasks(lang));
    tasks.forEach((task) => taken.add(task.id));
  }
  const hasMilestone = tasks.some((task) => LAUNCH_KEYS.includes(tokenize(task.name)[0]?.key ?? ""));
  if (wantsLaunch && !hasMilestone) {
    const noun = tokens.find((token) => MILESTONE_NOUNS.includes(token.key));
    const name = noun ? displayName([noun]) : MILESTONE_NAMES[lang];
    const successors = new Set(tasks.flatMap((task) => task.after));
    const sinks = tasks.filter((task) => !successors.has(task.id)).map((task) => task.id);
    tasks.push({
      id: slugId(name, taken), name, days: 1, after: milestoneRefs.length > 0 ? milestoneRefs : sinks,
      status: "todo", icon: "flag", fixed: true,
    });
  }
  const title = lang === "fr" ? (wantsLaunch ? "Lancement" : "Projet") : wantsLaunch ? "Launch" : "Project";
  return { lang, title, start, tasks };
}

const TRAVEL_KEYS = ["voyage", "vacances", "trip", "travel", "vol", "flight", "hotel", "itinerary", "itineraire", "marathon", "semi", "run", "running", "budget"];

/** Strict gate so existing starters (travel, running, budget…) keep their own flows. */
export function isPlanPrompt(prompt: string): boolean {
  const tokens = tokenize(prompt);
  if (hasKey(tokens, TRAVEL_KEYS) || hasKey(tokens, ["storyboard"])) return false;
  const durations = countDurations(tokens);
  const planWords = hasKey(tokens, ["planifie", "planning", "plan", "roadmap", "retroplanning", "gantt", "kanban", "jalons", "milestones", "projet", "project"]);
  if (durations >= 2) return true;
  // A single "5-day launch plan" stays with the universal day planner; no duration uses the launch template.
  return durations === 0 && hasKey(tokens, LAUNCH_KEYS) && planWords;
}
