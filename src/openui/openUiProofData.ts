/**
 * Live runtime introspection & active-program bridge for the verifiable OpenUI proof panel.
 * Reads directly from `formaLibrary`, validates via `@openuidev/lang-core` `createParser`,
 * and surfaces the live OpenUI Lang 1.0 stream whenever a desktop/overlay surface is open.
 */
import { useSyncExternalStore } from "react";
import { estimateTokenSavings } from "@/engine/metrics";
import { parseFormaProgram } from "@/engine/openuiParser";
import { formaLibrary } from "./library";

export const OPENUI_PACKAGES = [
  "@openuidev/react-lang@1.3.0",
  "@openuidev/lang-core@1.3.0",
] as const;

export const OPENUI_CODE_SHEET_EVENT = "forma:openui-code";

export interface OpenUiProofSnapshot {
  readonly libraryId: string;
  readonly root: string;
  readonly componentCount: number;
  readonly groupCount: number;
  readonly actionNames: readonly string[];
  readonly packages: readonly string[];
  readonly code: string;
  readonly isLiveSurface: boolean;
  readonly parserErrors: number;
  readonly savingsPct: number;
}

interface ActiveSourceEntry {
  readonly code: string;
  readonly onInspect?: (open: boolean) => void;
}

const activeSources = new Map<symbol, ActiveSourceEntry>();
const listeners = new Set<() => void>();
let cachedActiveCode = "";
let latestInspectHandler: ((open: boolean) => void) | undefined;

function recomputeActiveCode(): void {
  let latestCode = "";
  let latestInspect: ((open: boolean) => void) | undefined;
  for (const entry of activeSources.values()) {
    const trimmed = entry.code.trim();
    if (trimmed) {
      latestCode = trimmed;
      latestInspect = entry.onInspect;
    }
  }
  latestInspectHandler = latestInspect;
  if (latestCode === cachedActiveCode) return;
  cachedActiveCode = latestCode;
  for (const listener of listeners) listener();
}

export function publishActiveOpenUiCode(sourceKey: symbol, code: string, onInspect?: (open: boolean) => void): void {
  const trimmed = code.trim();
  if (!trimmed) {
    if (activeSources.delete(sourceKey)) recomputeActiveCode();
    return;
  }
  const existing = activeSources.get(sourceKey);
  if (existing && existing.code === trimmed && existing.onInspect === onInspect) return;
  activeSources.delete(sourceKey);
  activeSources.set(sourceKey, { code: trimmed, onInspect });
  recomputeActiveCode();
}

export function clearActiveOpenUiCode(sourceKey: symbol): void {
  if (activeSources.delete(sourceKey)) recomputeActiveCode();
}

export function getActiveOpenUiCode(): string {
  return cachedActiveCode;
}

function subscribeActiveOpenUiCode(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useActiveOpenUiCode(): string {
  return useSyncExternalStore(subscribeActiveOpenUiCode, getActiveOpenUiCode, getActiveOpenUiCode);
}

export function dispatchOpenUiCode(open = true): void {
  if (latestInspectHandler) {
    latestInspectHandler(open);
    return;
  }
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(OPENUI_CODE_SHEET_EVENT, { detail: { open } }));
}

export function buildCanonicalProofCode(lang: "fr" | "en"): string {
  const componentCount = Object.keys(formaLibrary.components).length;
  const groupCount = formaLibrary.componentGroups?.length ?? 0;
  const libraryId = formaLibrary.id ?? "forma-slow-burn";
  const root = formaLibrary.root ?? "Surface";
  const fr = lang === "fr";
  return [
    `root = ${root}([head, kpis, checks])`,
    "$stream = true",
    "$state = true",
    `head = SurfaceHeader("TRAIT · OpenUI 1.0", "${componentCount} ${fr ? "composants" : "components"}")`,
    "kpis = MetricStrip([m1, m2])",
    `m1 = MetricTile("${fr ? "Bibliothèque" : "Library"}", "${libraryId}")`,
    `m2 = MetricTile("${fr ? "Groupes" : "Groups"}", "${groupCount}")`,
    `checks = ChecklistBoard("${fr ? "Preuve d’exécution" : "Runtime proof"}", [c1, c2])`,
    `c1 = CheckItem("stream", "${fr ? "Flux OpenUI Lang via <Renderer />" : "Stream OpenUI Lang via <Renderer />"}", $stream)`,
    `c2 = CheckItem("state", "${fr ? "Synchroniser $state et @Actions" : "Sync reactive $state & @Actions"}", $state)`,
  ].join("\n");
}

export function inspectOpenUiProof(lang: "fr" | "en", activeCode?: string): OpenUiProofSnapshot {
  const trimmedActive = activeCode?.trim() ?? "";
  const isLiveSurface = trimmedActive.length > 0;
  const code = isLiveSurface ? trimmedActive : buildCanonicalProofCode(lang);
  const parsed = parseFormaProgram(code);
  const parserErrors = parsed.meta.errors.length + parsed.meta.unresolved.length + parsed.meta.orphaned.length;
  const componentCount = Object.keys(formaLibrary.components).length;
  const groupCount = formaLibrary.componentGroups?.length ?? 0;
  const actionNames = Object.keys(formaLibrary.actions ?? {});
  return {
    libraryId: formaLibrary.id ?? "forma-slow-burn",
    root: formaLibrary.root ?? "Surface",
    componentCount,
    groupCount,
    actionNames,
    packages: OPENUI_PACKAGES,
    code,
    isLiveSurface,
    parserErrors,
    savingsPct: estimateTokenSavings(code),
  };
}
