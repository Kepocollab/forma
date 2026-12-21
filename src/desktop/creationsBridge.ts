/* Desktop bridge: tool program merging, chunk preloading, and save/reopen wiring. */
import { applyStateOverridesToCode } from "@/hooks/sessionHelpers";
import { ALL_OUTIL_IDS, OUTIL_META, type OutilId } from "@/engine/outilsIntent";
import { GIT_OUTIL_META, openGitToolsInCode, type GitOutilId } from "@/engine/gitOutilsIntent";
import { WORKSPACE_META, openWorkspaceToolsInCode, type WorkspaceToolId } from "@/engine/workspaceIntent";
import { MONID_META, openMonidToolsInCode, type MonidToolId } from "@/engine/monidIntent";
import { SYSTEM_META, openSystemToolsInCode, type SystemToolId } from "@/engine/systemOutilsIntent";
import { preloadGitOutilChunks } from "@/openui/lazyGitOutils";
import { preloadWorkspaceChunks } from "@/openui/lazyWorkspaceOutils";
import { preloadMonidChunks } from "@/openui/lazyMonidOutils";
import { preloadSystemChunks } from "@/openui/lazySystemOutils";
import { loadLastToolState } from "@/openui/components/outils/cadre/outilBudgetStore";
import { animateFlyToCreationsFolder } from "@/openui/components/notebook/notebookSave";
import { buildCreationPreview, extractSingleToolProgram, inferCreationKind } from "@/storage/creationPreview";
import { CREATION_SAVED_EVENT, saveCreation, type SavedCreation } from "@/storage/savedCreations";
export { useDesktopCreationsListeners, type DesktopCreationsListenerOptions } from "./creationsListeners";

export const openToolsInCode = (code: string): OutilId[] =>
  ALL_OUTIL_IDS.filter((id) => code.includes(`${OUTIL_META[id].component}(`));

export const hasAnyOutil = (code: string): boolean =>
  openToolsInCode(code).length > 0 || openGitToolsInCode(code).length > 0 || openWorkspaceToolsInCode(code).length > 0 || openMonidToolsInCode(code).length > 0 || openSystemToolsInCode(code).length > 0;

