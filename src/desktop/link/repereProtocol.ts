/**
 * What the AI sends back about a linked window: not prose, but "repères" — each one points at
 * a place in the window (a block it was shown, or the whole window) and carries a tiny card.
 * One line per item, fields separated by "|", so the reply can be read while it streams:
 *
 *   VERDICT|ok|Plutôt oui
 *   MARK|b12|chiffre|ok|Sous le prix habituel|Vu entre 139 et 165 €|−19 %||
 *   MARK|b4|faire|err|Date invalide|lumen.md:3||Corriger|fix:src/content/lumen.md
 *   FACT|89 €|par nuit
 *
 * Anything else (prose, patch blocks) is not a repère; prose only serves as a fallback card.
 */
import { isSafeSandboxPath } from "@/engine/openuiSanitize";
import { proseOf } from "./aiPatch";
import { formatLinkCanvasForHistory, parseLinkCanvas, stripLinkCanvas } from "./linkCanvasProtocol";
import { isPrivateLinkPath } from "./windowPrivacy";

export type RepereForm = "point" | "chiffre" | "faire" | "prive" | "reponse";
export type RepereTone = "point" | "ok" | "warn" | "err" | "info";
export type RepereAction =
  | { readonly kind: "go"; readonly label: string }
  | { readonly kind: "ask"; readonly label: string }
  | { readonly kind: "fix"; readonly label: string; readonly path: string }
  | { readonly kind: "draw"; readonly label: string; readonly brief: string };

export interface Repere {
  /** A block id the AI was shown ("b12"), or "win" for the whole window. */
  readonly anchor: string;
  readonly form: RepereForm;
  readonly tone: RepereTone;
  readonly title: string;
  readonly body: string;
  readonly big?: string;
  readonly action?: RepereAction;
  readonly facts?: ReadonlyArray<readonly [string, string]>;
}

export interface Verdict { readonly tone: RepereTone; readonly label: string }
export interface ReperesReply { readonly verdict: Verdict | null; readonly marks: readonly Repere[]; readonly canvasCode?: string }

const FORMS: readonly RepereForm[] = ["point", "chiffre", "faire", "prive", "reponse"];
const TONES: readonly RepereTone[] = ["point", "ok", "warn", "err", "info"];
const DEFAULT_TONE: Record<RepereForm, RepereTone> = { point: "point", chiffre: "ok", faire: "warn", prive: "point", reponse: "info" };
const OPENUI_MARKER_RE = /\]\]>openui:(?:content|config|context|end)(?:\?[^\s\]]*)?|\]\]>openui:[a-z]+(?:\?[^\s\]]*)?/g;
const OS_ROOT_PREFIX_RE = /^(?:etc|usr|var|proc|sys|dev|boot|root|sbin|bin|system|library|windows)\//i;
const ACTION_KIND_RE = /^(?:go|ask|fix:.+|draw:.+)$/i;
const QUIET_VERDICT_RE = /^(?:rien(?:\s+[àa]\s+(?:signaler|noter|reporter)|[\s'-]+d['’]?anormal)|nothing\s+to\s+(?:flag|report)|all\s+good|ras)$/i;
const URL_VALUE_RE = /^(?:https?:\/\/|www\.)/i;
export const MAX_MARKS = 5, PROACTIVE_MAX_MARKS = 3;
const MAX_FIX_PATH_CHARS = 200;

