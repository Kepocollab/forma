/**
 * Universal instant parser: free `A vs B vs C` comparisons and free `N-week` / `N-day` plans
 * become complete OpenUI Lang surfaces instantly. Mirrored byte-for-byte by
 * `engine-rs/src/scenarios/universal.rs`. Housing and travel prompts are excluded.
 */
export interface UniversalInstantProgram { id: "universal-compare" | "universal-plan"; title: string; code: string }
const TRAVEL_WORDS = ["trip", "trips", "travel", "travels", "traveling", "travelling", "vacation", "vacations", "holiday", "holidays", "flight", "flights", "itinerary", "itineraries", "hotel", "hotels", "destination", "destinations", "voyage", "voyages", "getaway", "getaways", "tour", "tours"];
const HOUSING_PHRASES = ["mortgage", "housing", "home equity", "down payment", "buy a home", "buying a home", "rent vs buy"];
const LEAD_VERBS = new Set(["compare", "comparing", "weigh", "weighing", "evaluate", "assess", "consider", "choose", "pick", "decide", "comparer", "comparez", "compare-moi", "choisir", "choisis", "j’hésite", "j'hésite"]);
const FR_MARKERS = new Set(["entre", "contre", "et", "ou", "pour", "avec", "comparer", "comparez", "compare-moi", "choisir", "choisis", "j’hésite", "j'hésite"]);
const LEAD_FILLER = new Set(["please", "plan", "make", "create", "build", "design", "draft", "prepare", "give", "show", "help", "i", "want", "need", "a", "an", "the", "my", "for", "me"]);
const cleanToken = (token: string): string => token.trim().replace(/^[\s.,;:!?()[\]{}"'`]+|[\s.,;:!?()[\]{}"'`]+$/g, "");
const rawTokens = (text: string): string[] => text.split(/\s+/u).filter((token) => token.length > 0);
const lowerClean = (token: string): string => cleanToken(token).toLowerCase();
const escapeQuoted = (text: string): string => text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\n\r\t]/g, " ");
const capitalizeFirst = (text: string): string => (text.length > 0 ? text.charAt(0).toUpperCase() + text.slice(1) : text);
function titlePart(part: string): string {
  if (part.length > 1 && part.toUpperCase() === part && /\p{L}/u.test(part)) return part;
  const laterUpper = [...part].slice(1).some((ch) => ch.toUpperCase() === ch && ch.toLowerCase() !== ch);
  return laterUpper ? capitalizeFirst(part) : capitalizeFirst(part.toLowerCase());
}
const titleWord = (word: string): string => word.split("-").map(titlePart).join("-");
function isRentBuy(joined: string, set: ReadonlySet<string>): boolean {
  if (set.has("louer") && set.has("acheter")) return true;
  const padded = ` ${joined} `; if (HOUSING_PHRASES.some((phrase) => padded.includes(` ${phrase} `))) return true;
  return ["rent", "renting", "rental", "rentals"].some((w) => set.has(w)) && ["buy", "buying", "buys"].some((w) => set.has(w));
}
interface Comparison { candidates: string[]; purpose: string; lang: "fr" | "en" }
function compareCandidates(prompt: string): Comparison | null {
  const comma = prompt.indexOf(",");
  const topicFirst = comma > 0 && /^(for|pour)\s/i.test(prompt);
  const tokens = rawTokens(topicFirst ? `${prompt.slice(comma + 1)} ${prompt.slice(0, comma)}` : prompt);
  const words = tokens.map(lowerClean);
  const prefixes = ["which is better", "who is better", "should i", "can you", "could you", "peux-tu", "pouvez-vous", "please", "qui", "que", "lequel", "laquelle"];
  const prefix = prefixes.find(phrase => phrase === words.slice(0, phrase.split(" ").length).join(" "));
  let start = prefix?.split(" ").length ?? 0;
  const explicit = LEAD_VERBS.has(words[start] ?? "") || prefix?.endsWith("better") === true;
  if (explicit) {
    if (LEAD_VERBS.has(words[start] ?? "")) start++;
    if (["between", "entre"].includes(words[start] ?? "")) start++;
  } else start = 0;
  const stop = words.findIndex((w, i) => i > start && (w === "for" || w === "pour"));
  const end = stop < 0 ? words.length : stop;
  const names = words.slice(start, end);
  const vs = names.some((w) => ["vs", "versus", "contre"].includes(w));
  const bareChoice = !vs && !explicit;
  if (bareChoice && (!names.some(w => w === "or" || w === "ou") || LEAD_FILLER.has(names[0] ?? ""))) return null;
  const separators = vs ? ["vs", "versus", "contre"] : bareChoice ? ["or", "ou"] : ["and", "or", "et", "ou", "avec", "with", "to", "&"];
  const segments: string[][] = [[]];
  for (let i = start; i < end; i++) {
    if (separators.includes(words[i] ?? "")) segments.push([]);
    else segments.at(-1)?.push(tokens[i] ?? "");
  }
  if (segments.length === 1 && !segments[0]?.some((w) => w.includes(","))) return null;

  const candidates: string[] = [];
  const seen = new Set<string>();
  for (const segment of segments) {
    if (!segment.length) return null;
    for (const part of segment.join(" ").split(",")) {
      if (!part.trim()) continue;
      const parts = rawTokens(part).map(cleanToken).filter(Boolean);
      const first = parts[0];
      if (!first || parts.length > (bareChoice ? 3 : 6) || /[\d$€£¥]/u.test(first.charAt(0))) return null;
      if (!vs && LEAD_VERBS.has(first.toLowerCase())) return null;
      const name = /\p{Lu}/u.test(first) ? parts.join(" ") : capitalizeFirst(parts.join(" "));
      const key = name.toLowerCase();
      if (!seen.has(key)) { seen.add(key); candidates.push(name); }
    }
  }
  if (candidates.length < 2) return null;
  const purpose = cleanToken(tokens.slice(end + 1).join(" "));
  const lang = words.some((word) => FR_MARKERS.has(word)) ? "fr" : "en";
  return { candidates, purpose, lang };
}

