/* Serializes live WeightedMatrix board edits (custom criteria, renamed labels, score overrides, custom candidates) into OpenUI Lang 1.0. */
import {
  parseCriterionLabels, parseCustomCriteria, parseScoreOverrides, parseStoredCandidates, resolveCandidateScores,
  type StoredCustomCriterion, type WeightedCandidate,
} from "@/openui/components/interactive/weightedContext";

interface ArgSlice { readonly start: number; readonly end: number; readonly text: string }
interface CallMatch { readonly start: number; readonly open: number; readonly close: number; readonly args: readonly ArgSlice[] }
interface TextEdit { readonly start: number; readonly end: number; readonly text: string }

function unwrapField(raw: unknown): unknown {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw) && "value" in raw
    ? (raw as { value: unknown }).value
    : raw;
}

function readMatrixField(overrides: Readonly<Record<string, unknown>>, suffix: string): unknown {
  const exact = `weightedMatrix.${suffix}`;
  if (exact in overrides) return unwrapField(overrides[exact]);
  for (const [key, raw] of Object.entries(overrides)) {
    if (key.endsWith(`.${suffix}`) && (key.includes("weightedMatrix") || (typeof raw === "object" && raw !== null && (raw as { componentType?: unknown }).componentType === "WeightedMatrix"))) {
      return unwrapField(raw);
    }
  }
  return undefined;
}

function skipString(src: string, idx: number): number {
  let i = idx + 1;
  while (i < src.length) {
    if (src[i] === "\\") { i += 2; continue; }
    if (src[i] === '"') return i + 1;
    i += 1;
  }
  return src.length;
}

function findMatchingClose(src: string, openIdx: number, openCh: string, closeCh: string): number {
  let depth = 0;
  let i = openIdx;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === '"') { i = skipString(src, i); continue; }
    if (ch === openCh) depth += 1;
    else if (ch === closeCh) {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

function splitTopLevelArgs(src: string, start: number, end: number): ArgSlice[] {
  const args: ArgSlice[] = [];
  let depth = 0;
  let cur = start;
  let i = start;
  while (i < end) {
    const ch = src[i]!;
    if (ch === '"') { i = skipString(src, i); continue; }
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) {
      args.push({ start: cur, end: i, text: src.slice(cur, i) });
      cur = i + 1;
    }
    i += 1;
  }
  if (cur <= end && src.slice(cur, end).trim().length > 0) {
    args.push({ start: cur, end, text: src.slice(cur, end) });
  }
  return args;
}

function findComponentCalls(src: string, name: string): CallMatch[] {
  const out: CallMatch[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === '"') { i = skipString(src, i); continue; }
    if (src.startsWith(name, i)) {
      const prev = i > 0 ? src[i - 1]! : "";
      const after = src[i + name.length] ?? "";
      if (!/[A-Za-z0-9_$]/.test(prev) && !/[A-Za-z0-9_]/.test(after)) {
        let j = i + name.length;
        while (j < src.length && (src[j] === " " || src[j] === "\t")) j += 1;
        if (src[j] === "(") {
          const close = findMatchingClose(src, j, "(", ")");
          if (close > j) {
            out.push({ start: i, open: j, close, args: splitTopLevelArgs(src, j + 1, close) });
            i = j + 1;
            continue;
          }
        }
      }
    }
    i += 1;
  }
  return out;
}

function parseJsonString(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('"') || !trimmed.endsWith('"')) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return typeof parsed === "string" ? parsed : null;
  } catch { return null; }
}

function parseNumArray(raw: string): number[] | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) && parsed.every((n) => typeof n === "number" && Number.isFinite(n)) ? parsed : null;
  } catch { return null; }
}

function applyEdits(src: string, edits: readonly TextEdit[]): string {
  if (edits.length === 0) return src;
  const sorted = edits.slice().sort((a, b) => b.start - a.start || b.end - a.end);
  let out = src;
  for (const e of sorted) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

function findTopLevelStatementStart(src: string, targetOffset: number): number {
  let depth = 0;
  let stmtStart = 0;
  let i = 0;
  while (i < targetOffset && i < src.length) {
    const ch = src[i]!;
    if (ch === '"') { i = skipString(src, i); continue; }
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") depth = Math.max(0, depth - 1);
    else if (ch === "\n" && depth === 0) stmtStart = i + 1;
    i += 1;
  }
  return stmtStart;
}

function appendToArrayArg(src: string, arg: ArgSlice, ids: readonly string[], edits: TextEdit[]): boolean {
  if (ids.length === 0) return true;
  const trimmed = arg.text.trim();
  const lead = arg.text.indexOf(trimmed);
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    const closeIdx = arg.start + lead + trimmed.length - 1;
    const inner = trimmed.slice(1, -1).trim();
    edits.push({ start: closeIdx, end: closeIdx, text: inner ? `, ${ids.join(", ")}` : ids.join(", ") });
    return true;
  }
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(trimmed)) {
    const declRe = new RegExp(`^\\s*${trimmed}\\s*=\\s*\\[`, "m");
    const m = declRe.exec(src);
    if (m) {
      const openIdx = m.index + m[0].length - 1;
      const closeIdx = findMatchingClose(src, openIdx, "[", "]");
      if (closeIdx > openIdx) {
        const inner = src.slice(openIdx + 1, closeIdx).trim();
        edits.push({ start: closeIdx, end: closeIdx, text: inner ? `, ${ids.join(", ")}` : ids.join(", ") });
        return true;
      }
    }
  }
  return false;
}

