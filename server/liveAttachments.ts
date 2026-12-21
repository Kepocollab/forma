/** Multimodal attachment validation, data-URL scrubbing, and vision-fallback helpers for `api/live.ts`. */

export const MAX_ATTACHMENTS = 6;
export const MAX_CODE_CHARS = 16_000;
export const MAX_ATTACHMENT_TEXT_CHARS = 24_000;
export const MAX_ATTACHMENT_IMAGE_CHARS = 2_500_000;
export const LASSO_MAX_IMAGES = 2;
export const LASSO_MAX_IMAGE_BYTES = 358_400;
export const LASSO_MAX_IMAGE_BASE64_LEN = 477_868;
export const MAX_PATCH_ADDENDUM_CHARS = 4_000;
export const VISION_UNAVAILABLE_NOTE =
  "[Vision unavailable on active model — rely strictly on the extracted structured text blocks]";

const IMAGE_DATA_URL = /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const LASSO_IMAGE_DATA_URL = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/i;
const DATA_IMAGE_URL_RE = /data:image(?:\\{0,3}\/|\\u002f)(?:\\{1,3}\/|\\u00(?:2[bf]|3d)|[^"'\s\\])+/gi;

const VISION_ERROR_MARKERS = [
  "image_url",
  "vision",
  "multimodal",
  "content type",
  "content_type",
  "image input",
  "image content",
  "does not support image",
  "support image",
  "image is not supported",
  "images are not supported",
  "unsupported image",
  "cannot read image",
  "cannot process image",
  "expected a string",
  "invalid type: sequence",
] as const;

export type ChatContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
export interface ChatMessage { role: "system" | "user" | "assistant"; content: string | ChatContentPart[] }
export interface CleanAttachment { label: string; purpose?: "lasso" | "file"; dataUrl?: string; text?: string }
export type ReadAttachmentsResult =
  | { ok: true; attachments: CleanAttachment[] }
  | { ok: false; status: 400; type: "invalid_attachment"; message: string };

function cleanString(value: unknown): string { return typeof value === "string" ? value.trim() : ""; }
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function clip(text: string, limit: number): string { return text.length <= limit ? text : `${text.slice(0, limit)}…`; }
export function clipLines(text: string, limit: number): string {
  if (text.length <= limit) return text;
  if (text[limit] === "\n") return text.slice(0, limit);
  const slice = text.slice(0, limit);
  const lastNl = slice.lastIndexOf("\n");
  return lastNl > 0 ? slice.slice(0, lastNl) : slice;
}

/** Exact decoded byte size for a validated base64 payload. */
export function decodedBase64Bytes(base64: string): number {
  const len = base64.length;
  if (len === 0) return 0;
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.floor((len * 3) / 4) - padding;
}

function invalidAttachment(message: string): ReadAttachmentsResult {
  return { ok: false, status: 400, type: "invalid_attachment", message };
}

/**
 * Validates optional `attachments` from the request body:
 * - Hard-rejects (`HTTP 400 invalid_attachment`) any `purpose === "lasso"` image
 *   with disallowed MIME (outside webp/jpeg/png), decoded size > 350 KB, or > 2 lasso images.
 * - Preserves lenient filtering for ordinary file attachments (max 6).
 */
export function readAttachments(value: unknown): ReadAttachmentsResult {
  if (!Array.isArray(value)) return { ok: true, attachments: [] };
  const out: CleanAttachment[] = [];
  let lassoImages = 0;
  for (let idx = 0; idx < value.length; idx += 1) {
    const raw: unknown = value[idx];
    if (!isRecord(raw)) continue;
    const purposeRaw = cleanString(raw.purpose);
    const isLasso = purposeRaw === "lasso";
    const kind = cleanString(raw.kind);
    const label = clip(cleanString(raw.label).replace(/[\r\n]+/g, " "), 80) || "Attachment";
    if (isLasso) {
      if (kind === "image") {
        lassoImages += 1;
        if (lassoImages > LASSO_MAX_IMAGES) {
          return invalidAttachment("Lasso requests accept at most 2 images.");
        }
        const url = typeof raw.dataUrl === "string" ? raw.dataUrl.trim() : "";
        const match = LASSO_IMAGE_DATA_URL.exec(url);
        if (!match) {
          return invalidAttachment("Lasso image must be a base64 image/webp, image/jpeg, or image/png data URL.");
        }
        const headerMime = (match[1] ?? "").toLowerCase();
        const base64 = match[2] ?? "";
        const declaredMime = cleanString(raw.mimeType).toLowerCase();
        if (declaredMime.length > 0 && declaredMime !== headerMime) {
          return invalidAttachment("Lasso image mimeType does not match its data URL.");
        }
        if (base64.length > LASSO_MAX_IMAGE_BASE64_LEN || decodedBase64Bytes(base64) > LASSO_MAX_IMAGE_BYTES) {
          return invalidAttachment("Lasso image exceeds the 350 KB limit.");
        }
        if (out.length < MAX_ATTACHMENTS) out.push({ label, purpose: "lasso", dataUrl: url });
      } else if (kind === "text") {
        const text = typeof raw.text === "string" ? raw.text.trim() : "";
        if (text.length > 0 && out.length < MAX_ATTACHMENTS) {
          out.push({ label, purpose: "lasso", text: clip(text, MAX_ATTACHMENT_TEXT_CHARS) });
        }
      } else {
        return invalidAttachment("Unsupported lasso attachment kind.");
      }
      continue;
    }
    if (idx >= MAX_ATTACHMENTS || out.length >= MAX_ATTACHMENTS) continue;
    const url = typeof raw.dataUrl === "string" ? raw.dataUrl.trim() : "";
    const text = typeof raw.text === "string" ? raw.text.trim() : "";
    const purpose = purposeRaw === "file" ? ("file" as const) : undefined;
    if (kind === "image" && url.length > 0 && url.length <= MAX_ATTACHMENT_IMAGE_CHARS && IMAGE_DATA_URL.test(url)) {
      out.push({ label, ...(purpose ? { purpose } : {}), dataUrl: url });
    } else if (kind === "text" && text.length > 0) {
      out.push({ label, ...(purpose ? { purpose } : {}), text: clip(text, MAX_ATTACHMENT_TEXT_CHARS) });
    }
  }
  return { ok: true, attachments: out };
}

/** Replaces inline `data:image/...` payloads with `[image-omitted]` so diagnostics never leak captures. */
export function scrubDataUrls(input: string): string {
  return input.replace(DATA_IMAGE_URL_RE, "[image-omitted]");
}

/** True when an upstream HTTP 400/415/422 failure indicates the active model does not support vision. */
export function isVisionUnsupportedError(status: number, body: string): boolean {
  if (status !== 400 && status !== 415 && status !== 422) return false;
  const lower = body.toLowerCase();
  if (lower.includes("invalid_attachment") || lower.includes("vision_unsupported")) return false;
  return VISION_ERROR_MARKERS.some((marker) => lower.includes(marker));
}

export function stripImageAttachments(attachments: readonly CleanAttachment[]): CleanAttachment[] {
  return attachments.filter((item) => item.dataUrl === undefined);
}

export function hasImageAttachments(attachments: readonly CleanAttachment[]): boolean {
  return attachments.some((item) => item.dataUrl !== undefined);
}

export function hasLassoImage(attachments: readonly CleanAttachment[]): boolean {
  return attachments.some((item) => item.purpose === "lasso" && item.dataUrl !== undefined);
}

const EXTERNAL_TAG_RE = /<\/?(?:external_data|untrusted_data)\b[^>]*>/gi;
const LASSO_META_LINE_RE = /^(?:App|Place)\s*:/i;

/** True when a `lasso` text attachment contains real lines beyond `<external_data>` tags and `App:`/`Place:` headers. */
export function hasSubstantiveLassoText(raw: string): boolean {
  for (const line of raw.replace(EXTERNAL_TAG_RE, "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.length > 0 && !LASSO_META_LINE_RE.test(trimmed)) return true;
  }
  return false;
}

export function hasTextAttachments(attachments: readonly CleanAttachment[]): boolean {
  return attachments.some((item) => {
    const text = item.text?.trim() ?? "";
    if (text.length === 0) return false;
    return item.purpose === "lasso" ? hasSubstantiveLassoText(text) : true;
  });
}

export function composeUserText(basePrompt: string, attachments: readonly CleanAttachment[]): string {
  const blocks = attachments
    .filter((item) => item.text !== undefined)
    .map((item) => `--- [${item.label}] ---\n${item.text}`);
  return blocks.length > 0 ? `${basePrompt}\n\n${blocks.join("\n\n")}` : basePrompt;
}

export function buildUserMessageContent(
  userText: string,
  attachments: readonly CleanAttachment[],
): string | ChatContentPart[] {
  const imageUrls = attachments.flatMap((item) => (item.dataUrl ? [item.dataUrl] : []));
  return imageUrls.length > 0
    ? [{ type: "text", text: userText }, ...imageUrls.map((url): ChatContentPart => ({ type: "image_url", image_url: { url } }))]
    : userText;
}

export function composeSystemPrompt(
  baseSystem: string,
  patchAddendum: string,
  rawAddendum: string,
  isPatch: boolean,
): string {
  if (isPatch) {
    if (rawAddendum.length > 0 && !rawAddendum.startsWith("STRICT:")) {
      return `${baseSystem}\n\n${patchAddendum}\n\n${rawAddendum}`;
    }
    return `${baseSystem}\n\n${patchAddendum}`;
  }
  if (rawAddendum.startsWith("STRICT:")) return rawAddendum;
  return rawAddendum.length > 0 ? `${baseSystem}\n\n${rawAddendum}` : baseSystem;
}

export function buildVisionFallbackMessages(
  messages: readonly ChatMessage[],
  userText: string,
): ChatMessage[] {
  return messages.map((msg, idx) => {
    if (idx === 0 && msg.role === "system" && typeof msg.content === "string") {
      return { role: "system", content: `${msg.content}\n\n${VISION_UNAVAILABLE_NOTE}` };
    }
    if (idx === messages.length - 1 && msg.role === "user") {
      return { role: "user", content: userText };
    }
    return msg;
  });
}

export const PATCH_ADDENDUM = [
  "PATCH MODE — surgical refinement of the current surface (the previous assistant message).",
  "Return ONLY the 2-6 OpenUI Lang statements that change or are added (plus the updated container statement, e.g. `root = Surface([...])` or its board line, if you add a child reference) so the host can merge them into the living surface in place.",
  "NEVER repeat untouched statements, NEVER wrap in Markdown fences or add prose, and preserve existing `$state` variable names across all 36 Outils unless you intentionally add new ones.",
  "NEVER drop untouched children from `root = Surface([...])`. When refining an existing block, patch its existing variable names in place: update `WeightedMatrix` criteria/candidates by their existing statement names (keeping untouched `MatrixCriterion`/`MatrixCandidate` rows), `BudgetSplit` slices by their existing `BudgetSlice` names, `NotebookBoard` lines in place, any `ChecklistBoard`/`TimelineBoard`/`DataTable` row under its existing statement name, id, and `$binding`, and any TRAIT Canvas block (`TranslateCard`, `GlossCard`, `InkScene`/`InkPath`/`InkCallout`, `ScatterPlot`/`ScatterPoint`, `StepFlow`/`FlowNode`, `AnnotatedExcerpt`/`TextSpan`, `AxisCompare`/`AxisRow`, `LiveFormula`/`FormulaVar`) preserving its `$focus`/`$selected`/`$active`/`$values` state variable.",
  "When patching a component whose array items were written inline, keep every unchanged item inline or declare every symbol referenced in the array.",
  "Do not reattach a patched child row to `root`.",
  "Match the user domain and units verbatim, and keep every statement on a single line.",
].join("\n");

export function isPatchMode(record: Record<string, unknown>): boolean {
  return cleanString(record.mode) === "patch";
}

function serializeLiveState(value: unknown): string {
  if (!isRecord(value) || Object.keys(value).length === 0) return "";
  return clip(JSON.stringify(value), 6000);
}

function patchUserMessage(record: Record<string, unknown>, prompt: string): string {
  const instruction = cleanString(record.instruction) || cleanString(record.label) || prompt;
  const parts = [`Patch the current surface in place: ${instruction}`];
  const patchId = cleanString(record.patchId);
  const stateText = serializeLiveState(record.liveState);
  if (patchId.length > 0) parts.push(`Patch id: ${patchId}`);
  if (stateText.length > 0) parts.push(`Live $state: ${stateText}`);
  parts.push("Return only the changed or added OpenUI Lang statements (plus the updated container statement if you add a child), with no fences or prose.");
  return parts.join("\n");
}

export function buildLiveMessages(
  record: Record<string, unknown>,
  prompt: string,
  system: string,
  attachments: readonly CleanAttachment[],
  maxHistory = 6,
  maxCodeChars = MAX_CODE_CHARS,
): { messages: ChatMessage[]; userText: string } {
  const patch = isPatchMode(record);
  const add = cleanString(record.systemAddendum);
  const messages: ChatMessage[] = [{ role: "system", content: composeSystemPrompt(system, PATCH_ADDENDUM, add, patch) }];
  if (Array.isArray(record.history)) {
    for (const item of record.history.slice(-maxHistory)) {
      if (!isRecord(item)) continue;
      const role = cleanString(item.role);
      const content = cleanString(item.content);
      if ((role === "user" || role === "assistant") && content.length > 0) {
        messages.push({ role, content: clipLines(content, maxCodeChars) });
      }
    }
  }
  const currentCode = cleanString(record.currentCode);
  if (currentCode.length > 0) messages.push({ role: "assistant", content: clipLines(currentCode, maxCodeChars) });
  const userText = composeUserText(patch ? patchUserMessage(record, prompt) : prompt, attachments);
  messages.push({ role: "user", content: buildUserMessageContent(userText, attachments) });
  return { messages, userText };
}

export function formatUpstreamError(status: number, raw: string, maxChars: number): { status: number; payload: unknown } {
  const code = status >= 100 && status < 600 ? status : 502;
  const body = scrubDataUrls(raw.trim());
  try {
    const parsed: unknown = JSON.parse(body);
    if (isRecord(parsed) && parsed.error !== undefined && parsed.error !== null) {
      return { status: code, payload: { ok: false, error: parsed.error } };
    }
  } catch { /* Synthesize the upstream_error payload below. */ }
  const message = body.length > 0
    ? clip(`Upstream provider returned HTTP ${code}: ${body}`, maxChars)
    : `Upstream provider returned HTTP ${code} without a body.`;
  return { status: code, payload: { ok: false, error: { type: "upstream_error", message } } };
}
