import type { NotebookPaper } from "@/engine/notebookIntent";
import { ALL_OUTIL_IDS } from "@/engine/outilsCatalog";
import type { NotebookState } from "@/openui/components/notebook/notebookModel";
import type { CreationKind, CreationPreview } from "./savedCreations";
const MAX_LINES = 5, MAX_LINE = 64, MAX_HEADLINE = 36;
const LIST_KEYS = ["steps", "events", "habits", "plants", "subs", "subscriptions", "commits", "prs", "issues", "files", "messages"] as const;
const CODE_IGNORE = new Set(["", "fr", "en", "lined", "grid", "dotted", "blank"]);
const COLON_PROP_RE = /^[^:\n]+:\d+(?:[.,]\d+)?:\d(?:,\d)+$/;
type MoneyLocale = { readonly lang: "fr" | "en"; readonly currency: "$" | "£" | "€" };
type Dict = Record<string, unknown>;
type NotebookPage = NotebookState["pages"][number];
type NotebookRow = NotebookPage["rows"][number];
interface Draft { headline?: string; lines: string[]; bars: number[]; paperStyle?: NotebookPaper; pageCount?: number; doneCount?: number; totalCount?: number; }
const isDict = (v: unknown): v is Dict => typeof v === "object" && v !== null && !Array.isArray(v);
const clip = (raw: string, max = MAX_LINE): string => { const c = raw.replace(/\s+/g, " ").trim(); return c.length <= max ? c : `${c.slice(0, Math.max(0, max - 1)).trimEnd()}…`; };
const numOf = (v: unknown): number | undefined => typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined;
const fmtNum = (v: number, digits = 1, lang: "fr" | "en" = "fr"): string => { const f = 10 ** digits, r = Math.round(v * f) / f, t = Number.isInteger(r) ? String(r) : r.toFixed(digits).replace(/0+$/, "").replace(/\.$/, ""); return lang === "en" ? t : t.replace(".", ","); };
const fmtMoney = (v: number, digits: number, loc: MoneyLocale): string => { const r = Math.round(v * 10 ** digits) / 10 ** digits; return loc.lang === "en" ? `${loc.currency}${digits === 2 && !Number.isInteger(r) ? r.toFixed(2) : fmtNum(r, digits, "en")}` : `${fmtNum(r, digits, "fr")} ${loc.currency}`; };
function detectMoneyLocale(code: string | undefined, snapshot: unknown, payloads: readonly Dict[]): MoneyLocale {
  const src = code ?? "", sigText = isDict(snapshot) && typeof snapshot.sig === "string" ? snapshot.sig : "";
  const isEn = /,\s*"en"\s*\)/.test(src) || /"lang"\s*:\s*"en"/.test(sigText) || payloads.some((p) => p.lang === "en");
  const lang: "fr" | "en" = isEn ? "en" : "fr";
  const lit = `${src.replace(/\$[A-Za-z_]\w*/g, "")} ${sigText} ${payloads.map((p) => (typeof p.place === "string" ? p.place : "")).join(" ")}`;
  const currency: "$" | "£" | "€" = lit.includes("£") ? "£" : lit.includes("€") ? "€" : lit.includes("$") || lang === "en" ? "$" : "€";
  return { lang, currency };
}
const firstText = (rec: Dict, keys: readonly string[]): string => { for (const k of keys) { const v = rec[k]; if (typeof v === "string" && v.trim()) return v.trim(); } return ""; };
const pct = (v: number): number => Math.max(0, Math.min(100, v));
const toClock = (sec: number): string => { const t = Math.max(0, Math.round(sec)); return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };
/** Builds a compact notebook preview from the active (or first non-empty) page. */
export function buildNotebookPreview(nb: NotebookState): CreationPreview {
  const pages = Array.isArray(nb.pages) ? nb.pages : [];
  const rowsOf = (p: NotebookPage): NotebookRow[] => (Array.isArray(p.rows) ? p.rows : []);
  const freeOf = (p: NotebookPage): string => (typeof p.freeText === "string" ? p.freeText : "");
  const hasContent = (p: NotebookPage): boolean => rowsOf(p).some((r) => typeof r.text === "string" && r.text.trim().length > 0) || freeOf(p).trim().length > 0;
  const paperOf = (v: unknown): NotebookPaper => (v === "grid" ? "grid" : "lined");
  const active = pages[nb.activeIdx] ?? pages[0], page = active && hasContent(active) ? active : (pages.find(hasContent) ?? active);
  if (!page) return { kind: "notebook", lines: [], paperStyle: paperOf(nb.paperStyle), pageCount: pages.length, doneCount: 0, totalCount: 0 };
  let doneCount = 0, totalCount = 0; const lines: string[] = [];
  for (const row of rowsOf(page)) {
    const text = typeof row.text === "string" ? row.text.trim() : "";
    if (row.kind === "task") { totalCount += 1; if (row.done) doneCount += 1; }
    if (text && lines.length < MAX_LINES) lines.push(clip(row.kind === "section" ? text.toUpperCase() : row.kind === "task" ? `${row.done ? "[x]" : "[ ]"} ${text}` : `• ${text}`));
  }
  if (lines.length < MAX_LINES) for (const raw of freeOf(page).split(/\r?\n/)) { if (lines.length >= MAX_LINES) break; const t = raw.trim(); if (t) lines.push(clip(t)); }
  return { kind: "notebook", ...(totalCount > 0 ? { headline: `${doneCount} / ${totalCount}` } : {}), lines, paperStyle: paperOf(page.paperStyle ?? nb.paperStyle), pageCount: pages.length, doneCount, totalCount };
}
/** Infers the creation family from its tool id and OpenUI program. */
export function inferCreationKind(toolId: string | undefined, code: string): CreationKind {
  if (/\bNotebookBoard\s*\(/.test(code)) return "notebook";
  if (toolId?.startsWith("git-") || toolId?.startsWith("github-") || toolId?.startsWith("gh-")) return "dev";
  if (toolId === "gmail" || toolId === "drive" || toolId === "calendar") return "workspace";
  if (toolId?.startsWith("monid-")) return "monid";
  if (toolId && ((ALL_OUTIL_IDS as readonly string[]).includes(toolId) || toolId.length > 0)) return "outil";
  return "rich";
}
const escapeRx = (v: string): string => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const stripQuoted = (line: string): string => line.replace(/(["'])(?:\\.|(?!\1).)*\1/g, " ");
const lineIdentifiers = (line: string): string[] => stripQuoted(line).match(/[A-Za-z_$][\w$]*/g) ?? [];
/** Extracts only one tool binding, its dependencies, and a single-item Surface root. */
export function extractSingleToolProgram(code: string, componentName: string, preferredStateVar?: string): string {
  const trimmedCode = code.trim(), component = componentName.trim();
  if (!component || !trimmedCode) return trimmedCode;
  const lines = code.split(/\r?\n/);
  const compRe = new RegExp(`^\\s*([A-Za-z_$][\\w$]*)\\s*=\\s*${escapeRx(component)}\\s*\\(`);
  const surfaceRe = /^\s*([A-Za-z_$][\w$]*)\s*=\s*Surface\s*\(\s*\[([^\]]*)\]\s*\)/;
  const rawPref = preferredStateVar?.trim();
  const prefVar = rawPref ? (rawPref.startsWith("$") ? rawPref : `$${rawPref}`) : undefined;
  const matches: Array<{ idx: number; toolVar: string }> = [];
  let surfaceIdx = -1, surfaceVar = "root", surfaceItems: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const cm = compRe.exec(line);
    if (cm?.[1]) matches.push({ idx: i, toolVar: cm[1] });
    if (surfaceIdx < 0) { const m = surfaceRe.exec(line); if (m) { surfaceIdx = i; surfaceVar = m[1] ?? "root"; surfaceItems = (m[2] ?? "").split(",").map((p) => p.trim()).filter(Boolean); } }
  }
  const picked = (prefVar ? matches.find((m) => lineIdentifiers(lines[m.idx] ?? "").includes(prefVar)) : undefined) ?? matches[0];
  const bindingIdx = picked?.idx ?? -1, toolVar = picked?.toolVar ?? "";
  if (bindingIdx < 0 || surfaceIdx < 0 || surfaceItems.length <= 1) return trimmedCode;
  const assignments = new Map<string, number>();
  for (let i = 0; i < lines.length; i += 1) { const m = /^\s*([A-Za-z_$][\w$]*)\s*=/.exec(lines[i] ?? ""), name = m?.[1]; if (name && !assignments.has(name)) assignments.set(name, i); }
  const needed = new Set<number>(), queue = lineIdentifiers(lines[bindingIdx] ?? "").filter((n) => n !== component && n !== toolVar);
  for (let name = queue.shift(); name; name = queue.shift()) {
    const idx = assignments.get(name);
    if (idx === undefined || idx === bindingIdx || idx === surfaceIdx || needed.has(idx)) continue;
    needed.add(idx); queue.push(...lineIdentifiers(lines[idx] ?? ""));
  }
  const decls = Array.from(needed).sort((a, b) => a - b).map((i) => (lines[i] ?? "").trim()).filter(Boolean);
  return [...decls, (lines[bindingIdx] ?? "").trim(), `${surfaceVar} = Surface([${toolVar}])`].join("\n");
}
function findNotebookState(state: Readonly<Record<string, unknown>> | undefined): NotebookState | null {
  if (!state) return null;
  const inspect = (value: unknown): NotebookState | null => {
    let cur = value;
    if (typeof cur === "string" && cur.trim().startsWith("{")) { try { cur = JSON.parse(cur) as unknown; } catch { return null; } }
    if (!isDict(cur)) return null;
    if (Array.isArray(cur.pages)) return cur as unknown as NotebookState;
    const data = cur.data;
    return isDict(data) && Array.isArray(data.pages) ? (data as unknown as NotebookState) : null;
  };
  const own = inspect(state); if (own) return own;
  for (const value of Object.values(state)) { const found = inspect(value); if (found) return found; }
  return null;
}
function collectPayloads(state: Readonly<Record<string, unknown>> | undefined, snapshot: unknown): Dict[] {
  const out: Dict[] = [];
  function visit(value: unknown, depth: number): void {
    if (depth > 5 || value === null || value === undefined || out.length > 32) return;
    if (typeof value === "string") {
      const text = value.trim();
      if (!text.startsWith("{") && !text.startsWith("[")) return;
      try { visit(JSON.parse(text) as unknown, depth + 1); } catch { /* corrupt JSON ignored */ }
      return;
    }
    if (Array.isArray(value)) { for (const entry of value) visit(entry, depth + 1); return; }
    if (!isDict(value)) return;
    if (value.data !== null && typeof value.data === "object") visit(value.data, depth + 1);
    out.push(value);
    for (const [key, entry] of Object.entries(value)) {
      if (key === "data" || key === "pages" || key === "rows" || key === "sig") continue;
      if (typeof entry === "string" && entry.trim().startsWith("{")) visit(entry, depth + 1);
      else if (entry !== null && typeof entry === "object") visit(entry, depth + 1);
    }
  }
  if (state) for (const value of Object.values(state)) visit(value, 0);
  visit(snapshot, 0);
  return out;
}
function extractPayload(rec: Dict, draft: Draft, loc: MoneyLocale): void {
  if (Array.isArray(rec.timers)) for (const raw of rec.timers) {
    if (!isDict(raw)) continue;
    const minutes = numOf(raw.minutes), label = firstText(raw, ["label", "title", "name"]);
    const seconds = numOf(raw.remainingSec) ?? numOf(raw.seconds) ?? (minutes !== undefined ? minutes * 60 : undefined);
    if (seconds !== undefined && !draft.headline) draft.headline = toClock(seconds);
    if (label) draft.lines.push(label);
  }
  if (Array.isArray(rec.items)) {
    const ordered = [...rec.items.filter(isDict), ...rec.items.filter((e) => !isDict(e))];
    let doneCount = 0, total = 0, hasDone = false, priceSum = 0, hasPrice = false;
    for (const raw of ordered) {
      const item = isDict(raw) ? raw : null, label = item ? firstText(item, ["label", "name", "title", "text", "item"]) : typeof raw === "string" ? raw.trim() : "";
      if (!label || (!item && COLON_PROP_RE.test(label))) continue;
      total += 1;
      const qty = item ? numOf(item.q) ?? numOf(item.qty) ?? numOf(item.quantity) : undefined, suffix = qty !== undefined && qty > 1 ? ` ×${fmtNum(qty, 0, loc.lang)}` : "";
      const price = item ? numOf(item.price) : undefined;
      if (item && typeof item.done === "boolean") { hasDone = true; if (item.done) doneCount += 1; draft.lines.push(`${item.done ? "[x]" : "[ ]"} ${label}${suffix}`); }
      else if (price !== undefined && price > 0) { priceSum += price; hasPrice = true; draft.lines.push(`• ${label}${suffix} · ${fmtMoney(price, 2, loc)}`); }
      else draft.lines.push(`• ${label}${suffix}`);
    }
    if (hasDone && total > 0 && !draft.headline) draft.headline = `${total - doneCount}/${total}`;
    else if (hasPrice && !draft.headline) {
      const tipPct = Math.max(0, numOf(rec.tip) ?? 0);
      draft.headline = fmtMoney(priceSum * (1 + tipPct / 100), 2, loc);
    }
  }
  if (Array.isArray(rec.envelopes)) for (const raw of rec.envelopes) {
    if (!isDict(raw)) { if (typeof raw === "string" && raw.trim() && !COLON_PROP_RE.test(raw.trim())) draft.lines.push(raw.trim()); continue; }
    const name = firstText(raw, ["name", "label", "title"]), budget = numOf(raw.budget) ?? numOf(raw.limit) ?? numOf(raw.total), spent = numOf(raw.spent) ?? 0;
    const left = numOf(raw.left) ?? numOf(raw.remaining) ?? (budget !== undefined ? budget - spent : undefined);
    if (left === undefined) continue;
    draft.lines.push(name ? `${name} · ${fmtMoney(left, 1, loc)}` : fmtMoney(left, 1, loc)); if (budget !== undefined && budget > 0) draft.bars.push((left / budget) * 100);
  }
  const goalMl = numOf(rec.goalMl);
  if (goalMl !== undefined && goalMl > 0 && Array.isArray(rec.drinks)) {
    let totalMl = 0; for (const raw of rec.drinks) { const amount = numOf(raw) ?? (isDict(raw) ? numOf(raw.ml) ?? numOf(raw.amount) : undefined); if (amount !== undefined) totalMl += amount; }
    if (!draft.headline) draft.headline = `${fmtNum(totalMl / 1000, 1, loc.lang)} L`;
    draft.bars.push((totalMl / goalMl) * 100);
  }
  for (const key of LIST_KEYS) {
    const list = rec[key]; if (!Array.isArray(list) || list.length === 0) continue;
    let sum = 0, hasAmount = false;
    for (const raw of list) {
      if (typeof raw === "string") { if (raw.trim() && !COLON_PROP_RE.test(raw.trim())) draft.lines.push(raw.trim()); continue; } if (!isDict(raw)) continue;
      const label = firstText(raw, ["label", "name", "title", "subject", "message", "text", "path"]), amount = numOf(raw.price) ?? numOf(raw.amount);
      if (label) draft.lines.push(label); if (amount !== undefined) { sum += amount; hasAmount = true; }
    }
    if (!draft.headline) draft.headline = hasAmount ? fmtMoney(sum, 2, loc) : String(list.length);
  }
  const target = numOf(rec.target), saved = numOf(rec.saved);
  if (target !== undefined && saved !== undefined && target > 0) {
    if (!draft.headline) draft.headline = loc.lang === "en" ? `${fmtMoney(saved, 1, loc)} / ${fmtMoney(target, 1, loc)}` : `${fmtNum(saved, 1, "fr")} / ${fmtMoney(target, 1, loc)}`;
    draft.bars.push((saved / target) * 100);
  }
}
function visibleNodeText(el: HTMLElement): string {
  if (el.classList?.contains("tm-liquid")) return (el.getAttribute("aria-label") ?? "").replace(/\s+/g, " ").trim();
  const parts: string[] = [];
  const walk = (node: Node): void => {
    if (node.nodeType === 3) { parts.push(node.textContent ?? ""); return; }
    if (node.nodeType !== 1) return;
    const child = node as HTMLElement;
    if (child.getAttribute("aria-hidden") === "true" || child.classList?.contains("sr-only") || child.classList?.contains("tm-dghost") || child.classList?.contains("tm-dout")) return;
    if (child.classList?.contains("tm-liquid")) { parts.push(child.getAttribute("aria-label") ?? ""); return; }
    for (const c of Array.from(child.childNodes)) walk(c);
  };
  walk(el);
  return parts.join("").replace(/\s+/g, " ").trim();
}
function extractFromDom(domEl: HTMLElement, title: string | undefined, draft: Draft): void {
  if (typeof domEl.querySelectorAll !== "function") return;
  const nodes = Array.from(domEl.querySelectorAll(".tm-liquid, .num, h1, h2, h3, h4, li, [data-flip-id], label, strong, p, span"));
  const seen = new Set<string>(), cleanTitle = (title ?? "").trim().toLowerCase(), metricRe = /^[$£€]?[\d\s.,:/+−-]{1,18}(?:€|\$|£|L|ml|%|h|min|s|j)?$/i;
  for (const node of nodes) {
    const el = node as HTMLElement;
    if (el.closest?.('[aria-hidden="true"], .sr-only, .tm-dslot, .tm-dghost, .tm-dout, .outil-ctx-menu, .sk-note')) continue;
    const text = visibleNodeText(el), button = el.closest?.("button");
    if (!text || text.length > MAX_LINE || /^[×+−\-–—✕✓✗•·]$/.test(text)) continue;
    if (button && (visibleNodeText(button).length <= 1 || /^[×+−\-–—✕✓✗]$/.test(text))) continue;
    const key = text.toLowerCase(); if (seen.has(key) || (cleanTitle && key === cleanTitle)) continue; seen.add(key);
    if (!draft.headline && metricRe.test(text)) { draft.headline = text; continue; }
    if (draft.lines.length < MAX_LINES && text.length >= 2) draft.lines.push(text);
    if (draft.lines.length >= MAX_LINES && draft.headline) break;
  }
}
function extractCodeLiterals(code: string, title: string | undefined, draft: Draft): void {
  const cleanTitle = (title ?? "").trim().toLowerCase(), seen = new Set<string>(), literalRe = /"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'/g;
  for (const match of code.matchAll(literalRe)) {
    const raw = match[1] ?? match[2] ?? "";
    const text = raw.replace(/\\(.)/g, (_, ch: string) => (ch === "n" || ch === "t" ? " " : ch)).replace(/\s+/g, " ").trim();
    if (!text || CODE_IGNORE.has(text.toLowerCase()) || (cleanTitle && text.toLowerCase() === cleanTitle)) continue;
    if (/^[{\[]/.test(text) || COLON_PROP_RE.test(text) || seen.has(text)) continue;
    seen.add(text); draft.lines.push(text); if (draft.lines.length >= MAX_LINES) break;
  }
}
function finalizeDraft(draft: Draft, kind: CreationKind): CreationPreview {
  const lines: string[] = [], seen = new Set<string>();
  for (const raw of draft.lines) {
    if (lines.length >= MAX_LINES) break;
    const line = clip(raw, MAX_LINE); if (line && !seen.has(line)) { seen.add(line); lines.push(line); }
  }
  const bars = draft.bars.filter((v) => Number.isFinite(v)).slice(0, 6).map(pct), headline = draft.headline ? clip(draft.headline, MAX_HEADLINE) : "";
  return { kind, ...(headline ? { headline } : {}), lines, ...(draft.paperStyle ? { paperStyle: draft.paperStyle } : {}), ...(draft.pageCount !== undefined ? { pageCount: draft.pageCount } : {}), ...(draft.doneCount !== undefined ? { doneCount: draft.doneCount } : {}), ...(draft.totalCount !== undefined ? { totalCount: draft.totalCount } : {}), ...(bars.length > 0 ? { bars } : {}) };
}
/** Builds a compact, real-data preview from state, snapshot, DOM, or code literals. */
export function buildCreationPreview(opts: {
  kind: CreationKind; toolId?: string; title?: string; code?: string;
  state?: Readonly<Record<string, unknown>>; toolStateSnapshot?: unknown; domEl?: HTMLElement | null;
}): CreationPreview {
  const draft: Draft = { lines: [], bars: [] };
  try {
    if (opts.kind === "notebook") { const notebook = findNotebookState(opts.state); if (notebook) return buildNotebookPreview(notebook); }
    const payloads = collectPayloads(opts.state, opts.toolStateSnapshot);
    const loc = detectMoneyLocale(opts.code, opts.toolStateSnapshot, payloads);
    for (const payload of payloads) extractPayload(payload, draft, loc);
    if (draft.lines.length === 0 && opts.code) extractCodeLiterals(opts.code, opts.title, draft);
    if (draft.lines.length === 0 && opts.domEl) extractFromDom(opts.domEl, opts.title, draft);
    return finalizeDraft(draft, opts.kind);
  } catch { return { kind: opts.kind, lines: [] }; }
}
/** Formats an elapsed timestamp for FR/EN recency labels. */
export function formatRelativeTime(ts: number, lang: "fr" | "en", nowMs = Date.now()): string {
  const diff = Math.max(0, nowMs - ts), fr = lang === "fr";
  if (diff < 60_000) return fr ? "À l’instant" : "Just now";
  if (diff < 3_600_000) { const m = Math.floor(diff / 60_000); return fr ? `Il y a ${m} min` : `${m}m ago`; }
  if (diff < 86_400_000) { const h = Math.floor(diff / 3_600_000); return fr ? `Il y a ${h} h` : `${h}h ago`; }
  if (diff < 172_800_000) return fr ? "Hier" : "Yesterday";
  return new Date(ts).toLocaleDateString(fr ? "fr-FR" : "en-US", { day: "numeric", month: "short" });
}
