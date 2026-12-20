/**
 * Pure helpers for Forma "Tracé" (Ink Lasso) session & surface coordination:
 * capture normalization, secret-leak guard, fallback classification, union geometry & SurfaceHeader parsing.
 */
import { parseExpression, split, tokenize, type ASTNode } from "@openuidev/lang-core";
import { mergeStatements } from "@openuidev/react-lang";
import { formatLiveErrorFallback, toLiveErrorInfo } from "@/desktop/liveErrorNotice";
import { captureNativeLassoRegion } from "@/desktop/native/lassoBridge";
import { extractTitleFromOpenUi } from "@/engine/liveClient";
import { sanitizeOpenUiOutput, validateOpenUiProgram } from "@/engine/liveRepair";
import { parseFormaProgram } from "@/engine/openuiParser";
import { containsSecretLeak, sanitizeOpenUiLiterals } from "@/engine/openuiSanitize";
import { buildFallbackProgram } from "@/engine/outilsCatalog";
import { formaLibrary } from "@/openui/library";
import { captureLassoDomRegion } from "./lassoDomCapture";
import { computeLassoBounds, isValidLassoGesture } from "./lassoGeometry";
import { dataUrlByteLength, sanitizeLassoBlocks } from "./lassoPrivacy";
import type {
  LassoCropImage, LassoExtractedBlock, LassoPoint, LassoRect, LassoRegionCapture, LassoRegionTuple, LassoViewport,
} from "./lassoTypes";

export const MAX_UNDO = 10;
export const CIRCLEABLE_SEL =
  ".wd-win, .ft-win, .forma-surface, .outil-frame, [data-window-path], [data-doc-title], [data-lasso-circleable]";

const STMT_LHS_RE = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/gm;

/** Extracts non-root, non-$state LHS OpenUI statement symbols from a patch for vermilion halo pulse. */
export function extractPatchedSymbols(patchCode: string): Set<string> {
  const out = new Set<string>();
  STMT_LHS_RE.lastIndex = 0;
  for (let m = STMT_LHS_RE.exec(patchCode); m; m = STMT_LHS_RE.exec(patchCode)) {
    if (m[1] && m[1] !== "root") out.add(m[1]);
  }
  return out;
}

export const cloneLiveState = (state: Record<string, unknown>): Record<string, unknown> => structuredClone(state);

export const stripImg = (r: LassoRegionCapture): LassoRegionCapture => ({
  id: r.id, rect: r.rect, points: r.points, textBlocks: r.textBlocks, textSummary: r.textSummary,
  maskedCount: r.maskedCount, privateHit: r.privateHit, sourceKind: r.sourceKind,
  ...(r.privateRects ? { privateRects: r.privateRects } : {}),
  ...(r.windowMeta ? { windowMeta: r.windowMeta } : {}),
});

export const stripTuple = (t: LassoRegionTuple): LassoRegionTuple =>
  (t.length === 2 ? [stripImg(t[0]), stripImg(t[1])] : [stripImg(t[0])]);

export const isAbort = (err: unknown, signal?: AbortSignal): boolean =>
  Boolean(signal?.aborted) || (err instanceof Error && err.name === "AbortError");

