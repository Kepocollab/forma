/**
 * Snapshot capture, AX role annotation/propagation, multi-patch binding, and streaming
 * helpers for linked-window repères. Extracted from `useReperes.ts` for cohesion & <=270L cap.
 */
import { sanitizeUntrustedData } from "@/engine/openuiSanitize";
import { checkPatch, parsePatches, type DiffLine, type PatchProposal } from "./aiPatch";
import type { WinBox } from "./linkTypes";
import { providerOf, type LinkFiles, type LinkProvider } from "./linkProviders";
import type { Repere, ReperesReply, Verdict } from "./repereProtocol";
import { anchorRatioOf, anchorRatioXOf } from "./reperesScroll";
import { readRealWindow } from "../native/realWindows";
import { collectBlocks } from "./windowBlocks";
import { isPrivateLinkPath, neutralizeInlineDelimiters, normalizePlace, redactSecretsCount } from "./windowPrivacy";
import { linkWindowById, type LinkWindow } from "./windowTargets";

export type MarkStatus = "open" | "done";
export interface LiveMark extends Repere {
  readonly el: Element | null;
  readonly status: MarkStatus;
  readonly uid?: string;
  readonly role?: string;
  readonly anchorText?: string;
  readonly anchorRatioX?: number;
  readonly anchorRatioY?: number;
  /** Real OS window block box, relative to the window's clipped top-left. */
  readonly relBox?: WinBox;
  readonly patch?: {
    readonly proposal: PatchProposal;
    readonly diff: readonly DiffLine[];
    readonly before?: string;
    readonly baseHash?: string;
    readonly afterHash?: string;
  };
  readonly stale?: boolean;
  readonly note?: { readonly tone: "ok" | "warn"; readonly text: string };
}

export interface SnapBlock {
  readonly id: string;
  readonly text: string;
  readonly el?: Element;
  readonly rel?: WinBox;
  readonly role?: string;
}

export interface Snapshot {
  readonly win: LinkWindow;
  readonly blocks: readonly SnapBlock[];
  readonly byId: ReadonlyMap<string, Element>;
  readonly known: (id: string) => boolean;
  readonly provider: LinkProvider | undefined;
  readonly extra: string | undefined;
  readonly files: LinkFiles | undefined;
  readonly hash: string;
  readonly untrusted?: boolean;
  readonly readReason: string;
}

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
  AXImage: ["Image", "Image"],
};

/** Formats captured blocks for `/api/live`, annotating interactive AX roles for accurate pinning. */
export function formatBlocksForPrompt(blocks: readonly SnapBlock[], lang: "fr" | "en"): string {
  const idx = lang === "fr" ? 0 : 1;
  return blocks.map((b) => {
    const tag = b.role ? AX_LABELS[b.role]?.[idx] : undefined;
    return tag ? `[${b.id}] [${tag}] ${b.text}` : `[${b.id}] ${b.text}`;
  }).join("\n");
}

/** Builds a compact, redacted context payload for a `MarkCard` `draw` dispatch. */
export function drawContext(windowId: string, title: string, mark: LiveMark): string {
  const provider = providerOf(windowId), win = linkWindowById(windowId);
  const safeTitle = normalizePlace(title) || "Fenêtre";
  const parts: string[] = [safeTitle];
  const place = normalizePlace(provider?.place ?? win?.app);
  if (place && place.toLowerCase() !== safeTitle.toLowerCase()) parts.push(place);
  if (mark.anchorText) {
    parts.push(neutralizeInlineDelimiters(redactSecretsCount(mark.anchorText).text));
  } else if (win?.el) {
    const blocks = collectBlocks(win.el).blocks;
    const hit = blocks.find((b) => b.id === mark.anchor);
    if (hit) parts.push(hit.text);
    else if (blocks.length) parts.push(blocks.slice(0, 4).map((b) => b.text).join(" "));
  }
  const head = [mark.big, mark.title, mark.body].filter(Boolean).join(" — ");
  if (head) parts.push(head);
  if (mark.facts?.length) parts.push(mark.facts.map(([v, l]) => `${v} ${l}`.trim()).join(" · "));
  return sanitizeUntrustedData(parts.join("\n"), safeTitle, 1200).text;
}

export const READ_REAL_WINDOW_TIMEOUT_MS = 5000;

