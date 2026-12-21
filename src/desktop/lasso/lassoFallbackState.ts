/**
 * Fallback classification, secret-leak guard, and unreadable-capture gating for Forma "Tracé".
 * Ensures empty, cross-origin iframe, permission-denied, private, or timed-out captures render
 * an honest `OutilFallback` immediately with ZERO `/api/live` network calls.
 */
import { mergeStatements } from "@openuidev/react-lang";
import { formatLiveErrorFallback, toLiveErrorInfo } from "@/desktop/liveErrorNotice";
import type { NativeLassoCaptureResult } from "@/desktop/native/lassoBridge";
import { hasSubstantiveLassoText } from "@/engine/livePatchHelpers";
import { guardDestructivePatch, sanitizeOpenUiOutput, validateOpenUiProgram } from "@/engine/liveRepair";
import { containsSecretLeak, sanitizeOpenUiLiterals } from "@/engine/openuiSanitize";
import { buildFallbackProgram } from "@/engine/outilsCatalog";
import { computeLassoBounds, isValidLassoGesture } from "./lassoGeometry";
import { isSafeCropForWire } from "./lassoPrompt";
import type { LassoCaptureReason, LassoPoint, LassoRect, LassoRegionCapture, LassoRegionTuple } from "./lassoTypes";

/** Builds a lightweight provisional region at `t = 0 ms` so `LassoAnchoredSvg` stays visible during async capture. */
export function buildProvisionalRegion(
  points: readonly LassoPoint[],
  rect: LassoRect,
  regionId: "r1" | "r2",
): LassoRegionCapture {
  return {
    id: regionId, rect, points: [...points], textBlocks: [], textSummary: "",
    maskedCount: 0, privateHit: false, sourceKind: "dom",
  };
}

/** Builds a provisional 1- or 2-region tuple synchronously before `captureRegion`, returning `null` on invalid gestures. */
export function buildProvisionalTuple(
  points: readonly LassoPoint[],
  firstRegion: LassoRegionCapture | null,
): LassoRegionTuple | null {
  if (!isValidLassoGesture(points)) return null;
  const rect = computeLassoBounds(points);
  if (!rect) return null;
  const prov = buildProvisionalRegion(points, rect, firstRegion ? "r2" : "r1");
  return firstRegion ? [firstRegion, prov] : [prov];
}

/** True iff at least one circleable element exists outside `[data-lasso-chrome]`. */
export function hasCircleableTarget(selector: string): boolean {
  if (typeof document === "undefined") return true;
  if (typeof document.querySelectorAll === "function") {
    for (const el of Array.from(document.querySelectorAll(selector))) {
      if (typeof el.closest !== "function" || !el.closest("[data-lasso-chrome]")) return true;
    }
    return false;
  }
  const el = document.querySelector(selector);
  return Boolean(el && (typeof el.closest !== "function" || !el.closest("[data-lasso-chrome]")));
}

export interface LassoFallbackResult {
  readonly code: string;
  readonly msg: string;
}

export const secretBlockMessage = (lang: "fr" | "en"): string =>
  (lang === "fr" ? "Sortie bloquée par sécurité." : "Output blocked for safety.");

/** Guards generated OpenUI programs against accidental secret/token leaks (aligned with DesktopOpenUiOverlay). */
export function guardLassoSecretLeak(
  code: string,
  lang: "fr" | "en",
): { readonly code: string; readonly leaked: boolean } {
  if (!containsSecretLeak(code)) return { code, leaked: false };
  const fr = lang === "fr";
  return {
    code: buildFallbackProgram(fr ? "Contenu filtré" : "Filtered content", secretBlockMessage(lang), lang),
    leaked: true,
  };
}

/** True iff `buildLassoAttachments([region])` will emit at least one substantive text block or wire-safe image. */
export function hasUsableLassoCapture(region: LassoRegionCapture): boolean {
  return (region.textBlocks.length > 0 && hasSubstantiveLassoText(region.textSummary)) || isSafeCropForWire(region);
}

/** True when at least one region in a 1- or 2-region tuple holds usable content. */
export function hasUsableLassoTuple(regions: LassoRegionTuple): boolean {
  return regions.some(hasUsableLassoCapture);
}

/** Maps a native Tauri capture result to an explicit `LassoCaptureReason` when no usable content was captured. */
export function toNativeCaptureReason(
  res: NativeLassoCaptureResult,
  hasBlocks: boolean,
  hasImage: boolean,
): LassoCaptureReason | undefined {
  if (hasBlocks || hasImage) return undefined;
  if (res.privateHit || res.reason === "private_region") return "private_region";
  if (res.reason === "screen_permission_denied") return "screen_permission_denied";
  if (res.reason === "capture_timeout") return "capture_timeout";
  if (res.reason === "capture_unavailable") return "capture_unavailable";
  if (res.reason === "invoke_failed") return "invoke_failed";
  return "empty";
}

