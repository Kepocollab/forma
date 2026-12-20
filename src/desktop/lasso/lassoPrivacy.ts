/**
 * Privacy, secret redaction, prompt-injection fencing, private-rect pixel masking, and RAM-only
 * image encoding (`<= 1280px`, `<= 350 KiB`) for "Tracé" (Ink Lasso).
 */
import {
  isPrivateElement, isPrivateLinkPath, neutralizeInlineDelimiters, normalizePlace,
  redactSecretsCount as baseRedactSecretsCount, stripInvisibleChars,
} from "@/desktop/link/windowPrivacy";
import { containsSecretLeak, sanitizeUntrustedData } from "@/engine/openuiSanitize";
import { rectIntersectionArea } from "./lassoGeometry";
import {
  LASSO_MAX_BLOCKS, LASSO_MAX_IMAGE_BYTES, LASSO_MAX_IMAGE_SIDE, LASSO_MAX_TEXT_CHARS,
  type LassoCropImage, type LassoCropMime, type LassoExtractedBlock, type LassoRect,
} from "./lassoTypes";

export {
  containsSecretLeak, isPrivateElement, isPrivateLinkPath, neutralizeInlineDelimiters,
  normalizePlace, sanitizeUntrustedData, stripInvisibleChars,
};

export interface SanitizedLassoTextResult {
  readonly blocks: readonly LassoExtractedBlock[]; readonly summary: string;
  readonly maskedCount: number; readonly injectionDetected: boolean; readonly truncated: boolean;
}

const MAX_BLOCK_TEXT_CHARS = 240, FIXED_POINT_PASSES = 4, SECRET_MASK = "[secret masqué]";
const MASK_FILL = "#1C1A17", MASK_STROKE = "#3A3630";
const ENCODE_TARGETS: readonly (readonly [LassoCropMime, readonly (number | undefined)[]])[] = [
  ["image/webp", [0.84, 0.72, 0.6, 0.48, 0.36]], ["image/jpeg", [0.82, 0.7, 0.56, 0.42, 0.3, 0.2]], ["image/png", [undefined]],
];
const DATA_URL_RE = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=]+)$/;
const FENCE_TAG_RE = /<\/?(?:external_data|untrusted_data)\b/i;
const BEARER_HEAD_RE = /\b(?:Bearer|Basic)$/i;
const TOKEN_FRAG_RE = /^[A-Za-z0-9._~+/=-]{2,}$/;
const TOKEN_SIGNAL_RE = /\d|[_/+=-]|[a-z][A-Z]|^[a-f]{6,}$/i;
const JSON_SECRET_PAIR_RE =
  /(["'](?:(?:api|secret|private)[_-]?key|apikey|(?:(?:api|client|auth|webhook)[_-]?)?secret|(?:(?:access|refresh|id|auth|bearer|session|api)[_-]?)?token|password|passwd|mot[\s_-]de[\s_-]passe)["']\s*:\s*)(?!["']?\[(?:secret|champ))(?:"(?:[^"\\\r\n]|\\.){4,}"|'(?:[^'\\\r\n]|\\.){4,}')/gi;
