/**
 * Safe recursive-descent arithmetic expression evaluator for `LiveFormula`.
 * Zero `eval`, zero `Function`, bounded tokens & recursion depth, pure math functions only.
 */

type Tok =
  | { readonly k: "num"; readonly v: number }
  | { readonly k: "id"; readonly v: string }
  | { readonly k: "op"; readonly v: string }
  | { readonly k: "lp" }
  | { readonly k: "rp" }
  | { readonly k: "comma" };

const MAX_EXPR_CHARS = 320;
const MAX_TOKENS = 180;
const MAX_DEPTH = 24;

const PURE_FUNCS: Readonly<Record<string, (args: readonly number[]) => number>> = {
  min: (a) => (a.length > 0 ? Math.min(...a) : NaN),
  max: (a) => (a.length > 0 ? Math.max(...a) : NaN),
  abs: (a) => (a.length === 1 ? Math.abs(a[0]!) : NaN),
  round: (a) => (a.length === 1 ? Math.round(a[0]!) : a.length === 2 ? Math.round(a[0]! * 10 ** a[1]!) / 10 ** a[1]! : NaN),
  floor: (a) => (a.length === 1 ? Math.floor(a[0]!) : NaN),
  ceil: (a) => (a.length === 1 ? Math.ceil(a[0]!) : NaN),
  sqrt: (a) => (a.length === 1 && a[0]! >= 0 ? Math.sqrt(a[0]!) : NaN),
  pow: (a) => (a.length === 2 ? Math.pow(a[0]!, a[1]!) : NaN),
  clamp: (a) => (a.length === 3 ? Math.min(a[2]!, Math.max(a[1]!, a[0]!)) : NaN),
  log: (a) => (a.length === 1 && a[0]! > 0 ? Math.log(a[0]!) : NaN),
  log10: (a) => (a.length === 1 && a[0]! > 0 ? Math.log10(a[0]!) : NaN),
};

/** Normalizes accented/Unicode variable keys (`coût` -> `cout`, `durée` -> `duree`) to safe ASCII identifiers. */
export function normalizeFormulaKey(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[œŒ]/g, "oe")
    .replace(/[æÆ]/g, "ae")
    .replace(/[^A-Za-z0-9_]/g, "");
}

function tokenize(expr: string): Tok[] | null {
  if (!expr || expr.length > MAX_EXPR_CHARS) return null;
  const out: Tok[] = [];
  let i = 0;
  while (i < expr.length) {
    if (out.length >= MAX_TOKENS) return null;
    const ch = expr[i]!;
    if (/\s/.test(ch)) { i += 1; continue; }
    if (ch === "(") { out.push({ k: "lp" }); i += 1; continue; }
    if (ch === ")") { out.push({ k: "rp" }); i += 1; continue; }
    if (ch === ",") { out.push({ k: "comma" }); i += 1; continue; }
    if (ch === "*" && expr[i + 1] === "*") { out.push({ k: "op", v: "^" }); i += 2; continue; }
    if ("+-*/%^".includes(ch)) { out.push({ k: "op", v: ch }); i += 1; continue; }
    if (ch === "×") { out.push({ k: "op", v: "*" }); i += 1; continue; }
    if (ch === "÷") { out.push({ k: "op", v: "/" }); i += 1; continue; }
    if (ch === "−") { out.push({ k: "op", v: "-" }); i += 1; continue; }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      let dots = 0;
      while (j < expr.length && /[0-9.]/.test(expr[j]!)) {
        if (expr[j] === ".") dots += 1;
        j += 1;
      }
      if (dots > 1) return null;
      if (j < expr.length && (expr[j] === "e" || expr[j] === "E")) {
        let k = j + 1;
        if (k < expr.length && (expr[k] === "+" || expr[k] === "-")) k += 1;
        const expStart = k;
        while (k < expr.length && /[0-9]/.test(expr[k]!)) k += 1;
        if (k > expStart) j = k;
      }
      const num = Number(expr.slice(i, j));
      if (!Number.isFinite(num)) return null;
      out.push({ k: "num", v: num });
      i = j;
      continue;
    }
    if (/[\p{L}_]/u.test(ch)) {
      let j = i;
      while (j < expr.length && /[\p{L}\p{M}\p{N}_]/u.test(expr[j]!)) j += 1;
      const norm = normalizeFormulaKey(expr.slice(i, j));
      if (!norm || !/^[A-Za-z_]/.test(norm)) return null;
      out.push({ k: "id", v: norm });
      i = j;
      continue;
    }
    return null;
  }
  return out.length > 0 ? out : null;
}