function nextUniqueName(code: string, used: Set<string>, prefix: string): string {
  let n = 1;
  while (true) {
    const name = `${prefix}${n}`;
    const escaped = name.replace("$", "\\$");
    if (!used.has(name) && !new RegExp(`(?:^|[^A-Za-z0-9_$])${escaped}(?![A-Za-z0-9_])`).test(code)) {
      used.add(name);
      return name;
    }
    n += 1;
  }
}

function formatCustomCandidateDecl(varName: string, c: WeightedCandidate, targetCount: number, fillMissing: boolean): string {
  const scores = resolveCandidateScores(c.scores, undefined, targetCount, fillMissing);
  const parts = [
    JSON.stringify(c.id), JSON.stringify(c.name), JSON.stringify(c.meta),
    `[${scores.join(", ")}]`, JSON.stringify(c.highlight), JSON.stringify(c.tradeoff),
  ];
  if (c.tag && c.tag.trim()) parts.push(JSON.stringify(c.tag.trim()));
  return `${varName} = MatrixCandidate(${parts.join(", ")})`;
}

/** Reflects live WeightedMatrix edits (renames, score overrides, custom criteria/candidates) into OpenUI Lang source. */
export function applyMatrixOverridesToCode(code: string, overrides: Readonly<Record<string, unknown>>): string {
  if (!code.includes("WeightedMatrix")) return code;
  const customCriteria: StoredCustomCriterion[] = parseCustomCriteria(readMatrixField(overrides, "customCriteria"));
  const scoreOverrides = parseScoreOverrides(readMatrixField(overrides, "scoreOverrides"));
  const criterionLabels = parseCriterionLabels(readMatrixField(overrides, "criterionLabels"));
  const customCandidates = parseStoredCandidates(readMatrixField(overrides, "customCandidates"));
  const hasLabels = Object.keys(criterionLabels).length > 0;
  const hasScores = Object.keys(scoreOverrides).length > 0;
  if (!hasLabels && !hasScores && customCriteria.length === 0 && customCandidates.length === 0) return code;

  const edits: TextEdit[] = [];
  const criterionCalls = findComponentCalls(code, "MatrixCriterion");
  const baseCritCount = criterionCalls.length;
  const targetCritCount = baseCritCount + customCriteria.length;

  if (hasLabels) {
    for (const call of criterionCalls) {
      const idArg = call.args[0], labelArg = call.args[1];
      if (!idArg || !labelArg) continue;
      const id = parseJsonString(idArg.text);
      if (!id || !criterionLabels[id]) continue;
      const lead = labelArg.text.match(/^\s*/)?.[0] ?? "";
      const trail = labelArg.text.match(/\s*$/)?.[0] ?? "";
      edits.push({ start: labelArg.start, end: labelArg.end, text: `${lead}${JSON.stringify(criterionLabels[id])}${trail}` });
    }
  }

  if (hasScores || customCriteria.length > 0) {
    for (const call of findComponentCalls(code, "MatrixCandidate")) {
      const idArg = call.args[0], scoresArg = call.args[3];
      if (!idArg || !scoresArg) continue;
      const id = parseJsonString(idArg.text);
      const base = parseNumArray(scoresArg.text);
      if (!id || !base) continue;
      const resolved = resolveCandidateScores(base, scoreOverrides[id], Math.max(targetCritCount, base.length), customCriteria.length > 0);
      if (resolved.length !== base.length || resolved.some((n, i) => n !== base[i])) {
        const lead = scoresArg.text.match(/^\s*/)?.[0] ?? "";
        const trail = scoresArg.text.match(/\s*$/)?.[0] ?? "";
        edits.push({ start: scoresArg.start, end: scoresArg.end, text: `${lead}[${resolved.join(", ")}]${trail}` });
      }
    }
  }

  if (customCriteria.length > 0 || customCandidates.length > 0) {
    const matrixCall = findComponentCalls(code, "WeightedMatrix")[0];
    if (matrixCall && matrixCall.args.length >= 4) {
      const used = new Set<string>();
      const critDecls: string[] = [];
      const critNames: string[] = [];
      for (const crit of customCriteria) {
        const wVar = nextUniqueName(code, used, "$wCustom");
        const cVar = nextUniqueName(code, used, "cCustom");
        critDecls.push(`${wVar} = ${crit.weight}`);
        critDecls.push(`${cVar} = MatrixCriterion(${JSON.stringify(crit.id)}, ${JSON.stringify(crit.label)}, ${wVar})`);
        critNames.push(cVar);
      }
      const candDecls: string[] = [];
      const candNames: string[] = [];
      for (const cand of customCandidates) {
        const oVar = nextUniqueName(code, used, "candCustom");
        candDecls.push(formatCustomCandidateDecl(oVar, cand, Math.max(targetCritCount, cand.scores.length), customCriteria.length > 0));
        candNames.push(oVar);
      }
      const critOk = critNames.length > 0 ? appendToArrayArg(code, matrixCall.args[2]!, critNames, edits) : false;
      const candOk = candNames.length > 0 ? appendToArrayArg(code, matrixCall.args[3]!, candNames, edits) : false;
      const emitted: string[] = [];
      if (critOk) emitted.push(...critDecls);
      if (candOk) emitted.push(...candDecls);
      if (emitted.length > 0) {
        const insertAt = findTopLevelStatementStart(code, matrixCall.start);
        edits.push({ start: insertAt, end: insertAt, text: `${emitted.join("\n")}\n` });
      }
    }
  }

  return applyEdits(code, edits);
}