const SENSITIVE_VAULT_TERMS = [
  "1password", "bitwarden", "keychain", "trousseau", "keepass", "lastpass",
  "dashlane", "nordpass", "proton pass", "protonpass", "enpass", "securityagent", "credential manager",
] as const;
const SENSITIVE_EXTS = [".pem", ".key", ".p12", ".pfx", ".jks", ".keystore"] as const;
const SENSITIVE_EXACT_TOKENS = new Set([
  "id_rsa", "id_dsa", "id_ecdsa", "id_ed25519", ".npmrc", ".netrc", ".pypirc", ".pgpass",
  "credentials.json", "secret.json", "secrets.json", "secret.yaml", "secrets.yaml",
  "secret.yml", "secrets.yml", "secret.toml", "secrets.toml", "secret.env", "secrets.env",
]);
const ENV_SAFE_SUFFIX_RE = /^\.env\.(?:example|sample|template|dist)$/i;
const META_TOKEN_SPLIT_RE = /[\s/\\:;,()[\]{}"'—–]+/;

const isTokenFragment = (s: string): boolean => TOKEN_FRAG_RE.test(s) && TOKEN_SIGNAL_RE.test(s);
function isSensitiveToken(raw: string): boolean {
  const tok = raw.replace(/^[-·*]+|[-·*]+$/g, "");
  if (!tok) return false;
  if (tok === ".env") return true;
  return tok.startsWith(".env.") ? !ENV_SAFE_SUFFIX_RE.test(tok) : SENSITIVE_EXTS.some((ext) => tok.endsWith(ext)) || SENSITIVE_EXACT_TOKENS.has(tok);
}
/** Checks window metadata (`path`, `title`, `app`) in 100% parity with Rust `src-tauri/src/lasso.rs`. */
export function isSensitiveWindowMeta(path?: string, title?: string, app?: string, privatePaths: readonly string[] = []): boolean {
  const appL = stripInvisibleChars(app ?? "").trim().toLowerCase(), titleL = stripInvisibleChars(title ?? "").trim().toLowerCase();
  const pathRaw = stripInvisibleChars(path ?? "").trim(), pathL = pathRaw.toLowerCase();
  if (appL === "passwords" || appL === "mots de passe" || titleL === "passwords" || titleL === "mots de passe") return true;
  if (SENSITIVE_VAULT_TERMS.some((k) => appL.includes(k) || titleL.includes(k) || pathL.includes(k))) return true;
  if ([pathL, titleL, appL].some((f) => Boolean(f) && f.split(META_TOKEN_SPLIT_RE).some(isSensitiveToken))) return true;
  if (pathRaw) {
    const base = pathL.replace(/\\/g, "/").split("/").pop() ?? pathL;
    if ((privatePaths.length > 0 || !ENV_SAFE_SUFFIX_RE.test(base)) && isPrivateLinkPath(pathRaw, privatePaths)) return true;
  }
  return false;
}
function redactLassoSecretsCount(raw: string): { text: string; count: number } {
  let jsonCount = 0;
  JSON_SECRET_PAIR_RE.lastIndex = 0;
  const base = baseRedactSecretsCount(stripInvisibleChars(raw).replace(JSON_SECRET_PAIR_RE, (_m, p: string) => { jsonCount += 1; return `${p}${SECRET_MASK}`; }));
  return { text: base.text, count: jsonCount + base.count };
}
/** Redacts credential-shaped strings plus JSON quoted secret pairs (`"apiKey"`, `"secret"`, `"token"`, `"password"`). */
export function redactSecrets(text: string): string { return redactLassoSecretsCount(text).text; }

interface MergedSegment { readonly text: string; readonly start: number; readonly end: number }

function mergeSplitSecretSegments(clean: readonly string[]): { items: MergedSegment[]; count: number } {
  const items: MergedSegment[] = [];
  let totalCount = 0, i = 0;
  while (i < clean.length) {
    const first = clean[i]!, firstRed = redactLassoSecretsCount(first);
    let chosen: { end: number; text: string; count: number; bearer: boolean } | null = null;
    let compact = first, spaced = first, indivSum = firstRed.count, bearerRest = "", allTailFrags = true;
    const isBearerHead = BEARER_HEAD_RE.test(first), limit = Math.min(clean.length, i + 5);
    for (let k = i + 1; k < limit; k += 1) {
      const next = clean[k]!;
      if (compact.length + next.length > 1200) break;
      const nextCount = redactLassoSecretsCount(next).count;
      compact += next; spaced += ` ${next}`; indivSum += nextCount;
      allTailFrags = allTailFrags && isTokenFragment(next);
      if (isBearerHead) bearerRest += next;
      const spacedRed = redactLassoSecretsCount(spaced), compactRed = redactLassoSecretsCount(compact);
      const bearerRed = isBearerHead ? redactLassoSecretsCount(`${first} ${bearerRest}`) : null;
      if (chosen) {
        const ext: { text: string; count: number } | null = chosen.bearer ? bearerRed : compactRed;
        if (nextCount === 0 && isTokenFragment(next) && chosen.text.endsWith(SECRET_MASK) && ext && ext.count === chosen.count && ext.text.endsWith(SECRET_MASK)) {
          chosen = { end: k, text: ext.text, count: ext.count, bearer: chosen.bearer };
          continue;
        }
        break;
      }
      if (bearerRed && bearerRed.count > indivSum && bearerRed.count > spacedRed.count) {
        chosen = { end: k, text: bearerRed.text, count: bearerRed.count, bearer: true };
      } else if (compactRed.count > indivSum && compactRed.count >= spacedRed.count) {
        if (redactLassoSecretsCount(clean.slice(i + 1, k + 1).join("")).count < compactRed.count) chosen = { end: k, text: compactRed.text, count: compactRed.count, bearer: false };
      } else if (spacedRed.count > indivSum) {
        if (redactLassoSecretsCount(clean.slice(i + 1, k + 1).join(" ")).count < spacedRed.count) chosen = { end: k, text: spacedRed.text, count: spacedRed.count, bearer: isBearerHead };
      } else if (firstRed.count > 0 && nextCount === 0 && firstRed.text.endsWith(SECRET_MASK) && allTailFrags && compactRed.count === firstRed.count && compactRed.text.endsWith(SECRET_MASK)) {
        chosen = { end: k, text: compactRed.text, count: compactRed.count, bearer: false };
      }
    }
    if (chosen) { items.push({ text: chosen.text, start: i, end: chosen.end }); totalCount += chosen.count; i = chosen.end + 1; }
    else { items.push({ text: firstRed.text, start: i, end: i }); totalCount += firstRed.count; i += 1; }
  }
  return { items, count: totalCount };
}

/** Joins inline text segments while catching secrets, JSON pairs, Bearer tokens, and mid-body JWT/API splits. */
export function redactJoinedSegments(segments: readonly string[]): { text: string; count: number } {
  const clean = segments.map((s) => stripInvisibleChars(s).trim()).filter(Boolean);
  if (!clean.length) return { text: "", count: 0 };
  if (clean.length === 1) return redactLassoSecretsCount(clean[0]!);
  const merged = mergeSplitSecretSegments(clean), fin = redactLassoSecretsCount(merged.items.map((m) => m.text).join(" "));
  return { text: fin.text, count: merged.count + fin.count };
}
function neutralizeDelimitersFixedPoint(text: string): string {
  let cur = text;
  for (let pass = 0; pass < FIXED_POINT_PASSES; pass += 1) { const next = neutralizeInlineDelimiters(cur); if (next === cur) break; cur = next; }
  return cur;
}
function unwrapExternalData(fenced: string): { header: string; inner: string; footer: string } | null {
  const openEnd = fenced.indexOf("\n"), closeStart = fenced.lastIndexOf("\n</external_data>");
  return openEnd < 0 || closeStart <= openEnd ? null : { header: fenced.slice(0, openEnd + 1), inner: fenced.slice(openEnd + 1, closeStart), footer: fenced.slice(closeStart) };
}
function sanitizeBodyFixedPoint(
  rawBody: string, sourceLabel: string, maxChars: number, preserveBlockPrefix: boolean,
): { text: string; inner: string; injectionDetected: boolean; truncated: boolean } {
  let body = rawBody, injectionDetected = false, truncated = false, wrapped = "";
  for (let pass = 0; pass < FIXED_POINT_PASSES; pass += 1) {
    if (FENCE_TAG_RE.test(body)) injectionDetected = true;
    const res = sanitizeUntrustedData(body, sourceLabel, maxChars);
    injectionDetected = injectionDetected || res.injectionDetected; truncated = truncated || res.truncated; wrapped = res.text;
    const parts = unwrapExternalData(wrapped);
    if (!parts) return { text: wrapped, inner: "", injectionDetected, truncated };
    if (parts.inner === body) break;
    body = parts.inner;
  }
  const parts = unwrapExternalData(wrapped);
  if (!parts) return { text: wrapped, inner: "", injectionDetected, truncated };
  const neutralized = parts.inner.split("\n").map((line) => {
    const m = preserveBlockPrefix ? /^(\[b\d{1,3}\] )(.*)$/.exec(line) : null;
    return m ? `${m[1]}${neutralizeDelimitersFixedPoint(m[2]!)}` : neutralizeDelimitersFixedPoint(line);
  }).join("\n");
  if (neutralized !== parts.inner) {
    const fin = sanitizeUntrustedData(neutralized, sourceLabel, maxChars);
    return { text: fin.text, inner: unwrapExternalData(fin.text)?.inner ?? neutralized, injectionDetected: injectionDetected || fin.injectionDetected, truncated: truncated || fin.truncated };
  }
  return { text: `${parts.header}${neutralized}${parts.footer}`, inner: neutralized, injectionDetected, truncated };
}
/** Neutralizes untrusted metadata (window title / app) to fixed point into safe single-line text. */
export function sanitizeLassoMetaText(raw: string | undefined, maxChars = 80): string {
  const base = normalizePlace(raw, Math.max(maxChars * 2, 160));
  if (!base) return "";
  const cleaned = sanitizeBodyFixedPoint(base, "lasso-meta", Math.max(maxChars + 160, 260), false);
  const safe = neutralizeDelimitersFixedPoint(redactLassoSecretsCount(cleaned.inner).text).replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
  return safe.length > maxChars ? `${safe.slice(0, maxChars - 1)}…` : safe;
}

/** Redacts secrets (PEM, JSON, mid-body splits), neutralizes breakouts to fixed point, and fences in `<external_data>`. */
export function sanitizeLassoBlocks(
  blocks: readonly LassoExtractedBlock[], appTitle: string, place?: string, regionId = "r1",
): SanitizedLassoTextResult {
  const safeApp = sanitizeLassoMetaText(appTitle, 80) || "Workspace", safePlace = sanitizeLassoMetaText(place, 140);
  const safeId = stripInvisibleChars(regionId).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 16) || "r1";
  let truncated = blocks.length > LASSO_MAX_BLOCKS;
  const bounded = blocks.slice(0, LASSO_MAX_BLOCKS);
  const visibleEntries = bounded.filter((b) => !b.private).map((blk) => ({ blk, text: stripInvisibleChars(blk.text).trim() })).filter((e) => e.text.length > 0);
  let maskedCount = bounded.filter((b) => Boolean(b.private)).length;

  const rawLines = visibleEntries.map((e) => e.text), perLineJoined = rawLines.map((l) => redactLassoSecretsCount(l).text).join("\n");
  const joinedProbe = rawLines.length > 1 ? redactLassoSecretsCount(rawLines.join("\n")) : null;
  const useJoinedProbe = Boolean(joinedProbe && joinedProbe.text !== perLineJoined);
  const segmentInputs = useJoinedProbe ? joinedProbe!.text.split("\n").map((l) => l.trim()).filter(Boolean) : rawLines;
  if (useJoinedProbe && joinedProbe) maskedCount += joinedProbe.count;
  const splitPass = mergeSplitSecretSegments(segmentInputs);
  maskedCount += splitPass.count;
  let injectionDetected = false;
  const finalBlocks: LassoExtractedBlock[] = [];
  for (const seg of splitPass.items) {
    const collapsed = seg.text.replace(/\s+/g, " ").trim();
    if (!collapsed) continue;
    const cleanSeg = sanitizeBodyFixedPoint(collapsed, "lasso-blk", MAX_BLOCK_TEXT_CHARS + 160, false);
    if (cleanSeg.injectionDetected) injectionDetected = true;
    let text = cleanSeg.inner.replace(/\s+/g, " ").trim();
    if (text.length > MAX_BLOCK_TEXT_CHARS) { text = `${text.slice(0, MAX_BLOCK_TEXT_CHARS - 1)}…`; truncated = true; }
    if (!text) continue;
    const srcBlk = visibleEntries[Math.min(seg.start, visibleEntries.length - 1)]?.blk;
    finalBlocks.push({
      id: `b${finalBlocks.length + 1}`, text, rect: srcBlk?.rect ?? { x: 0, y: 0, w: 0, h: 0 },
      ...(!useJoinedProbe && seg.start === seg.end && srcBlk?.role ? { role: srcBlk.role } : {}),
    });
  }
  if (finalBlocks.length === 0) {
    return { blocks: [], summary: "", maskedCount, injectionDetected, truncated };
  }
  const rawBody = [`App: ${safeApp}`, ...(safePlace ? [`Place: ${safePlace}`] : []), ...finalBlocks.map((b) => `[${b.id}] ${b.text}`)].join("\n");
  const wrapped = sanitizeBodyFixedPoint(rawBody, `lasso-${safeId}`, LASSO_MAX_TEXT_CHARS, true);
  let summary = wrapped.text;
  if (containsSecretLeak(summary)) { const sweep = redactLassoSecretsCount(summary); summary = sweep.text; maskedCount += sweep.count; }
  return { blocks: finalBlocks, summary, maskedCount, injectionDetected: injectionDetected || wrapped.injectionDetected, truncated: truncated || wrapped.truncated };
}
/** Paints opaque neutral redaction boxes over every private element rect inside a RAM crop canvas. */
export function maskPrivateRectsOnCanvas(
  ctx: CanvasRenderingContext2D, cropRect: LassoRect, privateRects: readonly LassoRect[], scaleX = 1, scaleY = scaleX,
): number {
  let painted = 0;
  ctx.save(); ctx.fillStyle = MASK_FILL; ctx.strokeStyle = MASK_STROKE; ctx.lineWidth = 1;
  for (const pr of privateRects) {
    if (rectIntersectionArea(cropRect, pr) <= 0) continue;
    const ix0 = Math.max(cropRect.x, pr.x), iy0 = Math.max(cropRect.y, pr.y);
    const ix1 = Math.min(cropRect.x + cropRect.w, pr.x + pr.w), iy1 = Math.min(cropRect.y + cropRect.h, pr.y + pr.h);
    const x = Math.max(0, Math.floor((ix0 - cropRect.x) * scaleX) - 2), y = Math.max(0, Math.floor((iy0 - cropRect.y) * scaleY) - 2);
    const w = Math.ceil((ix1 - ix0) * scaleX) + 4, h = Math.ceil((iy1 - iy0) * scaleY) + 4;
    ctx.fillRect(x, y, w, h); ctx.strokeRect(x + 0.5, y + 0.5, Math.max(0, w - 1), Math.max(0, h - 1)); painted += 1;
  }
  ctx.restore();
  return painted;
}

