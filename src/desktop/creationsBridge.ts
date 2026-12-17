/* Desktop bridge: tool program merging, chunk preloading, save/reopen wiring and toast listeners. */
import { useEffect, useRef } from "react";
import type { FormaToastData } from "@/components/studio/FormaToast";
import { applyStateOverridesToCode } from "@/hooks/sessionHelpers";
import { ALL_OUTIL_IDS, OUTIL_META, type OutilId } from "@/engine/outilsIntent";
import { GIT_OUTIL_META, openGitToolsInCode, type GitOutilId } from "@/engine/gitOutilsIntent";
import { WORKSPACE_META, openWorkspaceToolsInCode, type WorkspaceToolId } from "@/engine/workspaceIntent";
import { MONID_META, openMonidToolsInCode, type MonidToolId } from "@/engine/monidIntent";
import { preloadGitOutilChunks } from "@/openui/lazyGitOutils";
import { preloadWorkspaceChunks } from "@/openui/lazyWorkspaceOutils";
import { preloadMonidChunks } from "@/openui/lazyMonidOutils";
import { loadLastToolState } from "@/openui/components/outils/cadre/outilBudgetStore";
import { animateFlyToCreationsFolder } from "@/openui/components/notebook/notebookSave";
import { buildCreationPreview, extractSingleToolProgram, inferCreationKind } from "@/storage/creationPreview";
import {
  CREATION_SAVED_EVENT, OPEN_CREATION_EVENT, saveCreation, type SavedCreation,
} from "@/storage/savedCreations";

export const openToolsInCode = (code: string): OutilId[] =>
  ALL_OUTIL_IDS.filter((id) => code.includes(`${OUTIL_META[id].component}(`));

export const hasAnyOutil = (code: string): boolean =>
  openToolsInCode(code).length > 0 || openGitToolsInCode(code).length > 0 || openWorkspaceToolsInCode(code).length > 0 || openMonidToolsInCode(code).length > 0;

