import { dayDiff, formatDay, todayIso } from "@/plan/planDates";
import { iconForName, slugId } from "@/plan/planNames";
import { detectLang } from "@/plan/planPrompt";
import { tokenize } from "@/plan/planTokens";
import type { PlanLang, PlanTaskSpec } from "@/plan/planTypes";
import { extractAllDates, extractDateRange, extractTargetDate, parseNumberWord, splitProseSentences, type ParsedDateHit } from "./briefDates";
import { cleanTaskName, explicitDepsIn, extractDurationDays, extractNameForDuration, findMatchingTasks, milestoneNameFrom } from "./briefMatching";

export type FollowUpParseResult =
  | { kind: "delay"; taskId: string; taskName: string; deltaDays: number; targetDateHint?: string; highlightQuote: string }
  | { kind: "ambiguous"; candidateTasks: Array<{ id: string; name: string }>; candidateDeltas: number[]; highlightQuote: string; reason: string }
  | { kind: "contradiction"; taskId?: string; candidateDates: Array<{ iso: string; label: string; quote: string }>; highlightQuote: string; reason: string }
  | { kind: "none" };

export interface ParsedBrief {
  lang: PlanLang;
  title: string;
  start: string;
  targetDate?: string;
  tasks: PlanTaskSpec[];
  quotesByTaskId: Record<string, string>;
  targetQuote?: string;
  inlineFollowUp?: FollowUpParseResult;
}

const MILESTONE_RE = /\b(publication|sortie|diffusion|livraison|lancement|release|launch|ship|shipping|go[- ]?live|milestone|jalon)\b/i;
const NEXT_DAY_RE = /\b(lendemain|jour\s+suivant|next\s+day|day\s+after|following\s+day)\b/i;
const TARGET_ONLY_RE = /\b(objectif|cible|target|deadline|est-ce\s+qu|can\s+we\s+still\s+ship|tenir\s+le|tient\s+le)\b/i;
const ADJUST_RE = /\b(finalement|en\s+plus|de\s+plus|ajouter|ajoute|rajouter|prolonger|allonger|rallonger|retard|retirer|raccourcir|reduire|réduire|en\s+moins|extra|additional|more\s+days?|add\s+|extend|shorten|cut\s+|trim\s+|delay)\b/i;
const SUB_RE = /\b(retirer|retire|raccourcir|raccourcis|reduire|réduire|en\s+moins|de\s+moins|moins|shorten|remove|cut|trim|reduce|fewer|less|minus)\b/i;
const UNCERTAIN_RE = /\b(probablement|peut-etre|peut-être|a\s+confirmer|à\s+confirmer|incertain|probably|maybe|perhaps|tbd|to\s+confirm|uncertain|either)\b/i;
const CONFLICT_RE = /\b(lequel|laquelle|a\s+jour|à\s+jour|contredit|contradiction|ecart|écart|differe|diffère|which\s+one|up\s+to\s+date|current|conflict|mismatch|versus|vs\.?)\b/i;
const ALT_DUR_RE = /\b(\d+|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|one|two|three|four|five|seven|eight|nine|ten)\s*(?:ou|or|à|to|[–—-])\s*(\d+|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|one|two|three|four|five|seven|eight|nine|ten)\s*(?:(?:extra|more|additional|fewer|less)\s+)?(jours?|j\b|days?|d\b)/i;