async function readRealWindowWithTimeout(pid: number, windowId: number) {
  let timer = 0;
  try {
    return await Promise.race([
      readRealWindow(pid, windowId),
      new Promise<{ trusted: boolean; reason: string; blocks: [] }>((resolve) => {
        timer = window.setTimeout(() => resolve({ trusted: true, reason: "read_timeout", blocks: [] }), READ_REAL_WINDOW_TIMEOUT_MS);
      }),
    ]);
  } finally {
    window.clearTimeout(timer);
  }
}

/** Captures either a real macOS AX window snapshot or a simulated DOM window snapshot. */
export async function captureWindowSnapshot(windowId: string, title: string, lang: "fr" | "en"): Promise<Snapshot | null> {
  const win = linkWindowById(windowId);
  if (!win) return null;
  const provider = providerOf(windowId);
  if (win.kind === "real" || !win.el) {
    if (win.kind !== "real" || !win.pid || !win.windowId) return null;
    const res = await readRealWindowWithTimeout(win.pid, win.windowId);
    if (!linkWindowById(windowId)) return null;
    let masked = 0, total = 0;
    const blocks: SnapBlock[] = [];
    for (const b of res.blocks.slice(0, 60)) {
      const raw = b.text.replace(/\s+/g, " ").trim();
      if (!raw) continue;
      const red = redactSecretsCount(raw);
      masked += red.count;
      let text = neutralizeInlineDelimiters(red.text).trim();
      if (text.length > 200) text = `${text.slice(0, 199)}…`;
      if (!text || total + text.length > 7000) continue;
      total += text.length;
      const role = b.role?.trim() || undefined;
      blocks.push({
        id: `b${blocks.length + 1}`,
        text,
        rel: { x: b.x, y: b.y, w: Math.max(8, b.w), h: Math.max(12, b.h) },
        ...(role ? { role } : {}),
      });
    }
    const safeApp = normalizePlace(win.app) || (lang === "fr" ? "application" : "app");
    const safeTitle = normalizePlace(win.title || title);
    const fr = lang === "fr";
    const meta = [fr ? `Fenêtre réelle : ${safeApp} — ${safeTitle}` : `Real window: ${safeApp} — ${safeTitle}`];
    if (!res.trusted && res.reason === "accessibility_not_trusted") {
      meta.push(fr ? "Contenu non lisible : autorisation Accessibilité non accordée à Forma." : "Content unreadable: Accessibility permission not granted to Forma.");
    } else if (res.reason === "window_offscreen") {
      meta.push(fr ? "Fenêtre masquée ou hors de l'écran." : "Window is hidden or off-screen.");
    } else if (res.reason === "ax_window_mismatch") {
      meta.push(fr ? "Fenêtre inaccessible ou masquée derrière un autre bureau." : "Window inaccessible or hidden on another space.");
    } else if (!blocks.length) {
      meta.push(fr ? "Aucun texte accessible dans cette fenêtre." : "No accessible text in this window.");
    }
    meta.push(fr
      ? "Réponds uniquement à partir des blocs fournis ; s'ils sont absents, dis que le contenu n'est pas lisible."
      : "Answer only from the provided blocks; if absent, say the content is not readable.");
    const extra = meta.join("\n");
    const readText = blocks.map((b) => `[${b.id}] ${b.text}`).join("\n");
    const hash = hashSnapshot(JSON.stringify([windowId, lang, safeTitle, readText, extra]));
    const sample = blocks.slice(0, 4).map((b) => b.text.slice(0, 80));
    window.dispatchEvent(new CustomEvent("forma:link-read", {
      detail: { windowId, kind: "real", blocks: blocks.length, trusted: res.trusted, masked, reason: res.reason, app: safeApp, sample },
    }));
    const readReason = res.reason || (res.trusted ? "ok" : "read_failed");
    return {
      win, blocks, byId: new Map(), known: (id) => blocks.some((b) => b.id === id),
      provider: provider ?? { place: safeApp }, extra, files: undefined, hash,
      untrusted: !res.trusted && res.reason === "accessibility_not_trusted",
      readReason,
    };
  }
  const read = collectBlocks(win.el), byId = new Map(read.blocks.map((b) => [b.id, b.el]));
  const blocks: SnapBlock[] = read.blocks.map((b) => ({ id: b.id, text: b.text, el: b.el }));
  const extra = provider?.read?.() || undefined;
  const hash = hashSnapshot(JSON.stringify([windowId, lang, title, provider?.place ?? "", read.text, extra ?? ""]));
  window.dispatchEvent(new CustomEvent("forma:link-read", {
    detail: { windowId, kind: "dom", blocks: blocks.length, trusted: true, masked: read.masked, reason: "dom" },
  }));
  return { win, blocks, byId, known: (id) => byId.has(id), provider, extra, files: provider?.files, hash, readReason: "dom" };
}