function comparisonProgram({ candidates, purpose, lang }: Comparison): UniversalInstantProgram {
  const joined = candidates.join(" vs ");
  const title = candidates.length === 2 || [...joined].length <= 64
    ? joined : `${candidates[0]} vs ${candidates[1]} +${candidates.length - 2}`;
  const quote = (value: string) => `"${escapeQuoted(value)}"`;
  const args = `[${candidates.map(quote).join(", ")}], ${quote(purpose)}, "${lang}", $evidence`;
  const copy = lang === "fr" ? "Copier le résumé" : "Copy summary";
  const code = [
    "root = Surface([header, board])",
    '$evidence = ""',
    `header = SurfaceHeader(${quote(title)}, "", "${copy}", @CopySummary(${quote(title)}, @EvidenceSummary(${args})))`,
    `board = EvidenceGrid(${args})`,
  ].join("\n") + "\n";
  return { id: "universal-compare", title, code };
}
type Horizon = { count: number; unit: "week" | "day"; start: number; end: number };
function findHorizon(text: string): Horizon | null {
  const match = /(?:^|[^\d])(\d{1,3})(?!\d)[\s-]*((?:week|day)s?)(?![A-Za-z])/i.exec(text);
  if (!match?.[1] || !match[2]) return null;
  const raw = Number.parseInt(match[1], 10); if (!Number.isFinite(raw) || raw <= 0) return null;
  const unit: Horizon["unit"] = match[2].toLowerCase().startsWith("week") ? "week" : "day";
  const start = match.index + match[0].indexOf(match[1]);
  return { count: Math.min(raw, unit === "week" ? 52 : 90), unit, start, end: match.index + match[0].length };
}
function topicTitle(prompt: string, horizon: Horizon): string {
  const words = rawTokens(`${prompt.slice(0, horizon.start)} ${prompt.slice(horizon.end)}`).map(cleanToken).filter((w) => w.length > 0);
  while (words.length > 0 && LEAD_FILLER.has((words[0] ?? "").toLowerCase())) words.shift();
  while (words.length > 0 && (words[words.length - 1] ?? "").toLowerCase() === "please") words.pop();
  const n = words.length;
  if (n > 2 && (words[n - 2] ?? "").toLowerCase() === "for" && (words[n - 1] ?? "").toLowerCase() === "me") { words.pop(); words.pop(); }
  if (words.length > 1 && (words[words.length - 1] ?? "").toLowerCase() === "plan") words.pop();
  const kept = words.slice(0, 6); return kept.length > 0 ? kept.map(titleWord).join(" ") : "Horizon";
}
function planMilestones(topic: string): Array<readonly [string, string]> {
  const lower = topic.toLowerCase();
  if (["marathon", "run", "race", "train", "fitness", "workout", "cycl", "swim", "triathlon", "strength", "gym"].some((w) => lower.includes(w))) return [["Easy aerobic base", "Keep most sessions comfortable and conversational"], ["Longer key sessions", "Add one longer session and recover well"], ["Quality sessions", "Add focused intervals or tempo work"], ["Taper and finish strong", "Ease the load and arrive fresh"]];
  if (["launch", "product", "ship", "release", "rollout", "debut"].some((w) => lower.includes(w))) return [["Define the launch promise", "Pick one audience and one measurable goal"], ["Build the smallest complete slice", "Ship something real someone can try"], ["Prepare the rollout", "Line up support, docs and announcements"], ["Launch and learn", "Watch the first signals and fix friction fast"]];
  if (["study", "learn", "exam", "course", "language", "interview", "coding", "piano", "guitar", "math"].some((w) => lower.includes(w))) return [["Core foundations", "Cover the fundamentals with active recall"], ["Guided practice", "Work through examples and get feedback"], ["Timed mock runs", "Rehearse under realistic conditions"], ["Review and finish", "Close gaps and consolidate"]];
  if (["write", "writing", "book", "novel", "essay", "blog", "story"].some((w) => lower.includes(w))) return [["Outline and first draft", "Get the structure down on the page"], ["Draft the core", "Write the main sections without polishing"], ["Revise for clarity", "Cut, tighten and reorder"], ["Final polish", "Proofread and prepare the final version"]];
  return [["Foundation milestone", "Set a clear baseline and outcome"], ["Momentum milestone", "Build steadily and review what works"], ["Peak milestone", "Push the hardest meaningful step"], ["Finish milestone", "Complete, review and lock the result"]];
}
const rangeLabel = (unit: "week" | "day", start: number, end: number): string => {
  const singular = unit === "week" ? "Week" : "Day";
  return start === end ? `${singular} ${start}` : `${singular}s ${start}-${end}`;
};
function planProgram(prompt: string, horizon: Horizon): UniversalInstantProgram {
  const topic = topicTitle(prompt, horizon); const { count, unit } = horizon;
  const unitWord = count === 1 ? unit : `${unit}s`; const unitTitle = count === 1 ? capitalizeFirst(unit) : `${capitalizeFirst(unit)}s`;
  const badge = `${count}-${unit} plan`; const max = unit === "week" ? 52 : 90; const topicEscaped = escapeQuoted(topic);
  const summary = `${count} ${unitWord}, phased into 4 milestones.`;
  const items = planMilestones(topic).map(([itemTitle, note], index) => {
    let start = Math.floor((index * count) / 4) + 1; let end = Math.floor(((index + 1) * count) / 4);
    if (end < start) end = start; if (end > count) end = count; if (start > count) start = count;
    const label = rangeLabel(unit, start, end);
    return `t${index + 1} = TimelineItem("phase-${index + 1}", "${label}", "${escapeQuoted(itemTitle)}", "${label}", $c${index + 1}, "${escapeQuoted(note)}")`;
  });
  const code = [
    "root = Surface([header, metrics, controls, plan])", `$horizon = ${count}`, '$phase = "All"', "$c1 = true", "$c2 = false", "$c3 = false", "$c4 = false",
    `header = SurfaceHeader("${topicEscaped}", "${badge}", "Copy plan", @CopySummary("${topicEscaped} plan", "${summary}"))`,
    "metrics = MetricStrip([mHorizon, mPhases, mUnit])",
    `mHorizon = MetricTile("Horizon", $horizon + " ${unitWord}", "Adjust the slider", "signal")`,
    'mPhases = MetricTile("Milestones", "4 phases", "Foundation to finish", "neutral")',
    `mUnit = MetricTile("Unit", "${unitTitle}", "${badge} horizon", "positive")`,
    'controls = ControlPanel("Shape the horizon", [slHorizon, spark])',
    `slHorizon = SliderControl("horizon", "Horizon (${unit}s)", $horizon, 1, ${max}, 1, null, " ${unitWord}")`,
    `spark = SparkBar("Progress vs ${count}-${unit} target", $horizon, ${count}, "${count} ${unitWord}")`,
    `plan = TimelineBoard("${count}-${unit} milestones", $phase, [t1, t2, t3, t4])`,
    ...items,
  ].join("\n") + "\n";
  return { id: "universal-plan", title: topic, code };
}
/** Resolve a free comparison or horizon plan prompt, or return null. */
export function universalInstant(promptText: string): UniversalInstantProgram | null {
  const prompt = promptText.trim(); if (prompt.length === 0) return null;
  const lowered = rawTokens(prompt).map(lowerClean).filter((t) => t.length > 0); const set = new Set(lowered);
  const rentBuy = isRentBuy(lowered.join(" "), set);
  if (!rentBuy) { const candidates = compareCandidates(prompt); if (candidates !== null) return comparisonProgram(candidates); }
  if (!TRAVEL_WORDS.some((w) => set.has(w)) && !rentBuy) { const horizon = findHorizon(prompt); if (horizon !== null) return planProgram(prompt, horizon); }
  return null;
}
export const universalInstantProgram = universalInstant;