/** Evaluates a safe arithmetic expression with variable bindings; returns `null` on any invalid syntax or overflow. */
export function evalSafeFormula(expr: string, vars: Readonly<Record<string, number>>): number | null {
  const tokens = tokenize(expr.trim());
  if (!tokens) return null;
  const normVars: Record<string, number> = {};
  const lowerVars: Record<string, number> = {};
  for (const [k, v] of Object.entries(vars)) {
    if (!Number.isFinite(v)) continue;
    const nk = normalizeFormulaKey(k);
    if (!nk) continue;
    if (!Object.hasOwn(normVars, nk) || k === nk) normVars[nk] = v;
    const lk = nk.toLowerCase();
    if (!Object.hasOwn(lowerVars, lk) || k === lk) lowerVars[lk] = v;
  }
  let pos = 0;

  const peek = (): Tok | undefined => tokens[pos];
  const take = (): Tok | undefined => tokens[pos++];

  const parseAdd = (depth: number): number => {
    if (depth > MAX_DEPTH) return NaN;
    let left = parseMul(depth + 1);
    while (true) {
      const t = peek();
      if (t?.k !== "op" || (t.v !== "+" && t.v !== "-")) break;
      take();
      const right = parseMul(depth + 1);
      left = t.v === "+" ? left + right : left - right;
    }
    return left;
  };

  const parseMul = (depth: number): number => {
    if (depth > MAX_DEPTH) return NaN;
    let left = parsePow(depth + 1);
    while (true) {
      const t = peek();
      if (t?.k !== "op" || (t.v !== "*" && t.v !== "/" && t.v !== "%")) break;
      take();
      const right = parsePow(depth + 1);
      if ((t.v === "/" || t.v === "%") && right === 0) return NaN;
      left = t.v === "*" ? left * right : t.v === "/" ? left / right : left % right;
    }
    return left;
  };

  const parsePow = (depth: number): number => {
    if (depth > MAX_DEPTH) return NaN;
    const base = parseUnary(depth + 1);
    const t = peek();
    if (t?.k === "op" && t.v === "^") {
      take();
      const exp = parsePow(depth + 1);
      return Math.pow(base, exp);
    }
    return base;
  };

  const parseUnary = (depth: number): number => {
    if (depth > MAX_DEPTH) return NaN;
    const t = peek();
    if (t?.k === "op" && (t.v === "+" || t.v === "-")) {
      take();
      const val = parseUnary(depth + 1);
      return t.v === "-" ? -val : val;
    }
    return parseAtom(depth + 1);
  };

  const parseAtom = (depth: number): number => {
    if (depth > MAX_DEPTH) return NaN;
    const t = take();
    if (!t) return NaN;
    if (t.k === "num") return t.v;
    if (t.k === "lp") {
      const inner = parseAdd(depth + 1);
      const close = take();
      return close?.k === "rp" ? inner : NaN;
    }
    if (t.k === "id") {
      const next = peek();
      if (next?.k === "lp") {
        const fn = PURE_FUNCS[t.v.toLowerCase()];
        if (!fn) return NaN;
        take();
        const args: number[] = [];
        if (peek()?.k !== "rp") {
          args.push(parseAdd(depth + 1));
          while (peek()?.k === "comma") {
            take();
            if (args.length >= 6) return NaN;
            args.push(parseAdd(depth + 1));
          }
        }
        const close = take();
        return close?.k === "rp" ? fn(args) : NaN;
      }
      if (t.v === "PI" || t.v === "pi") return Math.PI;
      if (Object.hasOwn(normVars, t.v)) return normVars[t.v]!;
      const lv = t.v.toLowerCase();
      if (Object.hasOwn(lowerVars, lv)) return lowerVars[lv]!;
      return NaN;
    }
    return NaN;
  };

  const result = parseAdd(0);
  return pos === tokens.length && Number.isFinite(result) ? result : null;
}
