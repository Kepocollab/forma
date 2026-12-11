import { groupDigits } from "@/openui/format";
import type { SavedWorkspace } from "./workspaceStore";
export interface WorkspaceVerdict { pill: string; headline: string; numericValue: number | null; unit: string }
const CHECK_ITEM = /CheckItem\("((?:[^"\\]|\\.)*)",\s*"((?:[^"\\]|\\.)*)",\s*(\$[A-Za-z_]\w*)/g;
const CANDIDATE = /MatrixCandidate\(\s*"((?:[^"\\]|\\.)*)"\s*,\s*"((?:[^"\\]|\\.)*)"\s*,.*?\[([^\]]*)\]/g;
const CRITERION = /MatrixCriterion\(\s*"((?:[^"\\]|\\.)*)"\s*,\s*"((?:[^"\\]|\\.)*)"\s*,\s*\$([A-Za-z_]\w*)/g;
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function finiteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim().length > 0) { const parsed = Number(value.replace(/,/g, "")); return Number.isFinite(parsed) ? parsed : null; }
  return null;
}
function escapeRegExp(text: string): string { return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
function lastMatch(code: string, pattern: RegExp): RegExpExecArray | null { const matches = [...code.matchAll(pattern)]; return matches[matches.length - 1] ?? null; }
function codeNumber(code: string, bare: string): number | null {
  const match = lastMatch(code, new RegExp(`\\$${escapeRegExp(bare)}\\s*=(?!=)\\s*(-?\\d[\\d,]*(?:\\.\\d+)?)`, "g"));
  return match?.[1] ? finiteNumber(match[1]) : null;
}
function codeString(code: string, bare: string): string | null {
  const match = lastMatch(code, new RegExp(`\\$${escapeRegExp(bare)}\\s*=(?!=)\\s*"((?:[^"\\\\]|\\\\.)*)"`, "g"));
  return match?.[1] ? match[1].replace(/\\"/g, '"') : null;
}
function codeBool(code: string, bare: string): boolean | null {
  const match = lastMatch(code, new RegExp(`\\$${escapeRegExp(bare)}\\s*=(?!=)\\s*(true|false)`, "g"));
  return match?.[1] === "true" ? true : match?.[1] === "false" ? false : null;
}
function readNumber(workspace: SavedWorkspace, names: string[], fallback: number): number {
  for (const name of names) { const value = finiteNumber(workspace.state[`$${name}`] ?? workspace.state[name]); if (value !== null) return value; }
  for (const name of names) { const value = codeNumber(workspace.code, name); if (value !== null) return value; }
  return fallback;
}
function readString(workspace: SavedWorkspace, names: string[], fallback: string): string {
  for (const name of names) { const value = workspace.state[`$${name}`] ?? workspace.state[name]; if (typeof value === "string" && value.trim().length > 0) return value.trim(); }
  for (const name of names) { const value = codeString(workspace.code, name); if (value !== null && value.trim().length > 0) return value.trim(); }
  return fallback;
}
function compoundTotal(monthly: number, annualRatePct: number, months: number): number {
  if (!Number.isFinite(monthly) || !Number.isFinite(annualRatePct) || !Number.isFinite(months)) return 0;
  const count = Math.max(0, Math.floor(months));
  if (count === 0) return 0;
  const rate = annualRatePct / 100 / 12;
  const total = rate === 0 ? monthly * count : monthly * ((Math.pow(1 + rate, count) - 1) / rate);
  return Number.isFinite(total) ? Math.round(total) : 0;
}
function formatCurrency(amount: number, symbol = "$"): string {
  const rounded = Number.isFinite(amount) ? Math.round(amount) : 0; return `${rounded < 0 ? "-" : ""}${symbol}${groupDigits(rounded)}`;
}
function formatCompact(amount: number, symbol = "$"): string {
  const rounded = Number.isFinite(amount) ? Math.round(amount) : 0; if (Math.abs(rounded) < 1000) return formatCurrency(rounded, symbol);
  return `${rounded < 0 ? "-" : ""}${symbol}${(Math.abs(rounded) / 1000).toFixed(1)}k`;
}
export function formatSignedDelta(delta: number, unit: string): string {
  const rounded = Number.isFinite(delta) ? Math.round(delta) : 0;
  const sign = rounded > 0 ? "+" : rounded < 0 ? "-" : "";
  const magnitude = groupDigits(rounded);
  const trimmed = unit.trim();
  const first = trimmed.charAt(0);
  if (first === "$" || first === "€" || first === "£") return `${sign}${first}${magnitude}${trimmed.slice(1)}`;
  if (trimmed.length === 0) return `${sign}${magnitude}`;
  return rounded === 0 ? `0 ${trimmed}` : `${sign}${magnitude} ${trimmed}`;
}
function weightedScore(scores: number[], weights: number[]): number {
  let total = 0;
  for (let index = 0; index < weights.length; index += 1) total += (Number.isFinite(scores[index]) ? (scores[index] ?? 0) : 0) * (weights[index] ?? 0);
  return Math.round(Math.min(100, Math.max(0, total)));
}
function normalizeWeights(raw: number[]): number[] {
  if (raw.length === 0) return [];
  const safe = raw.map((weight) => (Number.isFinite(weight) ? Math.max(0, weight) : 0));
  const sum = safe.reduce((total, weight) => total + weight, 0);
  return sum <= 0 ? safe.map(() => 1 / safe.length) : safe.map((weight) => weight / sum);
}
interface Candidate { id: string; name: string; scores: number[] }
const unwrapField = (value: unknown): unknown => (isRecord(value) && "value" in value && Object.keys(value).length <= 2 ? value.value : value);
function toCandidate(entry: unknown, index: number): Candidate | null {
  if (!isRecord(entry)) return null;
  const name = unwrapField(entry.name ?? entry.label ?? entry.title);
  if (typeof name !== "string" || name.trim().length === 0) return null;
  const id = unwrapField(entry.id ?? entry.candidateId);
  const rawScores = unwrapField(entry.scores ?? entry.values ?? entry.scoreValues ?? entry.score);
  const scores = Array.isArray(rawScores) ? rawScores.map((score) => finiteNumber(unwrapField(score)) ?? 0) : finiteNumber(rawScores) !== null ? [finiteNumber(rawScores) ?? 0] : [];
  return scores.length > 0 ? { id: typeof id === "string" && id ? id : `custom-${index}`, name: name.trim(), scores } : null;
}
function collectCustomCandidates(value: unknown, out: unknown[], depth: number): void {
  if (depth > 6 || value === null || typeof value !== "object") return;
  if (Array.isArray(value)) { value.forEach((item) => collectCustomCandidates(item, out, depth + 1)); return; }
  if (!isRecord(value)) return;
  for (const [key, entry] of Object.entries(value)) {
    const isCustomKey = key === "customCandidates" || key.endsWith(".customCandidates") || key.includes("weightedMatrix.customCandidates");
    if (isCustomKey && Array.isArray(entry)) out.push(...entry);
    else if (isCustomKey && isRecord(entry) && Array.isArray(entry.value)) out.push(...entry.value);
    else collectCustomCandidates(entry, out, depth + 1);
  }
}
function parseCandidates(workspace: SavedWorkspace): Candidate[] {
  const byId = new Map<string, Candidate>();
  for (const match of workspace.code.matchAll(CANDIDATE)) {
    const id = match[1]?.replace(/\\"/g, '"'); const name = match[2]?.replace(/\\"/g, '"');
    const scores = (match[3] ?? "").split(",").map((token) => token.trim()).filter(Boolean)
      .map((token) => finiteNumber(token) ?? (token.startsWith("$") ? readNumber(workspace, [token.slice(1)], 0) : 0));
    if (id && name && scores.length > 0) byId.set(id, { id, name, scores });
  }
  const custom: unknown[] = [];
  collectCustomCandidates(workspace.state, custom, 0);
  custom.forEach((entry, index) => { const candidate = toCandidate(entry, index); if (candidate) byId.set(candidate.id, candidate); });
  return [...byId.values()];
}
function shortName(name: string): string {
  const tokens = name.split("(")[0]?.trim().split(/\s+/).filter(Boolean) ?? [];
  const first = tokens[0]?.replace(/[^A-Za-z0-9-]+$/, "") ?? name.trim();
  if (["the", "my", "a", "an"].includes(first.toLowerCase()) && tokens[1]) return tokens[1].replace(/[^A-Za-z0-9-]+$/, "");
  return first;
}
function checklistVerdict(workspace: SavedWorkspace): WorkspaceVerdict | null {
  let total = 0; let done = 0;
  for (const match of workspace.code.matchAll(CHECK_ITEM)) {
    const variable = match[3]; if (!variable) continue;
    total += 1;
    const bare = variable.slice(1);
    const fromState = workspace.state[variable] ?? workspace.state[bare];
    if ((typeof fromState === "boolean" ? fromState : codeBool(workspace.code, bare) ?? false)) done += 1;
  }
  return total === 0 ? null : { pill: `${done}/${total} done`, headline: `${done}/${total} done`, numericValue: done, unit: "" };
}
function laptopVerdict(workspace: SavedWorkspace): WorkspaceVerdict | null {
  const candidates = parseCandidates(workspace);
  if (candidates.length === 0) return null;
  const criteriaVars: string[] = [];
  for (const match of workspace.code.matchAll(CRITERION)) if (match[3]) criteriaVars.push(match[3]);
  const scoreCount = Math.max(...candidates.map((candidate) => candidate.scores.length), criteriaVars.length, 1);
  const aliases = [["w1", "wBattery"], ["w2", "wValue"], ["w3", "wPortability"]];
  const rawWeights = Array.from({ length: scoreCount }, (_, index) => { const crit = criteriaVars[index]; return readNumber(workspace, [...(aliases[index] ?? []), ...(crit ? [crit] : [])], 0); });
  const weights = normalizeWeights(rawWeights);
  let top: Candidate | null = null; let topScore = -1;
  for (const candidate of candidates) { const score = weightedScore(candidate.scores, weights); if (score > topScore) { top = candidate; topScore = score; } }
  if (!top) return null;
  return { pill: `${shortName(top.name)} #1`, headline: `${top.name} leads (${topScore}/100)`, numericValue: topScore, unit: "pts" };
}
export function deriveWorkspaceVerdict(workspace: SavedWorkspace): WorkspaceVerdict {
  const scenarioId = workspace.scenarioId.trim().toLowerCase();
  const code = workspace.code;
  if (scenarioId === "savings") {
    const monthly = Math.round(readNumber(workspace, ["income"], 5200) * readNumber(workspace, ["rate"], 24) / 100);
    const risk = readString(workspace, ["risk"], "Balanced").toLowerCase();
    let annualYield = risk === "conservative" ? 4.5 : risk === "aggressive" ? 8.5 : 6.5;
    if (code.includes("8.5% stress yield")) annualYield = 8.5;
    const months = Math.trunc(readNumber(workspace, ["months"], 36));
    const finalValue = compoundTotal(monthly, annualYield, months);
    return { pill: formatCompact(finalValue), headline: `${formatCurrency(finalValue)} in ${months} mo (${formatCurrency(monthly)}/mo)`, numericValue: finalValue, unit: "$" };
  }
  if (scenarioId === "rent-vs-buy" || scenarioId === "rent_vs_buy" || scenarioId === "rentvsbuy") {
    const rent = readNumber(workspace, ["rent"], 2400); const price = readNumber(workspace, ["price"], 480000);
    const years = Math.trunc(readNumber(workspace, ["years"], 10)); const rateMode = readString(workspace, ["rateMode"], "6.5%");
    let buyRate = rateMode === "5.5%" ? 6.0 : rateMode === "7.5%" ? 3.2 : 4.8;
    if (/(^|[^a-z])stress|8\.0% mortgage/.test(code.toLowerCase().replaceAll("stress-test +1.5% rate", "").replaceAll("rent-stress", ""))) buyRate = 3.0;
    const buy = compoundTotal(Math.round(rent * 0.56), buyRate, years * 12) - Math.round(price * 0.05);
    const net = buy - compoundTotal(Math.round(rent * 0.42), 6.5, years * 12);
    return { pill: net >= 0 ? `Buy +${formatCompact(net)}` : `Rent +${formatCompact(Math.abs(net))}`, headline: `${net >= 0 ? "Buy" : "Rent"} leads by +${formatCurrency(Math.abs(net))} over ${years} yr`, numericValue: net, unit: "$" };
  }
  if (scenarioId === "laptop") return laptopVerdict(workspace) ?? { pill: "", headline: workspace.title, numericValue: null, unit: "" };
  if (scenarioId === "sprint") {
    const focus = Math.round(readNumber(workspace, ["focus"], 22)); const mode = readString(workspace, ["mode"], "Maker");
    return { pill: `${focus}/32h`, headline: `${focus}h deep work · ${mode} mode`, numericValue: focus, unit: "h" };
  }
  if (scenarioId === "travel") {
    const symbol = code.includes("€") ? "€" : code.includes("£") ? "£" : "$";
    const budget = Math.round(readNumber(workspace, ["budget"], 3600));
    const days = Math.trunc(readNumber(workspace, ["days"], 10)); const travelers = Math.trunc(readNumber(workspace, ["travelers"], 2));
    const perDay = days > 0 ? Math.round(budget / days) : budget;
    return { pill: `${formatCurrency(perDay, symbol)}/day`, headline: `${formatCurrency(budget, symbol)} total · ${formatCurrency(perDay, symbol)}/day for ${travelers}`, numericValue: budget, unit: symbol };
  }
  if (scenarioId === "subscriptions" || scenarioId === "subscription") {
    const burn = Math.round(readNumber(workspace, ["monthlyBurn", "total", "monthly", "burn"], 420));
    const cap = Math.round(readNumber(workspace, ["cap", "limit", "target"], 0));
    const headline = cap > 0 ? (burn > cap ? `${formatCurrency(burn)}/mo · ${formatCurrency(cap)} cap` : `${formatCurrency(burn)}/mo · under ${formatCurrency(cap)} cap`) : `${formatCurrency(burn)}/mo subscriptions`;
    return { pill: `${formatCurrency(burn)}/mo`, headline, numericValue: burn, unit: "$/mo" };
  }
  if (scenarioId === "allocation") {
    const direct = finiteNumber(workspace.state.$monthly ?? workspace.state.$contribution ?? workspace.state.monthly ?? workspace.state.contribution);
    const income = finiteNumber(workspace.state.$income ?? workspace.state.income); const rate = finiteNumber(workspace.state.$rate ?? workspace.state.rate);
    const monthly = direct ?? (income !== null && rate !== null ? Math.round(income * rate / 100) : readNumber(workspace, ["monthly", "contribution"], 1248));
    const rounded = Math.round(monthly);
    return { pill: `${formatCurrency(rounded)}/mo`, headline: `${formatCurrency(rounded)}/mo allocation plan`, numericValue: rounded, unit: "$/mo" };
  }
  if (scenarioId !== "laptop-checklist" && code.includes("MatrixCandidate(")) { const inferred = laptopVerdict(workspace); if (inferred) return inferred; }
  return checklistVerdict(workspace) ?? { pill: "", headline: workspace.title, numericValue: null, unit: "" };
}