/** Keeps a field short and clean: the card never has to wrap a paragraph. */
export function clip(raw: string | undefined, max: number): string {
  const s = (raw ?? "").replace(/\[([^\]]+)\]\((?:https?:\/\/|\/)[^)]*\)/gi, "$1").replace(/[`*]|^(?:#+|>+)\s*/g, "").replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1), space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[,;:.\s]+$/, "")}…`;
}

const isActionKind = (raw: string): boolean => ACTION_KIND_RE.test(raw.trim());

function actionOf(label: string, kind: string): RepereAction | undefined {
  const l = clip(label, 22), k = kind.trim(), kl = k.toLowerCase();
  if (!l) return undefined;
  if (kl.startsWith("fix:")) {
    const rawPath = k.slice(4).trim();
    if (!rawPath || rawPath.length > MAX_FIX_PATH_CHARS || /[\r\n|]/.test(rawPath) || !isSafeSandboxPath(rawPath)) return undefined;
    const path = rawPath.replace(/^\.\//, "");
    if (!path || OS_ROOT_PREFIX_RE.test(path) || isPrivateLinkPath(path)) return undefined;
    return { kind: "fix", label: l, path };
  }
  if (kl.startsWith("draw:")) { const brief = clip(k.slice(5), 160); return brief ? { kind: "draw", label: l, brief } : undefined; }
  return kl === "go" ? { kind: "go", label: l } : kl === "ask" ? { kind: "ask", label: l } : undefined;
}

/** Splits on unescaped "|", turning "\|" into a literal pipe inside a field. */
function splitFields(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (ch === "\\" && line[i + 1] === "|") { cur += "|"; i += 1; continue; }
    if (ch === "|") { out.push(cur); cur = ""; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}

/** Recovers standard 9-field MARK slots when the LLM embeds raw "|" or omits empty `big`. */
function markFields(f: readonly string[], form: RepereForm): {
  title: string | undefined; body: string | undefined; big: string | undefined;
  actionLabel: string | undefined; actionKind: string | undefined;
} {
  if (f.length === 8 && form !== "chiffre" && isActionKind(f[7] ?? "")) return { title: f[4], body: f[5], big: undefined, actionLabel: f[6], actionKind: f[7] };
  if (f.length <= 9) return { title: f[4], body: f[5], big: f[6], actionLabel: f[7], actionKind: f[8] };
  const n = f.length, last = (f[n - 1] ?? "").trim(), prev = (f[n - 2] ?? "").trim(), hasBig = form === "chiffre";
  let kindIdx = -1;
  for (let i = 7; i < n; i += 1) {
    const cell = (f[i] ?? "").trim().toLowerCase();
    if (cell.startsWith("draw:") || cell.startsWith("fix:")) { kindIdx = i; break; }
  }
  if (kindIdx >= 8) {
    const labelIdx = kindIdx - 1;
    let bodyEnd = hasBig || !(f[labelIdx - 1] ?? "").trim() ? labelIdx - 1 : labelIdx;
    while (bodyEnd > 5 && !(f[bodyEnd - 1] ?? "").trim()) bodyEnd -= 1;
    return { title: f[4], body: f.slice(5, Math.max(5, bodyEnd)).join(" | "), big: hasBig ? f[labelIdx - 1] : undefined, actionLabel: f[labelIdx], actionKind: f.slice(kindIdx).join(" | ") };
  }
  if (isActionKind(last)) {
    let bodyEnd = hasBig || !(f[n - 3] ?? "").trim() ? n - 3 : n - 2;
    while (bodyEnd > 5 && !(f[bodyEnd - 1] ?? "").trim()) bodyEnd -= 1;
    return { title: f[4], body: f.slice(5, Math.max(5, bodyEnd)).join(" | "), big: hasBig ? f[n - 3] : undefined, actionLabel: f[n - 2], actionKind: last };
  }
  if (!last && !prev) {
    if (hasBig && n === 10 && !(f[n - 3] ?? "").trim()) return { title: f[4], body: f[5], big: f[6], actionLabel: "", actionKind: "" };
    let bodyEnd = hasBig || !(f[n - 3] ?? "").trim() ? n - 3 : n - 2;
    while (bodyEnd > 5 && !(f[bodyEnd - 1] ?? "").trim()) bodyEnd -= 1;
    return { title: f[4], body: f.slice(5, Math.max(5, bodyEnd)).join(" | "), big: hasBig ? f[n - 3] : undefined, actionLabel: "", actionKind: "" };
  }
  return { title: f[4], body: f.slice(5, n - 3).join(" | "), big: f[n - 3], actionLabel: f[n - 2], actionKind: f[n - 1] };
}

type AnchorKind = "block" | "explicit-win" | "fallback-win";
interface ParsedMark { mark: Repere; anchorKind: AnchorKind }

function markOf(f: readonly string[], known: (id: string) => boolean): ParsedMark | null {
  const rawForm = (f[2]?.trim() ?? "").toLowerCase();
  const form = (FORMS as readonly string[]).includes(rawForm) ? (rawForm as RepereForm) : "point";
  const slots = markFields(f, form);
  const title = clip(slots.title, 60);
  if (!title) return null;
  const rawTone = (f[3]?.trim() ?? "").toLowerCase();
  const tone = (TONES as readonly string[]).includes(rawTone) ? (rawTone as RepereTone) : DEFAULT_TONE[form];
  const id = (f[1] ?? "").trim().replace(/^\[|\]$/g, "").toLowerCase();
  const isBlock = id !== "win" && known(id);
  const anchorKind: AnchorKind = isBlock ? "block" : id === "win" ? "explicit-win" : "fallback-win";
  const big = clip(slots.big, 14);
  const action = actionOf(slots.actionLabel ?? "", slots.actionKind ?? "");
  return {
    anchorKind,
    mark: {
      anchor: isBlock ? id : "win",
      form, tone: form === "prive" ? "point" : tone, title, body: clip(slots.body, 140),
      ...(big && form === "chiffre" ? { big } : {}),
      ...(action && form !== "prive" ? { action } : {}),
    },
  };
}

function stripGatewayEnvelope(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[/g, "")
    .replace(OPENUI_MARKER_RE, (marker, offset: number, full: string) => {
      const prev = offset > 0 ? full[offset - 1] : "";
      const after = offset + marker.length;
      const next = after < full.length ? full[after] : "";
      if (prev && prev !== "\n" && next && next !== "\n") {
        const rest = full.slice(after);
        return /^(?:[-•]\s*)?(?:VERDICT|MARK|FACT)\s*\|/i.test(rest) || /^(?:root|[A-Za-z_]\w*)\s*=/i.test(rest) ? "\n" : "";
      }
      return "";
    })
    .replace(/\]\]>/g, "");
}

function stripFences(raw: string): string {
  return raw.replace(/^[ \t]*`{3,}[ \t]*[A-Za-z0-9_+.-]*[ \t]*(?:\n|$)/gm, "").replace(/^[ \t]*`{3,}[ \t]*$/gm, "");
}

function splitProseCard(s: string): { title: string; body: string } {
  const dot = s.search(/[.!?](\s|$)/);
  if (dot > 0 && dot < 59) return { title: clip(s.slice(0, dot + 1), 60), body: clip(s.slice(dot + 1), 140) };
  if (s.length <= 60) return { title: clip(s, 60), body: "" };
  const slice = s.slice(0, 59), space = slice.lastIndexOf(" ");
  const cut = space > 36 ? space : 59;
  return { title: `${clip(s.slice(0, cut), 59).replace(/[,;:.\s…]+$/, "")}…`, body: clip(s.slice(cut), 140) };
}

function extractProse(body: string): string {
  return proseOf(body).split("\n").filter((l) => !/^\s*(?:[-•]\s*)?(?:VERDICT|MARK|FACT)\s*\|/i.test(l)).join(" ").replace(/\s+/g, " ").trim();
}

function pickMarks(entries: readonly ParsedMark[], maxMarks: number): Repere[] {
  const blocks = entries.filter((e) => e.anchorKind === "block"), explicitWins = entries.filter((e) => e.anchorKind === "explicit-win");
  if (!blocks.length && !explicitWins.length) return entries.slice(0, maxMarks).map((e) => e.mark);
  // Real block anchors always keep priority over explicit "win" marks; hallucinated ids never steal slots.
  const keep = new Set<ParsedMark>(blocks.slice(0, maxMarks));
  let left = maxMarks - keep.size;
  for (const e of explicitWins) { if (left <= 0) break; keep.add(e); left -= 1; }
  return entries.filter((e) => keep.has(e)).map((e) => e.mark);
}

/**
 * Reads the protocol lines of a reply. While streaming (`final` false) the last, unfinished
 * line is left for later, so a card never shows half a title.
 */
export function parseReperes(text: string, known: (id: string) => boolean, final: boolean, maxMarks: number = MAX_MARKS): ReperesReply {
  const normalized = stripFences(stripGatewayEnvelope(text.replace(/\r\n|\r/g, "\n")));
  const splitCanvas = stripLinkCanvas(normalized);
  const canvasCode = splitCanvas.rawCanvas ? parseLinkCanvas(splitCanvas.rawCanvas, final || splitCanvas.closed) : undefined;
  const withoutCanvas = splitCanvas.body;
  const patchLine = withoutCanvas.search(/^[ \t]*<<<PATCH\b/m);
  const gluedPatch = patchLine < 0 ? withoutCanvas.search(/\|<<<PATCH\b/) : -1;
  const at = patchLine >= 0 ? patchLine : gluedPatch >= 0 ? gluedPatch + 1 : -1;
  const protoText = at < 0 ? withoutCanvas : withoutCanvas.slice(0, at);
  const rawUiCut = protoText.search(/^[ \t]*root\s*=\s*[A-Za-z_]\w*\s*\(/m);
  const declCut = protoText.search(/^[ \t]*(?:\$[A-Za-z_]\w*\s*=|[A-Za-z_]\w*\s*=\s*(?:SurfaceHeader|NotebookBoard|WeightedMatrix|LogStream|MetricStrip|SectionGrid|Card|Surface|TranslateCard|GlossCard|InkScene|InkPath|InkCallout|ScatterPlot|ScatterPoint|StepFlow|FlowNode|AnnotatedExcerpt|TextSpan|AxisCompare|AxisRow|LiveFormula|FormulaVar)\s*\()/m);
  const uiCut = rawUiCut >= 0 && declCut >= 0 ? Math.min(rawUiCut, declCut) : rawUiCut >= 0 ? rawUiCut : declCut;
  const body = uiCut >= 0 ? protoText.slice(0, uiCut) : protoText;
  const hasBoundary = Boolean(splitCanvas.rawCanvas) || (at >= 0 && (at === 0 || withoutCanvas[at - 1] === "\n")) || (uiCut >= 0 && (uiCut === 0 || protoText[uiCut - 1] === "\n"));
  const lines = body.split("\n");
  if (!final && !hasBoundary) lines.pop();
  let verdict: Verdict | null = null;
  const entries: ParsedMark[] = [];
  let lastEntry: ParsedMark | null = null;
  for (const raw of lines) {
    const line = raw.trim().replace(/^[-•]\s*/, "");
    if (!line) continue;
    const f = splitFields(line);
    const head = f[0]?.trim().toUpperCase();
    if (head === "VERDICT" && !verdict) {
      const label = clip(f.length > 3 ? f.slice(2).join(" | ") : f[2], 24);
      const tone = (f[1]?.trim() ?? "").toLowerCase();
      if (label) verdict = { label, tone: (TONES as readonly string[]).includes(tone) ? (tone as RepereTone) : "point" };
    } else if (head === "MARK") {
      const parsed = markOf(f, known);
      if (parsed) { entries.push(parsed); lastEntry = parsed; }
    } else if (head === "FACT" && lastEntry) {
      const rawVal = (f[1] ?? "").trim();
      if (URL_VALUE_RE.test(rawVal) || /https?:\/\//i.test(rawVal)) continue;
      const value = clip(f[1], 10);
      const label = clip(f.length > 3 ? f.slice(2).join(" | ") : f[2], 14);
      if (value && (lastEntry.mark.facts?.length ?? 0) < 3) {
        lastEntry.mark = { ...lastEntry.mark, facts: [...(lastEntry.mark.facts ?? []), [value, label] as const] };
      }
    }
  }
  const marks = pickMarks(entries, maxMarks);
  if (final && !marks.length) {
    if (verdict) {
      if (!QUIET_VERDICT_RE.test(verdict.label)) {
        marks.push({ anchor: "win", form: "reponse", tone: verdict.tone, title: verdict.label, body: clip(extractProse(body), 140) });
      }
    } else {
      const s = extractProse(body);
      if (s) {
        const { title, body: proseBody } = splitProseCard(s);
        marks.push({ anchor: "win", form: "reponse", tone: "info", title, body: proseBody });
      }
    }
  }
  return canvasCode ? { verdict, marks, canvasCode } : { verdict, marks };
}

const escapeHistoryField = (raw: string): string => raw.replace(/[\r\n]+/g, " ").replace(/\|/g, "/").trim();

const FALLBACK_META_RE = /^(?:b\d+|win|point|chiffre|faire|prive|reponse|ok|warn|err|info|go|ask|(?:fix|draw):.*)$/i;
/** Last-resort answer card when `parseReperes` yields no marks and no verdict. */
export function fallbackReplyMark(raw: string): Repere | null {
  const cleaned = stripLinkCanvas(stripFences(stripGatewayEnvelope(raw.replace(/\r\n|\r/g, "\n"))).replace(/\|?<<<PATCH[\s\S]*$/m, "")).body;
  const parts: string[] = [];
  for (const l of cleaned.split("\n")) {
    const trimmed = l.trim();
    if (!trimmed || /^(?:root\s*=|\$[A-Za-z_]\w*\s*=|[A-Za-z_]\w*\s*=\s*[A-Z]\w*\s*\()/.test(trimmed)) continue;
    const proto = /^(?:[-•]\s*)?(?:VERDICT|MARK|FACT)\s*\|(.*)$/i.exec(trimmed);
    const text = proto ? splitFields(proto[1] ?? "").map((s) => s.trim()).filter((s) => s && !FALLBACK_META_RE.test(s) && /[a-z0-9À-ÿ]{2}/i.test(s)).join(" — ") : trimmed;
    if (text) parts.push(text);
  }
  const prose = parts.join(" ").replace(/\s+/g, " ").trim();
  if (!/[a-z0-9À-ÿ]{2}/i.test(prose)) return null;
  const { title, body } = splitProseCard(prose);
  return title ? { anchor: "win", form: "reponse", tone: "info", title, body } : null;
}

/** The reply as it goes back into the conversation history: compact protocol + bounded `<<<CANVAS` block. */
export function replyForHistory(reply: ReperesReply): string {
  const v = reply.verdict ? [`VERDICT|${reply.verdict.tone}|${escapeHistoryField(reply.verdict.label)}`] : [];
  const marks = reply.marks.map((m) => {
    const anchor = escapeHistoryField(m.anchor), title = escapeHistoryField(m.title), body = escapeHistoryField(m.body), big = escapeHistoryField(m.big ?? "");
    if (!m.action) return `MARK|${anchor}|${m.form}|${m.tone}|${title}|${body}|${big}||`;
    const kind = m.action.kind === "fix" ? `fix:${escapeHistoryField(m.action.path)}` : m.action.kind === "draw" ? `draw:${escapeHistoryField(m.action.brief)}` : m.action.kind;
    return `MARK|${anchor}|${m.form}|${m.tone}|${title}|${body}|${big}|${escapeHistoryField(m.action.label)}|${kind}`;
  });
  const canvas = formatLinkCanvasForHistory(reply.canvasCode);
  return [...v, ...marks, ...(canvas ? [canvas] : [])].join("\n");
}