export const isDeskWidgetProgram = (code: string): boolean =>
  hasAnyOutil(code) || /\bNotebookBoard\s*\(/.test(code);

let notebookSeq = 1;

/** Gives a freshly generated NotebookBoard program unique ref & stateVar names so re-asking always draws fresh. */
export function assignFreshNotebookIds(code: string): string {
  if (!/\bNotebookBoard\s*\(/.test(code)) return code;
  const nbLine = code.split("\n").find((l) => /\bNotebookBoard\s*\(/.test(l));
  const refMatch = nbLine ? /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*NotebookBoard\s*\(/.exec(nbLine) : null;
  if (!refMatch?.[1]) return code;
  const tag = ++notebookSeq;
  const oldRef = refMatch[1];
  const newRef = `nb${tag}`;
  let out = code
    .replace(new RegExp(`(^\\s*)${oldRef}(\\s*=\\s*NotebookBoard\\s*\\()`, "m"), `$1${newRef}$2`)
    .replace(/(root\s*=\s*Surface\s*\(\s*\[[^\]]*)\b([A-Za-z_][A-Za-z0-9_]*)\b([^\]\n]*\]\s*\))/g, (full) =>
      full.replace(new RegExp(`\\b${oldRef}\\b`, "g"), newRef),
    );
  const oldSv = /\$([A-Za-z_][A-Za-z0-9_]*)/.exec(nbLine ?? "")?.[1];
  if (oldSv) out = out.replace(new RegExp(`\\$${oldSv}\\b`, "g"), () => `$notebook${tag}`);
  return out;
}

const stmtComponent = (line: string): string => /^[^=]+=\s*([A-Z][A-Za-z0-9_]*)\s*\(/.exec(line)?.[1] ?? "";
const parseDefs = (src: string): Map<string, string> => {
  const map = new Map<string, string>();
  for (const rawLine of src.split("\n")) { const line = rawLine.trim(); const m = /^(\$?[A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line); if (line && !/^root\s*=/.test(line) && m) map.set(m[1]!, line); }
  return map;
};

/** Appends newly spawned Outils/Notebooks onto the existing desktop Surface without wiping already-open widgets. */
export function mergeDesktopOutilPrograms(existingCode: string, incomingCode: string): string {
  if (!existingCode.trim() || !isDeskWidgetProgram(existingCode)) return incomingCode;
  const parseRoot = (src: string) => /root\s*=\s*Surface\(\[([^\]]*)\]\)/.exec(src)?.[1]?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
  const existingRefs = parseRoot(existingCode), incomingRefs = parseRoot(incomingCode);
  if (existingRefs.length === 0 || incomingRefs.length === 0) return incomingCode;
  const existingDefs = parseDefs(existingCode), incomingDefs = parseDefs(incomingCode), defs = new Map(existingDefs);
  const mergedRefs = [...existingRefs];
  const used = new Set<string>([...existingRefs, ...existingDefs.keys(), ...incomingDefs.keys()]);
  for (const originalRef of incomingRefs) {
    let ref = originalRef;
    const prevLine = existingDefs.get(ref), nextLine = incomingDefs.get(ref);
    if (prevLine && nextLine && stmtComponent(prevLine) !== stmtComponent(nextLine)) {
      let n = 2; while (used.has(`${originalRef}${n}`)) n += 1;
      ref = `${originalRef}${n}`; used.add(ref);
    }
    if (nextLine) defs.set(ref, ref === originalRef ? nextLine : nextLine.replace(/^[A-Za-z_][A-Za-z0-9_]*/, ref));
    if (!mergedRefs.includes(ref)) mergedRefs.push(ref);
  }
  for (const [key, line] of incomingDefs) { if (!incomingRefs.includes(key) && (!defs.has(key) || key.startsWith("$"))) defs.set(key, line); }
  const stateLines = Array.from(defs.entries()).filter(([k]) => k.startsWith("$")).map(([, v]) => v);
  const compLines = Array.from(defs.entries()).filter(([k]) => !k.startsWith("$")).map(([, v]) => v);
  return [`root = Surface([${mergedRefs.join(", ")}])`, ...stateLines, ...compLines].join("\n");
}

export function componentNameForToolId(id: string | undefined): string | undefined {
  if (!id) return undefined;
  if (id === "notebook") return "NotebookBoard";
  return OUTIL_META[id as OutilId]?.component
    ?? GIT_OUTIL_META[id as GitOutilId]?.component
    ?? WORKSPACE_META[id as WorkspaceToolId]?.component
    ?? MONID_META[id as MonidToolId]?.component;
}

const isStateRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
function unwrapStateVal(v: unknown): unknown { return isStateRecord(v) && "value" in v ? v.value : v; }
function snapshotToFieldJson(toolId: string, snapshot: unknown): string | null {
  if (snapshot === undefined || snapshot === null) return null;
  if (typeof snapshot === "string") return snapshot.trim().startsWith("{") ? snapshot : null;
  const meta = OUTIL_META[toolId as OutilId];
  const raw = (meta?.family === "argent" || meta?.family === "vivant") && isStateRecord(snapshot) && snapshot.data !== undefined ? snapshot.data : snapshot;
  try { return JSON.stringify(raw) ?? null; } catch { return null; }
}
function firstStateVar(code: string, toolId?: string): string | null {
  const m = /^\s*(\$[A-Za-z_][A-Za-z0-9_]*)\s*=/m.exec(code);
  if (m?.[1]) return m[1];
  return OUTIL_META[toolId as OutilId]?.stateVar ?? GIT_OUTIL_META[toolId as GitOutilId]?.stateVar ?? WORKSPACE_META[toolId as WorkspaceToolId]?.stateVar ?? MONID_META[toolId as MonidToolId]?.stateVar ?? null;
}

/** Warms lazy chunks for a reopened creation so its tools render on the first frame. */
export function preloadSavedCreationChunks(code: string): void {
  if (openGitToolsInCode(code).length > 0) preloadGitOutilChunks();
  if (openWorkspaceToolsInCode(code).length > 0) preloadWorkspaceChunks();
  if (openMonidToolsInCode(code).length > 0) preloadMonidChunks();
  const families = new Set(openToolsInCode(code).map((id) => OUTIL_META[id].family));
  if (families.has("temps")) void import("@/openui/components/outils/temps").catch(() => undefined);
  if (families.has("argent")) void import("@/openui/components/outils/argent").catch(() => undefined);
  if (families.has("maison")) void import("@/openui/components/outils/maison").catch(() => undefined);
  if (families.has("vivant")) void import("@/openui/components/outils/vivant").catch(() => undefined);
}

export type CreationInk = "amber" | "prussian" | "terra" | "forest" | "verm";

export interface SaveOverlayToolOptions {
  readonly toolId: string;
  readonly title: string;
  readonly ink: CreationInk;
  readonly el: HTMLElement | null;
  readonly code: string;
  readonly state: Readonly<Record<string, unknown>>;
  readonly savedIds: Map<string, string>;
}

export interface SaveOverlayRichOptions {
  readonly title: string;
  readonly el: HTMLElement | null;
  readonly code: string;
  readonly state: Readonly<Record<string, unknown>>;
  readonly savedIds: Map<string, string>;
}

let toastSeq = 0;
const nextToastId = (): number => Date.now() * 100 + (++toastSeq % 100);

function announceSaved(res: { readonly item: SavedCreation; readonly updated: boolean }): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(CREATION_SAVED_EVENT, { detail: res }));
}

export function saveOverlayToolCreation(opts: SaveOverlayToolOptions): SavedCreation {
  const compName = componentNameForToolId(opts.toolId);
  const isolatedCode = compName ? extractSingleToolProgram(opts.code, compName) : opts.code;
  const toolStateSnapshot = loadLastToolState(opts.toolId) ?? undefined;
  const scopedState: Record<string, unknown> = {};
  const seen = new Set<string>();
  const re = /\$([A-Za-z_][A-Za-z0-9_]*)/g;
  let match: RegExpExecArray | null = re.exec(isolatedCode);
  while (match) {
    const name = match[1]!;
    if (!seen.has(name)) {
      seen.add(name);
      const bare = unwrapStateVal(opts.state[name]), dollar = unwrapStateVal(opts.state[`$${name}`]);
      if (bare !== undefined) scopedState[`$${name}`] = bare;
      if (dollar !== undefined) scopedState[`$${name}`] = dollar;
    }
    match = re.exec(isolatedCode);
  }
  const sv = firstStateVar(isolatedCode, opts.toolId);
  if (sv && (!scopedState[sv] || scopedState[sv] === "") && toolStateSnapshot !== undefined) {
    const json = snapshotToFieldJson(opts.toolId, toolStateSnapshot);
    if (json) scopedState[sv] = json;
  }
  const kind = inferCreationKind(opts.toolId, isolatedCode);
  const preview = buildCreationPreview({
    kind, toolId: opts.toolId, title: opts.title, code: isolatedCode, state: scopedState, toolStateSnapshot, domEl: opts.el,
  });
  const key = `tool:${opts.toolId}`;
  const res = saveCreation({
    id: opts.savedIds.get(key), kind, toolId: opts.toolId, title: opts.title, ink: opts.ink,
    code: isolatedCode, state: scopedState, toolStateSnapshot, preview,
  });
  opts.savedIds.set(key, res.item.id);
  animateFlyToCreationsFolder(opts.el, { title: opts.title, ink: opts.ink });
  announceSaved(res);
  return res.item;
}

export function saveOverlayRichCreation(opts: SaveOverlayRichOptions): SavedCreation {
  const kind = inferCreationKind(undefined, opts.code);
  const nextState: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(opts.state)) nextState[key] = unwrapStateVal(raw);
  const preview = buildCreationPreview({ kind, title: opts.title, code: opts.code, state: nextState, domEl: opts.el });
  const key = `rich:${opts.title.slice(0, 32)}`;
  const res = saveCreation({
    id: opts.savedIds.get(key), kind, title: opts.title, ink: "prussian",
    code: opts.code, state: nextState, preview,
  });
  opts.savedIds.set(key, res.item.id);
  animateFlyToCreationsFolder(opts.el, { title: opts.title, ink: "prussian" });
  announceSaved(res);
  return res.item;
}