/** Parses an arbitrary FR/EN project brief into structured tasks, dates, target date, and optional inline follow-up. */
export function parseProjectBrief(text: string, prompt?: string): ParsedBrief {
  const combined = prompt ? `${text}\n${prompt}` : text;
  const lang = detectLang(tokenize(combined));
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const firstLine = lines[0] ?? "";
  let title = lang === "fr" ? "Planning projet" : "Project plan";
  let bodyLines = lines;
  if (firstLine && firstLine.length <= 64 && !extractDateRange(firstLine) && !extractDurationDays(firstLine) && !MILESTONE_RE.test(firstLine) && !TARGET_ONLY_RE.test(firstLine)) {
    title = firstLine.replace(/^#+\s*/, "").trim();
    bodyLines = lines.slice(1);
  }
  const sentences = splitProseSentences(bodyLines.join("\n") || text);
  let start: string | null = null;
  const tasks: PlanTaskSpec[] = [];
  const taken = new Set<string>();
  const quotesByTaskId: Record<string, string> = {};
  let inlineFollowUp: FollowUpParseResult | undefined;
  let lastNonFixedId: string | null = null;

  for (const sentence of sentences) {
    if (TARGET_ONLY_RE.test(sentence) && !extractDateRange(sentence) && !extractDurationDays(sentence)) continue;
    if (tasks.length > 0 && ADJUST_RE.test(sentence)) {
      const parsedAdj = parseFollowUpMessage(sentence, tasks, { startDate: start ?? undefined, lang });
      if (parsedAdj.kind !== "none") {
        inlineFollowUp = parsedAdj;
        continue;
      }
    }
    const fallbackStart: string | undefined = start ?? undefined;
    const range = extractDateRange(sentence, fallbackStart);
    const dur = range ? null : extractDurationDays(sentence);
    const singleDates: ParsedDateHit[] = range ? [] : extractAllDates(sentence, fallbackStart);
    if (!start && range) start = range.startIso;
    if (!start && singleDates[0]) start = singleDates[0].iso;

    if (range) {
      const name = cleanTaskName(sentence.slice(0, range.start), lang) || (lang === "fr" ? "Étape 1" : "Phase 1");
      const id = slugId(name, taken);
      taken.add(id);
      const after = explicitDepsIn(sentence, tasks);
      tasks.push({ id, name, days: range.days, after, status: "todo", icon: iconForName(name), fixed: false, ...(after.length > 0 ? { overlaps: {} } : {}) });
      quotesByTaskId[id] = sentence;
      lastNonFixedId = id;
      continue;
    }

    if (dur) {
      const name = extractNameForDuration(sentence, dur.matchStart, dur.matchEnd, lang) || (lang === "fr" ? `Étape ${tasks.length + 1}` : `Step ${tasks.length + 1}`);
      const id = slugId(name, taken);
      taken.add(id);
      const explicit = explicitDepsIn(sentence, tasks);
      const isParallel = /\b(en\s+parall[èe]le|in\s+parallel|alongside|simultan[ée]ment)\b/i.test(sentence);
      const prevTask = tasks.find((t) => t.id === lastNonFixedId);
      const after = explicit.length > 0 ? explicit : isParallel ? (prevTask ? [...prevTask.after] : []) : lastNonFixedId ? [lastNonFixedId] : [];
      tasks.push({ id, name, days: Math.max(1, Math.min(365, dur.days)), after, status: "todo", icon: iconForName(name), fixed: false, ...(after.length > 0 ? { overlaps: {} } : {}) });
      quotesByTaskId[id] = sentence;
      lastNonFixedId = id;
      continue;
    }

    if (MILESTONE_RE.test(sentence) || NEXT_DAY_RE.test(sentence)) {
      const explicit = explicitDepsIn(sentence, tasks);
      const deps = explicit.length > 0 ? explicit : lastNonFixedId ? [lastNonFixedId] : [];
      const existing = tasks.find((t) => t.fixed);
      if (existing) {
        for (const dep of deps) if (!existing.after.includes(dep)) existing.after.push(dep);
        quotesByTaskId[existing.id] = `${quotesByTaskId[existing.id] ?? ""} ${sentence}`.trim();
      } else {
        const name = milestoneNameFrom(sentence, combined, lang);
        const id = slugId(name, taken);
        taken.add(id);
        tasks.push({ id, name, days: 1, after: deps, status: "todo", icon: "flag", fixed: true });
        quotesByTaskId[id] = sentence;
      }
    }
  }

  const resolvedStart = start ?? todayIso();
  const targetQuote = splitProseSentences(combined).find((s) => TARGET_ONLY_RE.test(s));
  const targetDate = extractTargetDate(combined, resolvedStart);
  return { lang, title, start: resolvedStart, targetDate, tasks, quotesByTaskId, targetQuote, ...(inlineFollowUp ? { inlineFollowUp } : {}) };
}

/** Parses a follow-up message into a concrete delay, structured ambiguity, date contradiction, or none. */
export function parseFollowUpMessage(
  text: string,
  existingTasks: readonly PlanTaskSpec[],
  options?: { startDate?: string; lang?: PlanLang },
): FollowUpParseResult {
  const clean = text.trim();
  if (!clean) return { kind: "none" };
  const lang = options?.lang ?? detectLang(tokenize(clean));
  const sentences = splitProseSentences(clean);
  const targetDateHint = extractTargetDate(clean, options?.startDate);

  // 1. Date contradiction check (2+ distinct non-range dates)
  const hasRange = extractDateRange(clean, options?.startDate) !== null;
  const allDates = hasRange ? [] : extractAllDates(clean, options?.startDate);
  const uniqueIsos = [...new Set(allDates.map((d) => d.iso))];
  if (uniqueIsos.length >= 2 && (CONFLICT_RE.test(clean) || !extractDurationDays(clean))) {
    const candidateDates = uniqueIsos.map((iso) => ({
      iso,
      label: formatDay(iso, lang, true),
      quote: sentences.find((s) => extractAllDates(s, options?.startDate).some((d) => d.iso === iso)) ?? clean,
    }));
    const matched = findMatchingTasks(clean, existingTasks, false);
    return {
      kind: "contradiction",
      ...(matched[0] ? { taskId: matched[0].id } : {}),
      candidateDates,
      highlightQuote: clean,
      reason: lang === "fr" ? "Deux dates différentes sont mentionnées pour la même étape." : "Two conflicting dates are mentioned for the same task.",
    };
  }

  // 2. Ambiguous duration or ambiguous target task
  const altMatch = ALT_DUR_RE.exec(clean);
  const candidateDeltas: number[] = [];
  if (altMatch?.[1] && altMatch[2]) {
    const a = parseNumberWord(altMatch[1]);
    const b = parseNumberWord(altMatch[2]);
    if (a !== null && b !== null) candidateDeltas.push(...(a === b ? [a] : [a, b]));
  } else {
    const singleDur = extractDurationDays(clean);
    if (singleDur) candidateDeltas.push(singleDur.days);
  }
  const matchedTasks = findMatchingTasks(clean, existingTasks, false);
  const sign = SUB_RE.test(clean) ? -1 : 1;

  if (candidateDeltas.length > 1 || matchedTasks.length > 1 || (UNCERTAIN_RE.test(clean) && candidateDeltas.length >= 1 && matchedTasks.length === 0)) {
    const candidateTasks = (matchedTasks.length > 0 ? matchedTasks : existingTasks.filter((t) => !t.fixed)).map((t) => ({ id: t.id, name: t.name }));
    const deltas = (candidateDeltas.length > 0 ? candidateDeltas : [1, 2]).map((d) => d * sign);
    return {
      kind: "ambiguous",
      candidateTasks,
      candidateDeltas: deltas,
      highlightQuote: sentences[0] ?? clean,
      reason: lang === "fr" ? "La durée ou l’étape concernée reste à confirmer." : "The duration or affected task still needs confirmation.",
    };
  }

  // 3. Concrete delay / adjustment
  const deltaSentence = sentences.find((s) => extractDurationDays(s) !== null && !TARGET_ONLY_RE.test(s)) ?? clean;
  const dur = extractDurationDays(deltaSentence);
  const task = matchedTasks[0];
  if (dur && task) {
    return { kind: "delay", taskId: task.id, taskName: task.name, deltaDays: sign * dur.days, ...(targetDateHint ? { targetDateHint } : {}), highlightQuote: deltaSentence };
  }

  // 4. Single explicit end date shift for a known task
  if (uniqueIsos.length === 1 && uniqueIsos[0] && task && options?.startDate && uniqueIsos[0] !== targetDateHint) {
    const impliedDays = dayDiff(options.startDate, uniqueIsos[0]) + 1;
    if (impliedDays >= 1 && impliedDays !== task.days) {
      return { kind: "delay", taskId: task.id, taskName: task.name, deltaDays: impliedDays - task.days, ...(targetDateHint ? { targetDateHint } : {}), highlightQuote: sentences[0] ?? clean };
    }
  }

  return { kind: "none" };
}
