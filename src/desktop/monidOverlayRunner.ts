/**
 * Monid overlay runner — resolves which Monid tool a desktop task must run, live-scrapes its
 * program, and owns the activation / quota / honest-empty fallbacks. Kept out of
 * DesktopOpenUiOverlay.tsx so the renderer stays a thin, readable surface.
 */
import type { DrawableToolId } from "@/engine/toolCatalog";
import {
  buildMonidActivationProgram, isMonidToolId, routeMonidPrompt, type MonidToolId,
} from "@/engine/monidIntent";
import { fetchMonidToolProgram } from "@/engine/monidLiveFetch";
import { configureMonidKey, setMonidEnabled } from "@/engine/monidClient";
import { buildFallbackProgram, buildPluginProgram } from "@/engine/outilsCatalog";
import { preloadMonidChunks } from "@/openui/lazyMonidOutils";
import type { DesktopOpenUiMode } from "./companionAction";

export type MonidLang = "fr" | "en";
export type MonidPhase = "think" | "work" | "done" | "error";

const MONID_COMP_RE = /Monid(?:TrendPulse|ReviewGauge|SignalSheet)\s*\(/;

/** Explicit Monid target first; otherwise fuzzy FR/EN prompt routing (never over open non-Monid surfaces or notebook/multi/rich/clarify modes). */
export function resolveMonidTarget(
  activeTargetTool: DrawableToolId | undefined,
  prompt: string,
  mode: DesktopOpenUiMode,
  activeSurfaceCode = "",
): MonidToolId | null {
  if (activeTargetTool && isMonidToolId(activeTargetTool)) return activeTargetTool;
  if (!activeTargetTool && mode !== "notebook" && mode !== "multi" && mode !== "rich" && mode !== "clarify") {
    const hasOpenNonMonidSurface = Boolean(activeSurfaceCode.trim()) && !MONID_COMP_RE.test(activeSurfaceCode);
    if (hasOpenNonMonidSurface && !/\bmonid\b/i.test(prompt)) return null;
    return routeMonidPrompt(prompt)?.toolId ?? null;
  }
  return null;
}

export interface MonidOverlayTaskOptions {
  readonly toolId: MonidToolId;
  readonly prompt: string;
  readonly extraContext?: string;
  readonly lang: MonidLang;
  readonly signal: AbortSignal;
  readonly onStatus?: (phase: MonidPhase) => void;
  readonly onProgram: (code: string, allowMerge: boolean) => void;
}

/** Streams the live-scraped Monid program; missing key shows the Monid activation card at once. */
export async function runMonidOverlayTask(opts: MonidOverlayTaskOptions): Promise<void> {
  const { toolId, prompt, extraContext, lang, signal, onStatus, onProgram } = opts;
  const fr = lang === "fr";
  preloadMonidChunks();
  onStatus?.("work");
  let res: Awaited<ReturnType<typeof fetchMonidToolProgram>>;
  try { res = await fetchMonidToolProgram(toolId, prompt, lang, signal, extraContext); } catch (err) {
    if (signal.aborted) return;
    const message = err instanceof Error && err.message.trim()
      ? err.message.trim()
      : (fr ? "Service Monid temporairement indisponible." : "Monid service temporarily unavailable.");
    onStatus?.("error");
    onProgram(buildFallbackProgram(fr ? "Monid indisponible" : "Monid unavailable", message, lang), false);
    return;
  }
  if (signal.aborted) return;
  if (res.ok) { onProgram(res.code, true); return; }
  if (res.reason === "unconfigured") { onProgram(buildMonidActivationProgram(lang, toolId), false); return; }
  if (res.reason === "auth") { onProgram(buildPluginProgram("Monid", res.message, lang), false); return; }
  if (res.reason === "quota") {
    onStatus?.("error");
    onProgram(buildFallbackProgram(fr ? "Quota Monid atteint" : "Monid daily limit", res.message, lang), false);
    return;
  }
  onStatus?.("error");
  onProgram(buildFallbackProgram(fr ? "Monid n’a rien trouvé de fiable" : "Monid found no reliable match", res.message, lang), false);
}

export interface MonidConnectDetail { readonly plugin?: string; readonly apiKey?: string; readonly useEnv?: string }

/** `forma:connect-plugin` for Monid: store a pasted key, or enable the env-configured one. */
export async function handleMonidConnectEvent(detail: MonidConnectDetail): Promise<boolean> {
  const key = detail.apiKey?.trim();
  try {
    return key ? (await configureMonidKey(key)).configured : (await setMonidEnabled(true)).configured;
  } catch { return false; }
}
