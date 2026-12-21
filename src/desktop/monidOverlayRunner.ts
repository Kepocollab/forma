/**
 * Monid overlay runner — resolves which Monid tool a desktop task must run, live-scrapes its
 * program, and owns the activation / quota / honest-empty fallbacks. Kept out of
 * DesktopOpenUiOverlay.tsx so the renderer stays a thin, readable surface.
 */
import type { DrawableToolId } from "@/engine/toolCatalog";
import { isDeicticMonidSubject, resolveMonidSubject } from "@/engine/monidContext";
import {
  isMonidToolId, routeMonidPrompt, type MonidToolId,
} from "@/engine/monidIntent";
import { buildMonidDemoProgram } from "@/connectors/demo/monid";
import { fetchMonidToolProgram } from "@/engine/monidLiveFetch";
import { configureMonidKey, setMonidEnabled } from "@/engine/monidClient";
import { buildFallbackProgram, buildPluginProgram } from "@/engine/outilsCatalog";
import { preloadMonidChunks } from "@/openui/lazyMonidOutils";
import type { DesktopOpenUiMode } from "./companionAction";

export type MonidLang = "fr" | "en";
export type MonidPhase = "think" | "work" | "done" | "error";

const MONID_COMP_RE = /Monid(?:TrendPulse|ReviewGauge|SignalSheet)\s*\(/;
const EXPLICIT_TREND_PLATFORM_RE =
  /\b(?:tiktok|youtube|twitter)\b|\b(?:top|tendances?|trends?|on|sur)\s+x\b|\bx\s+(?:trends?|trending)\b/i;
const SURFACE_EDIT_RE =
  /^\s*(?:add|remove|delete|drop|update|edit|change|rename|set|adjust|sort|filter|reorder|move|replace|ajoute(?:r)?|supprime(?:r)?|retire(?:r)?|modifie(?:r)?|change(?:r)?|renomme(?:r)?|trie(?:r)?|filtre(?:r)?|augmente(?:r)?|baisse(?:r)?)\b|\b(?:criterion|criteria|crit[èe]res?|column|colonne|row|ligne|weight|poids|matrix|matrice|tableau|slice|tranche|slider|curseur|checklist)\b/i;

/**
 * Explicit Monid target first; otherwise FR/EN prompt routing.
 * Allows explicit Monid prompts with a real subject (or explicit trend platform) even over
 * an open non-Monid surface while blocking follow-up edits and subject-less review guesses.
 */
export function resolveMonidTarget(
  activeTargetTool: DrawableToolId | undefined,
  prompt: string,
  mode: DesktopOpenUiMode,
  activeSurfaceCode = "",
): MonidToolId | null {
  if (activeTargetTool && isMonidToolId(activeTargetTool)) return activeTargetTool;
  if (activeTargetTool || mode === "notebook" || mode === "multi" || mode === "rich" || mode === "clarify") {
    return null;
  }
  const hit = routeMonidPrompt(prompt);
  if (!hit) return null;
  const hasMonidWord = /\bmonid\b/i.test(prompt);
  const subject = resolveMonidSubject(prompt, hit.toolId);
  const hasRealSubject = subject.length >= 2 && !isDeicticMonidSubject(subject);
  const hasOpenNonMonidSurface = Boolean(activeSurfaceCode.trim()) && !MONID_COMP_RE.test(activeSurfaceCode);
  if (hasOpenNonMonidSurface) {
    if (hasMonidWord) return hit.toolId;
    if (hit.confidence !== "explicit" || SURFACE_EDIT_RE.test(prompt)) return null;
    if (hasRealSubject) return hit.toolId;
    return hit.toolId === "monid-trend" && EXPLICIT_TREND_PLATFORM_RE.test(prompt) ? hit.toolId : null;
  }
  if (hit.toolId === "monid-review" && !hasMonidWord && !hasRealSubject) return null;
  return hit.toolId;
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

/**
 * Streams the live-scraped Monid program; an unconfigured Monid proxy falls back cleanly to the
 * read-only Monid demo surface.
 */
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
  if (res.reason === "unconfigured") { onProgram(buildMonidDemoProgram(toolId, prompt, lang, extraContext), true); return; }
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
