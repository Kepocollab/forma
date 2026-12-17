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
import { proseOf } from "./aiPatch";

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
export interface ReperesReply { readonly verdict: Verdict | null; readonly marks: readonly Repere[] }

const FORMS: readonly RepereForm[] = ["point", "chiffre", "faire", "prive", "reponse"];
const TONES: readonly RepereTone[] = ["point", "ok", "warn", "err", "info"];
const DEFAULT_TONE: Record<RepereForm, RepereTone> = { point: "point", chiffre: "ok", faire: "warn", prive: "point", reponse: "info" };
export const MAX_MARKS = 5;
export const PROACTIVE_MAX_MARKS = 3;

/** Keeps a field short and clean: the card never has to wrap a paragraph. */
export function clip(raw: string | undefined, max: number): string {
  const s = (raw ?? "").replace(/[`*]|^#+\s*/g, "").replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1), space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[,;:.\s]+$/, "")}…`;
}

function actionOf(label: string, kind: string): RepereAction | undefined {
  const l = clip(label, 22), k = kind.trim();
  if (!l) return undefined;
  if (k.startsWith("fix:")) { const path = k.slice(4).trim().replace(/^\.?\//, ""); return path ? { kind: "fix", label: l, path } : undefined; }
  if (k.startsWith("draw:")) { const brief = clip(k.slice(5), 160); return brief ? { kind: "draw", label: l, brief } : undefined; }
  if (k === "go") return { kind: "go", label: l };
  if (k === "ask") return { kind: "ask", label: l };
  return undefined;
}

function markOf(f: readonly string[], known: (id: string) => boolean): Repere | null {
  const rawForm = f[2]?.trim() ?? "";
  const form = (FORMS as readonly string[]).includes(rawForm) ? (rawForm as RepereForm) : "point";
  const title = clip(f[4], 60);
  if (!title) return null;
  const rawTone = f[3]?.trim() ?? "";
  const tone = (TONES as readonly string[]).includes(rawTone) ? (rawTone as RepereTone) : DEFAULT_TONE[form];
  const id = (f[1] ?? "").trim().replace(/^\[|\]$/g, "").toLowerCase();
  const big = clip(f[6], 14);
  const action = actionOf(f[7] ?? "", f[8] ?? "");
  return {
    anchor: id !== "win" && known(id) ? id : "win",
    form, tone: form === "prive" ? "point" : tone, title, body: clip(f[5], 140),
    ...(big && form === "chiffre" ? { big } : {}),
    ...(action && form !== "prive" ? { action } : {}),
  };
}

/**
 * Reads the protocol lines of a reply. While streaming (`final` false) the last, unfinished
 * line is left for later, so a card never shows half a title.
 */
export function parseReperes(text: string, known: (id: string) => boolean, final: boolean, maxMarks: number = MAX_MARKS): ReperesReply {
  const at = text.indexOf("<<<PATCH");
  const stripped = (at < 0 ? text : text.slice(0, at))
    .replace(/\r\n/g, "\n")
    .replace(/\]\]>openui:[^\n]*\n?/gi, "\n")
    .replace(/```[a-z]*\n?|```/g, "");
  const uiCut = stripped.search(/^\s*root\s*=\s*Surface\s*\(/m);
  const body = uiCut >= 0 ? stripped.slice(0, uiCut) : stripped;
  const lines = body.split("\n");
  if (!final && at < 0) lines.pop();
  let verdict: Verdict | null = null;
  const marks: Repere[] = [];
  for (const raw of lines) {
    const line = raw.trim().replace(/^[-•]\s*/, "");
    const f = line.split("|");
    const head = f[0]?.trim().toUpperCase();
    if (head === "VERDICT" && !verdict) {
      const label = clip(f[2], 24), tone = f[1]?.trim() ?? "";
      if (label) verdict = { label, tone: (TONES as readonly string[]).includes(tone) ? (tone as RepereTone) : "point" };
    } else if (head === "MARK" && marks.length < maxMarks) {
      const m = markOf(f, known);
      if (m) marks.push(m);
    } else if (head === "FACT" && marks.length) {
      const last = marks[marks.length - 1], value = clip(f[1], 10), label = clip(f[2], 14);
      if (last && value && (last.facts?.length ?? 0) < 3) marks[marks.length - 1] = { ...last, facts: [...(last.facts ?? []), [value, label] as const] };
    }
  }
  if (final && !marks.length && !verdict) {
    // The model answered in prose: it becomes one answer card about the whole window.
    const prose = proseOf(body).split("\n").filter((l) => !/^\s*(VERDICT|MARK|FACT)\|/i.test(l)).join(" ");
    const s = prose.replace(/\s+/g, " ").trim();
    if (s) {
      const dot = s.search(/[.!?](\s|$)/);
      const title = dot > 0 && dot < 70 ? s.slice(0, dot + 1) : clip(s, 60);
      marks.push({ anchor: "win", form: "reponse", tone: "info", title: clip(title, 60), body: clip(s.slice(title.length), 140) });
    }
  }
  return { verdict, marks };
}

/** The reply as it goes back into the conversation history: compact, protocol only. */
export function replyForHistory(reply: ReperesReply): string {
  const v = reply.verdict ? [`VERDICT|${reply.verdict.tone}|${reply.verdict.label}`] : [];
  return [...v, ...reply.marks.map((m) => {
    if (!m.action) return `MARK|${m.anchor}|${m.form}|${m.tone}|${m.title}|${m.body}|${m.big ?? ""}||`;
    const kind = m.action.kind === "fix" ? `fix:${m.action.path}` : m.action.kind === "draw" ? `draw:${m.action.brief}` : m.action.kind;
    return `MARK|${m.anchor}|${m.form}|${m.tone}|${m.title}|${m.body}|${m.big ?? ""}|${m.action.label}|${kind}`;
  })].join("\n");
}