export const isDeskWidgetProgram = (code: string): boolean =>
  hasAnyOutil(code) || /\bNotebookBoard\s*\(/.test(code);

let notebookSeq = 1;

/** Gives every newly generated NotebookBoard unique ref & $state names so re-asking or multi-notebooks never collide. */
export function assignFreshNotebookIds(code: string): string {
  if (!/\bNotebookBoard\s*\(/.test(code)) return code;
  const lines = code.split("\n");
  const used = new Set<string>();
  for (const raw of lines) { const m = /^(\$?[A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(raw.trim()); if (m?.[1]) used.add(m[1]); }
  const refMap = new Map<string, string>();
  const svDeclLines: string[] = [];
  const consumedSv = new Set<string>();
  const nextFree = (base: string): string => { let n = ++notebookSeq; while (used.has(`${base}${n}`)) n += 1; const id = `${base}${n}`; used.add(id); return id; };
  const declByVar = new Map<string, string>();
  for (const raw of lines) { const m = /^\s*(\$[A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/.exec(raw); if (m?.[1] && m[2]) declByVar.set(m[1], m[2]); }
  const out = lines.map((line) => {
    const m = /^(\s*)([A-Za-z_][A-Za-z0-9_]*)(\s*=\s*NotebookBoard\s*\(.*)$/.exec(line);
    if (!m?.[2] || !m[3]) return line;
    const oldRef = m[2], newRef = nextFree("nb");
    refMap.set(oldRef, newRef);
    let rhs = m[3];
    const svMatch = /\$([A-Za-z_][A-Za-z0-9_]*)/.exec(rhs);
    if (svMatch?.[1]) {
      const oldSv = `$${svMatch[1]}`, newSv = `$${nextFree("notebook")}`;
      rhs = rhs.replace(new RegExp(`\\$${svMatch[1]}\\b`, "g"), () => newSv);
      if (!consumedSv.has(oldSv)) { consumedSv.add(oldSv); }
      svDeclLines.push(`${newSv} = ${declByVar.get(oldSv) ?? '""'}`);
    }
    return `${m[1] ?? ""}${newRef}${rhs}`;
  });
  if (refMap.size === 0) return code;
  const filtered = out.filter((line) => {
    const m = /^\s*(\$[A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    return !(m?.[1] && consumedSv.has(m[1]));
  }).map((line) => {
    if (!/^\s*root\s*=\s*Surface\s*\(/.test(line)) return line;
    return line.replace(/(root\s*=\s*Surface\s*\(\s*\[[^\]]*\]\s*\))/, (full) => {
      let updated = full;
      for (const [oldRef, newRef] of refMap) updated = updated.replace(new RegExp(`\\b${oldRef}\\b`, "g"), newRef);
      return updated;
    });
  });
  const rootIdx = filtered.findIndex((l) => /^\s*root\s*=/.test(l));
  if (rootIdx >= 0) {
    const rootLine = filtered.splice(rootIdx, 1)[0];
    if (rootLine !== undefined) filtered.unshift(rootLine, ...svDeclLines);
  } else {
    filtered.unshift(...svDeclLines);
  }
  return filtered.join("\n");
}

const parseDefs = (src: string): Map<string, string> => {
  const map = new Map<string, string>();
  for (const rawLine of src.split("\n")) { const line = rawLine.trim(); const m = /^(\$?[A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line); if (line && !/^root\s*=/.test(line) && m) map.set(m[1]!, line); }
  return map;
};
const nextUnusedId = (base: string, used: Set<string>): string => {
  let n = 2;
  while (used.has(`${base}${n}`)) n += 1;
  const next = `${base}${n}`;
  used.add(next);
  return next;
};
const replaceStateVars = (line: string, map: ReadonlyMap<string, string>): string => {
  let out = line;
  for (const [oldVar, newVar] of map) out = out.replace(new RegExp(`\\${oldVar}(?![\\w])`, "g"), () => newVar);
  return out;
};

/** Appends newly spawned Outils/Notebooks onto the existing desktop Surface without clobbering open widgets or $state. */
export function mergeDesktopOutilPrograms(existingCode: string, incomingCode: string): string {
  if (!existingCode.trim() || !isDeskWidgetProgram(existingCode)) return incomingCode;
  const parseRoot = (src: string) => /root\s*=\s*Surface\(\[([^\]]*)\]\)/.exec(src)?.[1]?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
  const existingRefs = parseRoot(existingCode), incomingRefs = parseRoot(incomingCode);
  if (existingRefs.length === 0 || incomingRefs.length === 0) return incomingCode;
  const existingDefs = parseDefs(existingCode), incomingDefs = parseDefs(incomingCode), defs = new Map(existingDefs);
  const mergedRefs = [...existingRefs];
  const used = new Set<string>([...existingRefs, ...existingDefs.keys(), ...incomingDefs.keys()]);
  const varRename = new Map<string, string>();
  for (const [key] of incomingDefs) {
    if (key.startsWith("$") && defs.has(key)) varRename.set(key, nextUnusedId(key, used));
  }
  const existingNorm = new Set<string>(Array.from(existingDefs.values()).map((l) => l.replace(/^[A-Za-z_][A-Za-z0-9_]*\s*=/, "").trim()));
  for (const originalRef of incomingRefs) {
    const rawNext = incomingDefs.get(originalRef);
    if (!rawNext) continue;
    const rewritten = replaceStateVars(rawNext, varRename);
    const rhsNorm = rewritten.replace(/^[A-Za-z_][A-Za-z0-9_]*\s*=/, "").trim();
    if (existingDefs.get(originalRef) === rewritten || existingNorm.has(rhsNorm)) continue;
    const ref = existingDefs.has(originalRef) ? nextUnusedId(originalRef, used) : originalRef;
    defs.set(ref, ref === originalRef ? rewritten : rewritten.replace(/^[A-Za-z_][A-Za-z0-9_]*/, () => ref));
    if (!mergedRefs.includes(ref)) mergedRefs.push(ref);
  }
  for (const [key, line] of incomingDefs) {
    if (incomingRefs.includes(key)) continue;
    if (key.startsWith("$")) {
      const targetKey = varRename.get(key) ?? key;
      if (!defs.has(targetKey)) defs.set(targetKey, targetKey === key ? line : line.replace(/^\$[A-Za-z_][A-Za-z0-9_]*/, () => targetKey));
    } else if (!defs.has(key)) {
      defs.set(key, replaceStateVars(line, varRename));
    }
  }
  const stateLines = Array.from(defs.entries()).filter(([k]) => k.startsWith("$")).map(([, v]) => v);
  const compLines = Array.from(defs.entries()).filter(([k]) => !k.startsWith("$")).map(([, v]) => v);
  return [`root = Surface([${mergedRefs.join(", ")}])`, ...stateLines, ...compLines].join("\n");
}

export function componentNameForToolId(id: string | undefined): string | undefined {
  if (!id) return undefined;
  if (id === "notebook") return "NotebookBoard";
  return OUTIL_META[id as OutilId]?.component ?? GIT_OUTIL_META[id as GitOutilId]?.component ?? WORKSPACE_META[id as WorkspaceToolId]?.component ?? MONID_META[id as MonidToolId]?.component ?? SYSTEM_META[id as SystemToolId]?.component;
}

const isStateRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
function unwrapStateVal(v: unknown): unknown { return isStateRecord(v) && "value" in v ? v.value : v; }
function hasNonEmptyState(val: unknown): boolean {
  if (val === undefined || val === null) return false;
  if (typeof val === "string") { const t = val.trim(); return t.length > 0 && t !== "{}"; }
  if (Array.isArray(val)) return val.length > 0;
  return isStateRecord(val) ? Object.keys(val).length > 0 : true;
}
function parseStateRecord(val: unknown): Record<string, unknown> | null {
  if (isStateRecord(val)) return val;
  if (typeof val !== "string" || !val.trim().startsWith("{")) return null;
  try { const parsed: unknown = JSON.parse(val); return isStateRecord(parsed) ? parsed : null; } catch { return null; }
}
function unwrapSnapshotRecord(toolId: string, snapshot: unknown): Record<string, unknown> | null {
  const rec = parseStateRecord(snapshot);
  if (!rec) return null;
  const meta = OUTIL_META[toolId as OutilId];
  return (meta?.family === "argent" || meta?.family === "vivant") && isStateRecord(rec.data) ? rec.data : rec;
}
function snapshotToFieldJson(toolId: string, snapshot: unknown): string | null {
  if (snapshot === undefined || snapshot === null) return null;
  if (typeof snapshot === "string") return snapshot.trim().startsWith("{") ? snapshot : null;
  const raw = unwrapSnapshotRecord(toolId, snapshot) ?? snapshot;
  try { return JSON.stringify(raw) ?? null; } catch { return null; }
}
function bakeWithSnapshotFields(toolId: string, current: unknown, snapshot: unknown): string | null {
  const curRec = parseStateRecord(current);
  const snapRec = unwrapSnapshotRecord(toolId, snapshot);
  if (!curRec) return hasNonEmptyState(current) ? null : snapshotToFieldJson(toolId, snapshot);
  if (!snapRec) return typeof current === "string" ? current : JSON.stringify(curRec);
  let next: Record<string, unknown> = curRec;
  for (const key of ["people", "place", "items"] as const) {
    if (next[key] === undefined && snapRec[key] !== undefined) next = { ...next, [key]: snapRec[key] };
  }
  return JSON.stringify(next);
}
function firstStateVar(code: string, toolId?: string): string | null {
  const m = /^\s*(\$[A-Za-z_][A-Za-z0-9_]*)\s*=/m.exec(code);
  if (m?.[1]) return m[1];
  return OUTIL_META[toolId as OutilId]?.stateVar ?? GIT_OUTIL_META[toolId as GitOutilId]?.stateVar ?? WORKSPACE_META[toolId as WorkspaceToolId]?.stateVar ?? MONID_META[toolId as MonidToolId]?.stateVar ?? SYSTEM_META[toolId as SystemToolId]?.stateVar ?? null;
}

/** Warms lazy chunks for a reopened creation so its tools render on the first frame. */
export function preloadSavedCreationChunks(code: string): void {
  if (openGitToolsInCode(code).length > 0) preloadGitOutilChunks();
  if (openWorkspaceToolsInCode(code).length > 0) preloadWorkspaceChunks();
  if (openMonidToolsInCode(code).length > 0) preloadMonidChunks();
  if (openSystemToolsInCode(code).length > 0) preloadSystemChunks();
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
  readonly onHandled?: (handled: boolean) => void;
}

function announceSaved(res: { readonly item: SavedCreation; readonly updated: boolean }): boolean {
  if (typeof window === "undefined") return false;
  const ev = new CustomEvent(CREATION_SAVED_EVENT, { detail: res, cancelable: true });
  return !window.dispatchEvent(ev);
}

export function saveOverlayToolCreation(opts: SaveOverlayToolOptions): SavedCreation | null {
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
      if (hasNonEmptyState(dollar)) scopedState[`$${name}`] = dollar;
      else if (hasNonEmptyState(bare)) scopedState[`$${name}`] = bare;
      else if (dollar !== undefined) scopedState[`$${name}`] = dollar;
      else if (bare !== undefined) scopedState[`$${name}`] = bare;
    }
    match = re.exec(isolatedCode);
  }
  const sv = firstStateVar(isolatedCode, opts.toolId);
  if (sv && !hasNonEmptyState(scopedState[sv]) && toolStateSnapshot !== undefined) {
    const json = snapshotToFieldJson(opts.toolId, toolStateSnapshot);
    if (json) scopedState[sv] = json;
  }
  const kind = inferCreationKind(opts.toolId, isolatedCode);
  const preview = buildCreationPreview({ kind, toolId: opts.toolId, title: opts.title, code: isolatedCode, state: scopedState, toolStateSnapshot, domEl: opts.el });
  const key = `tool:${opts.toolId}`;
  const res = saveCreation({ id: opts.savedIds.get(key), kind, toolId: opts.toolId, title: opts.title, ink: opts.ink, code: isolatedCode, state: scopedState, toolStateSnapshot, preview });
  if (res.refused) return null;
  opts.savedIds.set(key, res.item.id);
  animateFlyToCreationsFolder(opts.el, { title: opts.title, ink: opts.ink });
  announceSaved(res);
  return res.item;
}

export function saveOverlayRichCreation(opts: SaveOverlayRichOptions): SavedCreation | null {
  const kind = inferCreationKind(undefined, opts.code);
  const nextState: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(opts.state)) nextState[key] = unwrapStateVal(raw);
  const preview = buildCreationPreview({ kind, title: opts.title, code: opts.code, state: nextState, domEl: opts.el });
  const key = `rich:${opts.title.slice(0, 32)}`;
  const res = saveCreation({ id: opts.savedIds.get(key), kind, title: opts.title, ink: "prussian", code: opts.code, state: nextState, preview });
  if (res.refused) return null;
  opts.savedIds.set(key, res.item.id);
  animateFlyToCreationsFolder(opts.el, { title: opts.title, ink: "prussian" });
  opts.onHandled?.(announceSaved(res));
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
  if (creation.toolId) {
    const sv = firstStateVar(creation.code, creation.toolId);
    if (sv) {
      const json = bakeWithSnapshotFields(creation.toolId, nextState[sv], creation.toolStateSnapshot);
      if (json) nextState[sv] = json;
    }
  }
  return { code: applyStateOverridesToCode(creation.code, nextState, { includeMatrixBoard: false }), state: nextState };
}
