/**
 * Pure snapshot hashing, AX role formatting (`[Visuel]` unified), redacted provider/real-window
 * excerpt helpers for `MarkCard` `draw:` context, and streaming mark merge utilities.
 */
import type { LinkProvider } from "./linkProviders";
import type { ReperesReply, Verdict } from "./repereProtocol";
import type { LiveMark, SnapBlock } from "./reperesCapture";
import { neutralizeInlineDelimiters, normalizePlace, redactSecretsCount } from "./windowPrivacy";

const MAX_EXCERPT_CHARS = 1800;
const MAX_EXCERPT_LINES = 24;
const MAX_REAL_CACHE = 8;
const REAL_BOILERPLATE_RE =
  /^(?:fen[êe]tre r[ée]elle\s*:|real window\s*:|contenu non lisible|content unreadable|aucun texte accessible|no accessible text|r[ée]ponds uniquement|answer only from)/i;

interface RealExcerptEntry { readonly title: string; readonly text: string }
const realExcerpts = new Map<string, RealExcerptEntry>();

/** Fast deterministic 32-bit FNV-1a hash of a window snapshot or file buffer. */
export function hashSnapshot(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, "0");
}

const AX_LABELS: Record<string, readonly [string, string]> = {
  AXHeading: ["Titre", "Heading"],
  AXButton: ["Bouton", "Button"],
  AXLink: ["Lien", "Link"],
  AXTextField: ["Champ", "Field"],
  AXComboBox: ["Champ", "Field"],
  AXSearchField: ["Recherche", "Search"],
  AXCheckBox: ["Case", "Checkbox"],
  AXRadioButton: ["Choix", "Radio"],
  AXPopUpButton: ["Menu", "Menu"],
  AXMenuButton: ["Menu", "Menu"],
  AXImage: ["Visuel", "Visuel"],
};

/** Formats captured blocks for `/api/live`, annotating interactive AX roles for accurate pinning. */
export function formatBlocksForPrompt(blocks: readonly SnapBlock[], lang: "fr" | "en"): string {
  const idx = lang === "fr" ? 0 : 1;
  return blocks.map((b) => {
    const tag = b.role ? AX_LABELS[b.role]?.[idx] : undefined;
    if (!tag) return `[${b.id}] ${b.text}`;
    if (tag === "Visuel" && b.text.startsWith("[Visuel]")) return `[${b.id}] ${b.text}`;
    return `[${b.id}] [${tag}] ${b.text}`;
  }).join("\n");
}

/** Redacts, strips boilerplate, and bounds an app/real-window text excerpt for `drawContext`. */
export function boundDrawExcerpt(raw: string): string {
  const lines: string[] = [];
  const seen = new Set<string>();
  let chars = 0;
  for (const part of raw.split(/\r?\n/)) {
    const clean = neutralizeInlineDelimiters(redactSecretsCount(part).text).replace(/\s+/g, " ").trim();
    if (!clean || clean.length < 2 || REAL_BOILERPLATE_RE.test(clean)) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    const add = chars === 0 && clean.length > MAX_EXCERPT_CHARS ? clean.slice(0, MAX_EXCERPT_CHARS) : clean;
    if (chars > 0 && chars + add.length + 1 > MAX_EXCERPT_CHARS) break;
    seen.add(key);
    lines.push(add);
    chars += add.length + (lines.length > 1 ? 1 : 0);
    if (lines.length >= MAX_EXCERPT_LINES) break;
  }
  return lines.join("\n");
}

/** Safely calls `provider.read()` and returns a redacted, bounded excerpt for `MarkCard` `draw:`. */
export function readProviderDrawExcerpt(provider: LinkProvider | undefined): string {
  if (!provider?.read) return "";
  try {
    const raw = provider.read();
    return typeof raw === "string" && raw.trim() ? boundDrawExcerpt(raw) : "";
  } catch {
    return "";
  }
}

/** Records the latest captured real-OS window title and redacted blocks for `MarkCard` `draw:`. */
export function recordRealWindowExcerpt(windowId: string, title: string, blocks: readonly SnapBlock[]): void {
  const text = boundDrawExcerpt(blocks.map((b) => b.text).join("\n"));
  if (!text && !title) return;
  if (realExcerpts.has(windowId)) realExcerpts.delete(windowId);
  realExcerpts.set(windowId, { title: normalizePlace(title), text });
  if (realExcerpts.size > MAX_REAL_CACHE) {
    const oldest = realExcerpts.keys().next().value;
    if (oldest !== undefined) realExcerpts.delete(oldest);
  }
}

export function realWindowExcerptOf(windowId: string): RealExcerptEntry | undefined {
  return realExcerpts.get(windowId);
}

export function verdictFallbackMark(verdict: Verdict, el: Element | null, seq: number): LiveMark {
  return { anchor: "win", form: "reponse", tone: verdict.tone, title: verdict.label, body: "", el, status: "open", uid: `${seq}-0` };
}

export function canvasHostMark(title: string, el: Element | null, seq: number): LiveMark {
  return { anchor: "win", form: "reponse", tone: "info", title, body: "", el, status: "open", uid: `${seq}-0` };
}

export function markSignature(r: ReperesReply): string {
  const v = r.verdict ? `${r.verdict.tone}:${r.verdict.label}` : "";
  const ms = r.marks.map((m) => `${m.anchor}|${m.form}|${m.tone}|${m.title}|${m.body}|${m.big ?? ""}|${m.action?.kind ?? ""}:${m.action?.label ?? ""}|${(m.facts ?? []).map(([a, b]) => `${a}=${b}`).join(",")}`).join(";");
  return `${v}#${ms}#${r.canvasCode ?? ""}`;
}

export function mergeStreamingMarks(prev: readonly LiveMark[], next: LiveMark[]): LiveMark[] {
  const done = new Map<string, LiveMark>();
  for (const m of prev) if (!m.stale && m.status === "done") done.set(`${m.anchor}::${m.form}::${m.title}`, m);
  if (!done.size) return next;
  return next.map((m) => {
    const old = done.get(`${m.anchor}::${m.form}::${m.title}`);
    return old ? { ...m, status: "done", ...(old.note ? { note: old.note } : {}) } : m;
  });
}
