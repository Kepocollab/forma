/**
 * Reconciles live `$state` with a follow-up OpenUI program so stale `$state` JSON never shadows
 * updated component props (e.g. adding Disney+ 10€ to an open SubDial) while untouched widgets
 * keep their exact live state.
 */
const STATE_DECL_RE = /^\s*(\$[A-Za-z_][A-Za-z0-9_]*)\s*=\s*([^\n]+)$/gm;
const COMP_STMT_RE = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([A-Z][A-Za-z0-9_]*\s*\([^\n]*)$/gm;
const VAR_REF_RE = /\$[A-Za-z_][A-Za-z0-9_]*/g;

function parseStateDecls(code: string): Map<string, string> {
  const out = new Map<string, string>();
  STATE_DECL_RE.lastIndex = 0;
  for (let m = STATE_DECL_RE.exec(code); m; m = STATE_DECL_RE.exec(code)) {
    if (m[1] && m[2]) out.set(m[1], m[2].trim());
  }
  return out;
}

function parseCompBindings(code: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  COMP_STMT_RE.lastIndex = 0;
  for (let m = COMP_STMT_RE.exec(code); m; m = COMP_STMT_RE.exec(code)) {
    const id = m[1], rhs = m[2];
    if (!id || !rhs || id === "root") continue;
    const line = `${id} = ${rhs.trim()}`;
    const refs = new Set(rhs.match(VAR_REF_RE) ?? []);
    for (const ref of refs) {
      const list = out.get(ref);
      if (list) list.push(line);
      else out.set(ref, [line]);
    }
  }
  return out;
}

function isBlankLiteral(raw: string | undefined): boolean {
  if (!raw) return true;
  const trimmed = raw.trim();
  return trimmed === '""' || trimmed === "''" || trimmed === "null" || trimmed === '"{}"';
}

function parseLiteral(raw: string): { ok: true; value: unknown } | { ok: false } {
  const trimmed = raw.trim();
  if (trimmed === "true") return { ok: true, value: true };
  if (trimmed === "false") return { ok: true, value: false };
  if (trimmed === "null") return { ok: true, value: null };
  try {
    return { ok: true, value: JSON.parse(trimmed) };
  } catch {
    return { ok: false };
  }
}

function hasLiveValue(value: unknown): boolean {
  const inner = typeof value === "object" && value !== null && !Array.isArray(value) && "value" in value
    ? (value as { value: unknown }).value
    : value;
  if (inner === undefined || inner === null) return false;
  if (typeof inner === "string") return inner.trim().length > 0 && inner.trim() !== "{}";
  return true;
}

function replaceStateDecl(code: string, dollarKey: string, literal: string): string {
  const escaped = dollarKey.replace("$", "\\$");
  const rx = new RegExp(`^(\\s*)${escaped}\\s*=\\s*[^\\n]+$`, "m");
  return rx.test(code) ? code.replace(rx, (_all, indent: string) => `${indent}${dollarKey} = ${literal}`) : code;
}

export interface ReconciledFollowUpState {
  readonly code: string;
  readonly state: Record<string, unknown>;
  readonly rehydrate: boolean;
}

export function reconcileFollowUpState(
  baseCode: string,
  nextCode: string,
  currentState: Readonly<Record<string, unknown>>,
): ReconciledFollowUpState {
  if (!baseCode.trim() || !nextCode.trim()) return { code: nextCode, state: { ...currentState }, rehydrate: false };
  const baseDecls = parseStateDecls(baseCode);
  const nextDecls = parseStateDecls(nextCode);
  const baseBindings = parseCompBindings(baseCode);
  const nextBindings = parseCompBindings(nextCode);
  const nextState: Record<string, unknown> = { ...currentState };
  let code = nextCode;
  let rehydrate = false;

  const vars = new Set<string>([...baseDecls.keys(), ...nextDecls.keys(), ...baseBindings.keys(), ...nextBindings.keys()]);
  for (const dollarKey of vars) {
    const bareKey = dollarKey.slice(1);
    const hasDollar = Object.prototype.hasOwnProperty.call(nextState, dollarKey);
    const hasBare = Object.prototype.hasOwnProperty.call(nextState, bareKey);
    const liveVal = hasDollar ? nextState[dollarKey] : hasBare ? nextState[bareKey] : undefined;
    const baseDecl = baseDecls.get(dollarKey);
    const nextDecl = nextDecls.get(dollarKey);
    const baseLines = (baseBindings.get(dollarKey) ?? []).join("\n");
    const nextLines = (nextBindings.get(dollarKey) ?? []).join("\n");
    const compChanged = Boolean(baseLines && nextLines && baseLines !== nextLines);

    if (nextDecl !== undefined && nextDecl !== baseDecl) {
      if (isBlankLiteral(nextDecl)) {
        if (hasDollar || hasBare) {
          delete nextState[dollarKey];
          delete nextState[bareKey];
          rehydrate = true;
        }
      } else {
        const parsed = parseLiteral(nextDecl);
        if (parsed.ok) {
          nextState[dollarKey] = parsed.value;
          delete nextState[bareKey];
          rehydrate = true;
        } else if (hasDollar || hasBare) {
          delete nextState[dollarKey];
          delete nextState[bareKey];
          rehydrate = true;
        }
      }
      continue;
    }

    if (compChanged && (hasLiveValue(liveVal) || !isBlankLiteral(nextDecl))) {
      delete nextState[dollarKey];
      delete nextState[bareKey];
      code = replaceStateDecl(code, dollarKey, '""');
      rehydrate = true;
    }
  }

  return { code, state: nextState, rehydrate };
}