/** Builds an honest, zero-network `OutilFallback` explaining why a circled region could not be read. */
export function unreadableCaptureFallback(region: LassoRegionCapture, lang: "fr" | "en"): LassoFallbackResult {
  const fr = lang === "fr";
  if (!region.captureReason && !region.privateHit && region.sourceKind === "canvas-only") {
    const title = fr ? "Zone visuelle à ré-entourer" : "Re-circle visual region";
    const msg = fr
      ? "L'image n'est pas conservée en mémoire après un essai — entoure de nouveau cette zone pour relancer."
      : "The image crop is not retained in memory after an attempt — circle this region again to retry.";
    return { code: buildFallbackProgram(title, msg, lang), msg };
  }
  const reason: LassoCaptureReason = region.captureReason ?? (region.privateHit ? "private_region" : "empty");
  let title: string;
  let msg: string;
  switch (reason) {
    case "cross_origin_iframe":
      title = fr ? "Site isolé par le navigateur" : "Cross-origin page blocked";
      msg = fr
        ? "Cette page s'affiche dans un cadre externe protégé. Active Chrome en direct ou entoure une fenêtre TRAIT."
        : "This page runs inside an isolated external frame. Enable Live Chrome or circle a TRAIT window.";
      break;
    case "screen_permission_denied":
      title = fr ? "Autorisation écran requise" : "Screen permission required";
      msg = fr
        ? "Autorise l'enregistrement d'écran pour TRAIT dans Réglages Système pour lire cette fenêtre."
        : "Allow Screen Recording for TRAIT in System Settings to read this window.";
      break;
    case "private_region":
      title = fr ? "Zone privée ignorée" : "Private region skipped";
      msg = fr
        ? "Cette zone contient un champ sensible ou confidentiel et n'a pas été envoyée."
        : "This region contains sensitive or confidential content and was not sent.";
      break;
    case "capture_timeout":
      title = fr ? "Lecture trop lente" : "Window read timed out";
      msg = fr
        ? "La fenêtre n'a pas répondu à temps. Réessaie en entourant une zone plus ciblée."
        : "The window did not respond in time. Retry with a tighter region.";
      break;
    case "capture_unavailable":
    case "invoke_failed":
      title = fr ? "Capture indisponible" : "Capture unavailable";
      msg = fr
        ? "Impossible de capturer cette zone pour le moment. Réessaie sur une fenêtre visible."
        : "Could not capture this region right now. Retry on a visible window.";
      break;
    default:
      title = fr ? "Rien à lire dans cette zone" : "Nothing readable here";
      msg = fr
        ? "Aucun texte ni visuel exploitable trouvé sous le tracé. Entoure du contenu visible."
        : "No readable text or visual found inside the loop. Circle visible content.";
      break;
  }
  return { code: buildFallbackProgram(title, msg, lang), msg };
}

export function classifyFallback(err: unknown, lang: "fr" | "en"): LassoFallbackResult {
  const fr = lang === "fr";
  const info = toLiveErrorInfo(err);
  if (info?.type === "vision_unsupported" || Boolean(info?.message && /vision_unsupported/i.test(info.message))) {
    const msg = fr
      ? "Le modèle actif ne lit pas les images — utilise le mode local ou un modèle Vision."
      : "Active model does not support Vision — switch to local mode or a Vision model.";
    return { code: buildFallbackProgram(fr ? "Vision non supportée" : "Vision unsupported", msg, lang), msg };
  }
  const formatted = formatLiveErrorFallback(err, lang);
  if (formatted) {
    const msg = info?.status === 429
      ? (fr ? "Quota IA atteint (429)." : "AI quota reached (429).")
      : info?.status === 401 || info?.status === 403
        ? (fr ? "Clé IA refusée." : "AI key rejected.")
        : (fr ? "Service IA indisponible." : "AI service unavailable.");
    return { code: formatted, msg };
  }
  const msg = fr
    ? "Génération IA interrompue — passe en mode local ou réessaie."
    : "AI generation failed — switch to local mode or retry.";
  return { code: buildFallbackProgram(fr ? "Génération impossible" : "Generation failed", msg, lang), msg };
}

export function invalidOpenUiFallback(lang: "fr" | "en", destructive = false): LassoFallbackResult {
  const fr = lang === "fr";
  const msg = destructive
    ? (fr ? "Modification rejetée — la surface précédente a été conservée." : "Destructive edit rejected — previous surface kept.")
    : (fr ? "Interface générée invalide — passe en mode local ou réessaie." : "Generated interface invalid — switch to local mode or retry.");
  return { code: buildFallbackProgram(fr ? "Sortie invalide" : "Invalid output", msg, lang), msg };
}

/** Safely merges a streaming patch delta against `baked` for zero-flash live preview, returning `null` if incomplete/invalid. */
export function previewLassoPatchChunk(
  baked: string,
  rawChunk: string,
  instruction: string,
  preState: Record<string, unknown>,
): string | null {
  const cleanDelta = sanitizeOpenUiOutput(rawChunk).trim();
  if (!cleanDelta) return null;
  let merged = "";
  try { merged = mergeStatements(sanitizeOpenUiOutput(baked), cleanDelta, "root"); } catch { return null; }
  if (!merged.trim()) return null;
  const sanitized = sanitizeOpenUiLiterals(sanitizeOpenUiOutput(merged)).code;
  if (containsSecretLeak(sanitized) || !validateOpenUiProgram(sanitized).ok) return null;
  const guard = guardDestructivePatch({ currentCode: baked, patchCode: cleanDelta, mergedCode: sanitized, instruction, liveState: preState });
  return guard.shouldRepair ? null : guard.mergedCode;
}