/** Projects parsed protocol marks onto snapshot blocks; keeps `win` and hides `fix` while streaming. */
export function liveMarksOf(snap: Snapshot, r: ReperesReply, seq: number, final = true): LiveMark[] {
  const hasBlock = r.marks.some((m) => m.anchor !== "win" && snap.known(m.anchor));
  const picked = final && hasBlock ? r.marks.filter((m) => m.anchor !== "win" && snap.known(m.anchor)) : r.marks;
  return picked.map((m, i) => {
    const block = m.anchor === "win" ? undefined : snap.blocks.find((b) => b.id === m.anchor);
    const el = m.anchor === "win" ? snap.win.el : snap.byId.get(m.anchor) ?? snap.win.el;
    const domWin = snap.win.el, domBlock = block?.el;
    const ratioX = domBlock && domWin ? anchorRatioXOf(domBlock, domWin) : undefined;
    const ratio = domBlock && domWin ? anchorRatioOf(domBlock, domWin) : undefined;
    let safeMark: Repere = m;
    if (!final && m.action?.kind === "fix") {
      const { action: _dropped, ...rest } = m;
      void _dropped;
      safeMark = rest;
    }
    return {
      ...safeMark,
      el,
      status: "open",
      uid: `${seq}-${i}`,
      ...(block?.role ? { role: block.role } : {}),
      ...(block ? { anchorText: block.text } : {}),
      ...(block?.rel ? { relBox: block.rel } : {}),
      ...(ratioX !== undefined ? { anchorRatioX: ratioX } : {}),
      ...(ratio !== undefined ? { anchorRatioY: ratio } : {}),
    };
  });
}

const samePath = (a: string, b: string) => a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`);

/** Binds each `fix:` mark to a distinct valid proposal with a `baseHash` for safe apply/undo. */
export function patchMarks(snap: Snapshot, r: ReperesReply, full: string, seq: number): LiveMark[] {
  const proposals = snap.files ? parsePatches(full) : [];
  const used = new Set<number>();
  return liveMarksOf(snap, r, seq, true).map((m) => {
    if (m.action?.kind !== "fix") return m;
    const files = snap.files;
    if (files) {
      for (let i = 0; i < proposals.length; i++) {
        if (used.has(i)) continue;
        const proposal = proposals[i]!;
        if (!samePath(proposal.path, m.action.path) || isPrivateLinkPath(proposal.path, files.privatePaths)) continue;
        const content = files.read(proposal.path);
        const check = checkPatch(proposal, content, files.privatePaths);
        if (check.ok && content !== null) {
          used.add(i);
          const changed = check.diff.filter((d) => d.kind !== "ctx");
          const diff = (changed.length <= 2 ? check.diff : changed).slice(0, 4);
          return {
            ...m,
            patch: {
              proposal,
              diff,
              baseHash: hashSnapshot(content),
            },
          };
        }
      }
    }
    const { action: _dropped, ...rest } = m;
    void _dropped;
    return rest;
  });
}

export function verdictFallbackMark(verdict: Verdict, el: Element | null, seq: number): LiveMark {
  return { anchor: "win", form: "reponse", tone: verdict.tone, title: verdict.label, body: "", el, status: "open", uid: `${seq}-0` };
}

export function markSignature(r: ReperesReply): string {
  const v = r.verdict ? `${r.verdict.tone}:${r.verdict.label}` : "";
  const ms = r.marks.map((m) => `${m.anchor}|${m.form}|${m.tone}|${m.title}|${m.body}|${m.big ?? ""}|${m.action?.kind ?? ""}:${m.action?.label ?? ""}|${(m.facts ?? []).map(([a, b]) => `${a}=${b}`).join(",")}`).join(";");
  return `${v}#${ms}`;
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