export const isFallbackCode = (code: string): boolean => /\bOutilFallback\s*\(/.test(code);

export function deriveLabel(code: string, regions: LassoRegionTuple, lang: "fr" | "en"): string {
  const fb = regions.length === 2
    ? (lang === "fr" ? "Croisement 2 zones" : "Cross 2 regions")
    : (regions[0].windowMeta?.title || regions[0].windowMeta?.app || "Capture");
  return extractTitleFromOpenUi(code, fb).slice(0, 42) || fb;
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

export function classifyFallback(err: unknown, lang: "fr" | "en"): { code: string; msg: string } {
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

/** Strict OpenUI validation requiring 0 parser errors, 0 unresolved references, and 0 orphaned statements (R032). */
export function validateLassoOpenUi(rawCode: string): { readonly ok: boolean; readonly code: string; readonly errors: readonly string[] } {
  const code = sanitizeOpenUiLiterals(sanitizeOpenUiOutput(rawCode)).code;
  const verdict = validateOpenUiProgram(code);
  return { ok: verdict.ok, code, errors: verdict.errors };
}

export function mergeLassoPatch(baked: string, cleanPatch: string, mergedCode: string): string {
  if (mergedCode.trim()) return sanitizeOpenUiOutput(mergedCode);
  try { return mergeStatements(sanitizeOpenUiOutput(baked), cleanPatch, "root"); } catch { return ""; }
}

export function invalidOpenUiFallback(lang: "fr" | "en", destructive = false): { readonly code: string; readonly msg: string } {
  const fr = lang === "fr";
  const msg = destructive
    ? (fr ? "Modification rejetée — la surface précédente a été conservée." : "Destructive edit rejected — previous surface kept.")
    : (fr ? "Interface générée invalide — passe en mode local ou réessaie." : "Generated interface invalid — switch to local mode or retry.");
  return { code: buildFallbackProgram(fr ? "Sortie invalide" : "Invalid output", msg, lang), msg };
}

let cachedLassoSchema: ReturnType<typeof formaLibrary.toJSONSchema> | null = null;
let lassoRuntimeWarmed = false;

/** Memoized wrapper over `formaLibrary` avoiding redundant 59-schema Zod->JSONSchema rebuilds per `<Renderer>` mount. */
export const lassoLibrary: typeof formaLibrary = {
  ...formaLibrary,
  toJSONSchema: () => (cachedLassoSchema ??= formaLibrary.toJSONSchema()),
};

/** Pre-warms `formaLibrary` JSON schema + OpenUI parser in idle ticks while armed so stroke commit stays < 50 ms. */
export function warmLassoOpenUiRuntime(): void {
  if (lassoRuntimeWarmed || typeof window === "undefined") return;
  lassoRuntimeWarmed = true;
  window.setTimeout(() => {
    try { cachedLassoSchema ??= formaLibrary.toJSONSchema(); } catch { /* ignore */ }
    window.setTimeout(() => {
      try { parseFormaProgram("root = Surface([])"); } catch { /* ignore */ }
    }, 16);
  }, 0);
}

/** Yields one browser paint frame + macrotask so `pointerup` / stream parse never stacks into a > 50 ms long task. */
export function yieldBrowserFrame(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  return new Promise<void>((resolve) => {
    const next = () => setTimeout(resolve, 0);
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(next);
    else next();
  });
}

export async function captureRegion(
  points: readonly LassoPoint[],
  regionId: "r1" | "r2",
  isNative: boolean,
  includeImage = true,
): Promise<LassoRegionCapture | null> {
  if (!isValidLassoGesture(points)) return null;
  const rect = computeLassoBounds(points);
  if (!rect) return null;
  await yieldBrowserFrame();
  if (!isNative) return captureLassoDomRegion(rect, { regionId, points, includeImage });
  const res = await captureNativeLassoRegion(rect);
  if (!res.ok && res.reason === "not_native") return captureLassoDomRegion(rect, { regionId, points, includeImage });
  const blocks: LassoExtractedBlock[] = res.blocks.map((b) => ({
    id: b.id, text: b.text, rect: b.rect, ...(b.role ? { role: b.role } : {}),
  }));
  const san = sanitizeLassoBlocks(blocks, res.window?.app ?? "Desktop", res.window?.title, regionId);
  const bytes = !res.privateHit && res.imageDataUrl && res.mime && res.width > 0 && res.height > 0
    ? dataUrlByteLength(res.imageDataUrl) : 0;
  const image: LassoCropImage | undefined =
    bytes > 0 && Number.isFinite(bytes) && res.imageDataUrl && res.mime
      ? { dataUrl: res.imageDataUrl, mimeType: res.mime, width: res.width, height: res.height, byteLength: bytes }
      : undefined;
  return {
    id: regionId, rect, points, textBlocks: san.blocks, textSummary: san.summary,
    maskedCount: san.maskedCount, privateHit: res.privateHit,
    ...(image ? { image, imageDataUrl: image.dataUrl } : {}),
    sourceKind: san.blocks.length > 0 ? "native-ax" : "canvas-only",
    ...(res.window ? { windowMeta: res.window } : {}),
  };
}

/** Tight axis-aligned union of 1 or 2 circled regions (returns `null` when empty). */
export function unionLassoRegions(regions: readonly LassoRegionCapture[]): LassoRect | null {
  const first = regions[0]?.rect;
  if (!first) return null;
  let x0 = first.x, y0 = first.y, x1 = first.x + first.w, y1 = first.y + first.h;
  for (let i = 1; i < regions.length; i += 1) {
    const r = regions[i]!.rect;
    x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h);
  }
  return { x: x0, y: y0, w: Math.max(24, x1 - x0), h: Math.max(24, y1 - y0) };
}

export interface MobileSheetLayout {
  readonly side: "bottom" | "top";
  readonly top?: string;
  readonly bottom?: string;
  readonly maxHeight: string;
}

/** Computes mobile bottom/top sheet anchor & `maxHeight` with strict 0 px loop, taskbar, and TopBar occlusion. */
export function computeMobileSheetLayout(
  regions: readonly LassoRegionCapture[],
  viewport: LassoViewport,
  opts: { readonly isNative: boolean; readonly hasTaskbar: boolean; readonly taskbarBottom?: number },
): MobileSheetLayout {
  const safeTop = opts.isNative ? 16 : 62;
  const safeBottom = opts.hasTaskbar ? Math.max(56, (opts.taskbarBottom ?? 48) + 8) : (opts.isNative ? 82 : 10);
  const capH = Math.round(viewport.vh * 0.58);
  const anchor = unionLassoRegions(regions);
  if (!anchor) return { side: "bottom", bottom: `${safeBottom}px`, maxHeight: `${capH}px` };
  const belowRoom = Math.floor(viewport.vh - safeBottom - (anchor.y + anchor.h + 12));
  const aboveRoom = Math.floor(anchor.y - 12 - safeTop);
  if (belowRoom >= 180 || belowRoom >= aboveRoom) {
    const h = Math.max(150, Math.min(capH, Math.max(0, belowRoom)));
    return { side: "bottom", bottom: `${safeBottom}px`, maxHeight: `${h}px` };
  }
  const h = Math.max(150, Math.min(capH, Math.max(0, aboveRoom)));
  return { side: "top", top: `${safeTop}px`, bottom: "auto", maxHeight: `${h}px` };
}

export interface SurfaceHeaderMeta {
  readonly title: string;
  readonly badge?: string;
  readonly hasAction: boolean;
}

function findFirstSurfaceHeader(node: ASTNode, nodes: ReadonlyMap<string, ASTNode>, seen: Set<string>): ASTNode | null {
  if (node.k === "Ref") {
    if (seen.has(node.n)) return null;
    seen.add(node.n);
    const target = nodes.get(node.n);
    return target ? findFirstSurfaceHeader(target, nodes, seen) : null;
  }
  if (node.k === "Arr") {
    for (const el of node.els) {
      const hit = findFirstSurfaceHeader(el, nodes, seen);
      if (hit) return hit;
    }
    return null;
  }
  if (node.k === "Comp" && !node.fn) {
    if (node.name === "SurfaceHeader") return node;
    for (const arg of node.args) {
      const hit = findFirstSurfaceHeader(arg, nodes, seen);
      if (hit) return hit;
    }
  }
  return null;
}

/** Extracts title, optional badge, and action presence from the 1st `SurfaceHeader(...)` call in OpenUI code. */
export function parseSurfaceHeaderMeta(code: string): SurfaceHeaderMeta | null {
  if (!code || !code.includes("SurfaceHeader")) return null;
  try {
    const statements = split(tokenize(code));
    const nodes = new Map<string, ASTNode>();
    for (const stmt of statements) {
      if (stmt.id.startsWith("$")) continue;
      try { nodes.set(stmt.id, parseExpression(stmt.tokens)); } catch { /* ignore partial streaming line */ }
    }
    const rootNode = nodes.get("root");
    let headerNode: ASTNode | null = rootNode ? findFirstSurfaceHeader(rootNode, nodes, new Set()) : null;
    if (!headerNode) {
      for (const node of nodes.values()) {
        headerNode = findFirstSurfaceHeader(node, nodes, new Set());
        if (headerNode) break;
      }
    }
    if (!headerNode || headerNode.k !== "Comp" || headerNode.name !== "SurfaceHeader") return null;
    const titleArg = headerNode.args[0];
    const title = titleArg?.k === "Str" ? titleArg.v.trim() : "";
    if (!title) return null;
    const badgeArg = headerNode.args[1];
    const badge = badgeArg?.k === "Str" ? badgeArg.v.trim() : "";
    const actionArg = headerNode.args[2];
    const hasAction = actionArg?.k === "Str" && actionArg.v.trim().length > 0;
    return { title, ...(badge ? { badge } : {}), hasAction };
  } catch {
    return null;
  }
}