export function prepareRestoredCreation(creation: SavedCreation): { readonly code: string; readonly state: Record<string, unknown> } {
  const nextState: Record<string, unknown> = {};
  const declared = new Set<string>();
  const re = /^\s*(\$[A-Za-z_][A-Za-z0-9_]*)\s*=/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(creation.code)) !== null) declared.add(m[1]!);
  for (const [key, raw] of Object.entries(creation.state)) {
    const value = unwrapStateVal(raw);
    if (key.startsWith("$")) nextState[key] = value;
    else nextState[declared.has(`$${key}`) ? `$${key}` : key] = value;
  }
  if (creation.toolId && creation.toolStateSnapshot !== undefined) {
    const sv = firstStateVar(creation.code, creation.toolId);
    if (sv && (!nextState[sv] || nextState[sv] === "")) {
      const json = snapshotToFieldJson(creation.toolId, creation.toolStateSnapshot);
      if (json) nextState[sv] = json;
    }
  }
  return { code: applyStateOverridesToCode(creation.code, nextState), state: nextState };
}

export interface DesktopCreationsListenerOptions {
  readonly fr: boolean;
  readonly onOpenCreation: (creation: SavedCreation) => void;
  readonly onToast: (toast: FormaToastData | null) => void;
}

interface NotifyDetail {
  message?: string;
  undoable?: boolean;
  durationMs?: number;
  onUndo?: () => void;
  modelId?: string;
}

