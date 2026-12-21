/* Mixed-surface classification & follow-up state reconciliation (ShoppingList, WeeklyEnvelopes, WeightedMatrix). */
import { parseExpression, split, tokenize, type ASTNode } from "@openuidev/lang-core";
import { catOf, normText, parseShoppingItem, type ShoppingItem, type ShoppingState } from "@/openui/components/outils/maison/maisonShoppingLogic";
import { parseEnvelopes, type EnvelopeEntry, type EnvelopesState } from "@/openui/components/outils/argent/argentLogic";
import { reconcileFollowUpState, type ReconciledFollowUpState } from "@/desktop/desktopFollowUpState";
import { buildOfflineRichProgram, patchOfflineRichFollowUp } from "./offlineRichBuilders";

const RICH_PRIMITIVE_RE = /\b(?:SurfaceHeader|MetricStrip|BudgetSplit|WeightedMatrix|ChecklistBoard|TimelineBoard|DataTable|SliderControl|ToggleSwitch|ChoiceBar)\s*\(/;
const DRAWN_TOOL_RE = /\b(?:KitchenTimer|MorningRoutine|LeaveWhen|SleepCycles|CountdownBlock|WeeklyEnvelopes|BillSplit|SubDial|SavingsJar|UnitPriceScale|ShoppingList|WeeklyMenu|RecipeCard|ChoreWheel|LoanTags|PillBox|WaterGlass|HabitGrid|PlantWatering|FridgeMagnets)\s*\(/;

/** True when a Surface mixes rich OpenUI Primitives (e.g. BudgetSplit) with a drawn tool (e.g. CountdownBlock). */
export function hasMixedRichSurface(code: string): boolean {
  return RICH_PRIMITIVE_RE.test(code) && DRAWN_TOOL_RE.test(code);
}

const strLit = (n?: ASTNode): string | undefined => (n?.k === "Str" ? n.v : undefined);
const arrStrLit = (n?: ASTNode): string[] => (n?.k === "Arr" ? n.els.flatMap((e) => (e.k === "Str" ? [e.v] : [])) : []);

function findComponentCall(code: string, compName: string): { args: readonly ASTNode[]; stateVar: string } | null {
  try {
    for (const stmt of split(tokenize(code))) {
      const expr = parseExpression(stmt.tokens);
      if (expr?.k === "Comp" && expr.name === compName) {
        const ref = expr.args.find((a) => a.k === "StateRef");
        return { args: expr.args, stateVar: ref?.k === "StateRef" ? ref.n : "" };
      }
    }
  } catch { /* ignore */ }
  return null;
}

function replaceStateDecl(code: string, dollarKey: string, literal: string): string {
  const escaped = dollarKey.replace("$", "\\$");
  const rx = new RegExp(`^(\\s*)${escaped}\\s*=\\s*[^\\n]+$`, "m");
  return rx.test(code) ? code.replace(rx, (_all, indent: string) => `${indent}${dollarKey} = ${literal}`) : code;
}

function readStateString(
  dollarKey: string,
  currentState: Readonly<Record<string, unknown>>,
  baseCode: string,
): string | null {
  const raw = currentState[dollarKey] ?? currentState[dollarKey.slice(1)];
  const unwrapped = typeof raw === "object" && raw !== null && !Array.isArray(raw) && "value" in raw
    ? (raw as { value: unknown }).value
    : raw;
  if (typeof unwrapped === "string" && unwrapped.trim().startsWith("{")) return unwrapped;
  const escaped = dollarKey.replace("$", "\\$");
  const m = new RegExp(`^\\s*${escaped}\\s*=\\s*("(?:\\\\.|[^"\\\\])*")\\s*$`, "m").exec(baseCode);
  if (!m?.[1]) return null;
  try {
    const parsed: unknown = JSON.parse(m[1]);
    return typeof parsed === "string" && parsed.trim().startsWith("{") ? parsed : null;
  } catch {
    return null;
  }
}

function mergeShoppingState(
  baseCode: string,
  nextCode: string,
  currentState: Readonly<Record<string, unknown>>,
): ReconciledFollowUpState | null {
  const call = findComponentCall(nextCode, "ShoppingList");
  if (!call || !call.stateVar) return null;
  const rawJson = readStateString(call.stateVar, currentState, baseCode);
  if (!rawJson) return null;
  let env: { v?: number; seedKey?: string; data?: ShoppingState };
  try {
    env = JSON.parse(rawJson) as { v?: number; seedKey?: string; data?: ShoppingState };
  } catch {
    return null;
  }
  if (env.v !== 1 || !env.data || !Array.isArray(env.data.items)) return null;
  const lang = strLit(call.args[3]) === "en" ? "en" : "fr";
  const title = strLit(call.args[0])?.trim() || (lang === "fr" ? "Courses" : "Groceries");
  const nextRawItems = arrStrLit(call.args[1]);
  if (nextRawItems.length === 0) return null;

  const existing: ShoppingItem[] = [...env.data.items];
  const seen = new Set(existing.map((it) => normText(it.name)));
  let seq = typeof env.data.seq === "number" ? env.data.seq : existing.length + 1;
  let added = false;
  for (const raw of nextRawItems) {
    const parsed = parseShoppingItem(raw);
    const key = normText(parsed.name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    seq += 1;
    existing.push({ id: `i${seq}`, name: parsed.name, q: parsed.q, cat: catOf(parsed.name), done: false, src: "seed" });
    added = true;
  }
  if (!added) return null;
  const nextEnvelope = {
    v: 1 as const,
    seedKey: `${title}::${nextRawItems.join("|")}`,
    data: { items: existing, absorbedIds: env.data.absorbedIds ?? [], seq },
  };
  const nextJson = JSON.stringify(nextEnvelope);
  const nextState: Record<string, unknown> = { ...currentState, [call.stateVar]: nextJson };
  delete nextState[call.stateVar.slice(1)];
  return {
    code: replaceStateDecl(nextCode, call.stateVar, JSON.stringify(nextJson)),
    state: nextState,
    rehydrate: true,
  };
}

function mergeEnvelopesState(
  baseCode: string,
  nextCode: string,
  currentState: Readonly<Record<string, unknown>>,
): ReconciledFollowUpState | null {
  const call = findComponentCall(nextCode, "WeeklyEnvelopes");
  if (!call || !call.stateVar) return null;
  const rawJson = readStateString(call.stateVar, currentState, baseCode);
  if (!rawJson) return null;
  let parsed: Partial<EnvelopesState>;
  try {
    parsed = JSON.parse(rawJson) as Partial<EnvelopesState>;
  } catch {
    return null;
  }
  if (!Array.isArray(parsed.envelopes)) return null;
  const lang = strLit(call.args[2]) === "en" ? "en" : "fr";
  const nextList = parseEnvelopes(arrStrLit(call.args[0]), lang);
  if (nextList.length === 0) return null;
  const existing: EnvelopeEntry[] = [...parsed.envelopes];
  const seen = new Set(existing.map((e) => normText(e.name)));
  let added = false;
  for (const item of nextList) {
    const key = normText(item.name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    existing.push({ ...item, id: `e${existing.length + 1}` });
    added = true;
  }
  if (!added) return null;
  const periodProp = strLit(call.args[3]);
  const nextModel: EnvelopesState = {
    envelopes: existing,
    last: parsed.last ?? null,
    period: periodProp === "month" || periodProp === "week" ? periodProp : (parsed.period ?? "week"),
  };
  const nextJson = JSON.stringify(nextModel);
  const nextState: Record<string, unknown> = { ...currentState, [call.stateVar]: nextJson };
  delete nextState[call.stateVar.slice(1)];
  return {
    code: replaceStateDecl(nextCode, call.stateVar, JSON.stringify(nextJson)),
    state: nextState,
    rehydrate: true,
  };
}

/** Restores numeric `$w*` declarations if generic state reconciliation wiped them to `""` on WeightedMatrix patches. */
function restoreNumericStateDecls(originalNext: string, reconciled: ReconciledFollowUpState): ReconciledFollowUpState {
  if (!originalNext.includes("WeightedMatrix(")) return reconciled;
  let code = reconciled.code;
  const state: Record<string, unknown> = { ...reconciled.state };
  const declRe = /^\s*(\$[A-Za-z_][A-Za-z0-9_]*)\s*=\s*(-?\d+(?:\.\d+)?)\s*$/gm;
  for (let m = declRe.exec(originalNext); m; m = declRe.exec(originalNext)) {
    const key = m[1]!, numLit = m[2]!;
    const escaped = key.replace("$", "\\$");
    if (new RegExp(`^\\s*${escaped}\\s*=\\s*""\\s*$`, "m").test(code)) {
      code = replaceStateDecl(code, key, numLit);
      if (typeof state[key] !== "number") state[key] = Number(numLit);
    }
  }
  return { ...reconciled, code, state };
}

/** Reconciles follow-up `$state` while preserving ShoppingList checks, WeeklyEnvelopes balances, and WeightedMatrix weights. */
export function reconcileToolFollowUpState(
  baseCode: string,
  nextCode: string,
  currentState: Readonly<Record<string, unknown>>,
): ReconciledFollowUpState {
  const shop = mergeShoppingState(baseCode, nextCode, currentState);
  if (shop) return shop;
  const env = mergeEnvelopesState(baseCode, nextCode, currentState);
  if (env) return env;
  return restoreNumericStateDecls(nextCode, reconcileFollowUpState(baseCode, nextCode, currentState));
}

export interface LocalOverlayResolveInput {
  readonly prompt: string;
  readonly targetToolId: string | undefined;
  readonly mode: string;
  readonly lang: "fr" | "en";
  readonly activeSurfaceCode: string;
  readonly fallback: () => string;
}

/** Resolves offline OpenUI programs: prioritizes open-surface rich patches and rich Primitives before generic fallback. */
export function resolveLocalOverlayCode(input: LocalOverlayResolveInput): string {
  const { prompt, targetToolId, mode, lang, activeSurfaceCode, fallback } = input;
  if (activeSurfaceCode) {
    const patched = patchOfflineRichFollowUp(activeSurfaceCode, prompt, lang);
    if (patched) return patched;
  }
  if (!targetToolId && mode !== "notebook" && mode !== "clarify") {
    const rich = buildOfflineRichProgram(prompt, lang);
    if (rich) return rich;
  }
  return fallback();
}