/** Computes exact decoded binary byte size of a valid `data:image/(webp|jpeg|png);base64,...` URL. */
export function dataUrlByteLength(dataUrl: string): number {
  const m = DATA_URL_RE.exec(dataUrl);
  if (!m) return Number.POSITIVE_INFINITY;
  const b64 = m[2]!;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0));
}
function resizeCanvasInRam(source: HTMLCanvasElement, targetW: number, targetH: number): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const tmp = document.createElement("canvas");
  tmp.width = Math.max(1, Math.round(targetW)); tmp.height = Math.max(1, Math.round(targetH));
  const ctx = tmp.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, tmp.width, tmp.height);
  return tmp;
}
/** Encodes a canvas strictly in RAM (`<= maxSide` px, `<= maxBytes` decoded bytes). Zero disk/storage/log IO. */
export function encodeCanvasUnderLimit(canvas: HTMLCanvasElement, maxBytes = LASSO_MAX_IMAGE_BYTES, maxSide = LASSO_MAX_IMAGE_SIDE): LassoCropImage | null {
  if (!canvas || canvas.width <= 0 || canvas.height <= 0 || maxBytes <= 0 || maxSide <= 0) return null;
  const temps: HTMLCanvasElement[] = [];
  const tryEncode = (target: HTMLCanvasElement): LassoCropImage | null => {
    for (const [mime, quals] of ENCODE_TARGETS) {
      for (const q of quals) {
        const url = q === undefined ? target.toDataURL(mime) : target.toDataURL(mime, q);
        const m = DATA_URL_RE.exec(url), byteLength = m && m[1] === mime ? dataUrlByteLength(url) : Number.POSITIVE_INFINITY;
        if (Number.isFinite(byteLength) && byteLength > 0 && byteLength <= maxBytes) return { dataUrl: url, mimeType: mime, width: target.width, height: target.height, byteLength };
      }
    }
    return null;
  };
  try {
    let cur = canvas;
    const longest = Math.max(canvas.width, canvas.height);
    if (longest > maxSide) {
      const s = maxSide / longest, resized = resizeCanvasInRam(canvas, canvas.width * s, canvas.height * s);
      if (!resized) return null;
      temps.push(resized); cur = resized;
    }
    const first = tryEncode(cur);
    if (first) return first;
    for (let step = 0; step < 3; step += 1) {
      const nw = Math.round(cur.width * 0.75), nh = Math.round(cur.height * 0.75);
      if (Math.max(nw, nh) < 200) break;
      const smaller = resizeCanvasInRam(cur, nw, nh);
      if (!smaller) break;
      temps.push(smaller); cur = smaller;
      const encoded = tryEncode(cur);
      if (encoded) return encoded;
    }
    return null;
  } finally { for (const tmp of temps) { tmp.width = 0; tmp.height = 0; } }
}