export function useDesktopCreationsListeners(opts: DesktopCreationsListenerOptions): void {
  const cbRef = useRef(opts);
  cbRef.current = opts;

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onOpen = (e: Event) => {
      const creation = (e as CustomEvent<{ creation?: SavedCreation }>).detail?.creation;
      if (!creation) return;
      e.preventDefault();
      cbRef.current.onOpenCreation(creation);
    };
    const onSaved = (e: Event) => {
      const detail = (e as CustomEvent<{ item?: SavedCreation; updated?: boolean }>).detail;
      if (!detail?.item) return;
      const fr = cbRef.current.fr;
      const updated = Boolean(detail.updated);
      cbRef.current.onToast({
        id: nextToastId(),
        message: fr ? (updated ? "Création mise à jour" : "Enregistré dans Créations") : (updated ? "Creation updated" : "Saved to creations"),
        durationMs: 3600,
      });
    };
    const onNotify = (e: Event) => {
      const detail = (e as CustomEvent<NotifyDetail>).detail;
      if (!detail?.message) return;
      const toast: FormaToastData = { id: nextToastId(), message: detail.message };
      if (detail.undoable !== undefined) toast.undoable = detail.undoable;
      if (detail.durationMs !== undefined) toast.durationMs = detail.durationMs;
      if (detail.onUndo) {
        const undo = detail.onUndo;
        toast.onUndo = () => { cbRef.current.onToast(null); undo(); };
      }
      if (detail.modelId) toast.modelId = detail.modelId;
      cbRef.current.onToast(toast);
    };
    window.addEventListener(OPEN_CREATION_EVENT, onOpen);
    window.addEventListener(CREATION_SAVED_EVENT, onSaved);
    window.addEventListener("forma:notify", onNotify);
    return () => {
      window.removeEventListener(OPEN_CREATION_EVENT, onOpen);
      window.removeEventListener(CREATION_SAVED_EVENT, onSaved);
      window.removeEventListener("forma:notify", onNotify);
    };
  }, []);
}
