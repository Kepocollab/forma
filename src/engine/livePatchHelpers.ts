import { mergeStatements } from "@openuidev/react-lang";
import { buildRepairPrompt, guardDestructivePatch, PATCH_MODE_ADDENDUM, sanitizeOpenUiOutput, validateOpenUiProgram, type OpenUiValidation } from "./liveRepair";
import { LiveStreamError } from "./liveShared";
import { abortError } from "./transport";
import type { LivePatchOptions, StreamedLivePatch } from "./liveOptions";
import type { LiveAttachmentPart, LiveErrorInfo } from "./types";

export const MAX_LIVE_STATE_CHARS = 6_000;
export const MAX_PATCH_ADDENDUM_CHARS = 4_000;
export const VISION_UNAVAILABLE_NOTE =
  "[Vision unavailable on active model — rely strictly on the extracted structured text blocks]";

const DATA_IMAGE_URL_RE = /data:image\\?\/[^"'\s\\]+/gi;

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

/** Strips inline `data:image/...` payloads from diagnostics so captures never leak. */
export function scrubDataUrls(input: string): string {
  return input.replace(DATA_IMAGE_URL_RE, "[image-omitted]");
}

/** True when an upstream HTTP 400/415/422 error indicates a text-only model rejected images. */
export function isVisionUnsupportedError(status: number | undefined, text: string): boolean {
  if (status !== 400 && status !== 415 && status !== 422) return false;
  const lower = text.toLowerCase();
  if (lower.includes("invalid_attachment") || lower.includes("vision_unsupported")) return false;
  return VISION_ERROR_MARKERS.some((marker) => lower.includes(marker));
}

export function hasImageAttachments(attachments?: readonly LiveAttachmentPart[]): boolean {
  return Boolean(attachments?.some((part) => part.kind === "image" && Boolean(part.dataUrl?.trim())));
}

export function hasLassoImage(attachments?: readonly LiveAttachmentPart[]): boolean {
  return Boolean(
    attachments?.some((part) => part.kind === "image" && part.purpose === "lasso" && Boolean(part.dataUrl?.trim())),
  );
}

const EXTERNAL_TAG_RE = /<\/?(?:external_data|untrusted_data)\b[^>]*>/gi;
const LASSO_META_LINE_RE = /^(?:App|Place)\s*:/i;

/** True when a `lasso` text attachment has at least one real content line beyond `<external_data>` and `App:`/`Place:` metadata. */
export function hasSubstantiveLassoText(raw: string): boolean {
  for (const line of raw.replace(EXTERNAL_TAG_RE, "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.length > 0 && !LASSO_META_LINE_RE.test(trimmed)) return true;
  }
  return false;
}

export function hasTextAttachments(attachments?: readonly LiveAttachmentPart[]): boolean {
  return Boolean(
    attachments?.some((part) => {
      if (part.kind !== "text") return false;
      const text = part.text?.trim() ?? "";
      if (text.length === 0) return false;
      return part.purpose === "lasso" ? hasSubstantiveLassoText(text) : true;
    }),
  );
}

/** Removes image parts while preserving structured text attachments for vision-400 retries. */
export function stripImageAttachments(
  attachments?: readonly LiveAttachmentPart[],
): LiveAttachmentPart[] | undefined {
  if (!attachments || attachments.length === 0) return undefined;
  const kept = attachments.filter((part) => part.kind !== "image").map((part) => ({ ...part }));
  return kept.length > 0 ? kept : undefined;
}

export function attachmentExtra(attachments?: readonly LiveAttachmentPart[]): Record<string, unknown> | undefined {
  return attachments && attachments.length > 0 ? { attachments } : undefined;
}

export function promptWithTextAttachments(prompt: string, attachments?: readonly LiveAttachmentPart[]): string {
  const blocks = (attachments ?? [])
    .filter((part) => part.kind === "text" && part.text?.trim())
    .map((part) => `--- [${part.label}] ---\n${part.text}`);
  return blocks.length > 0 ? `${prompt}\n\n${blocks.join("\n\n")}` : prompt;
}

/** Normalizes a patch-mode `systemAddendum`: non-`STRICT:`, clipped to 4 000 chars. */
export function sanitizePatchAddendum(raw?: string): string {
  const trimmed = raw?.trim() ?? "";
  if (trimmed.length === 0 || trimmed.startsWith("STRICT:")) return "";
  return trimmed.length <= MAX_PATCH_ADDENDUM_CHARS ? trimmed : trimmed.slice(0, MAX_PATCH_ADDENDUM_CHARS);
}

/** Builds the system prompt for direct BYOK requests in surface or patch mode. */
export function composeBrowserSystemPrompt(
  basePrompt: string,
  systemAddendum?: string,
  mode?: "surface" | "patch",
): string {
  if (mode === "patch") {
    const extra = sanitizePatchAddendum(systemAddendum);
    return extra.length > 0 ? `${basePrompt}\n\n${PATCH_MODE_ADDENDUM}\n\n${extra}` : `${basePrompt}\n\n${PATCH_MODE_ADDENDUM}`;
  }
  const add = systemAddendum?.trim() ?? "";
  if (add.startsWith("STRICT:")) return add;
  return add.length > 0 ? `${basePrompt}\n\n${add}` : basePrompt;
}

export function appendVisionNote(
  systemAddendum: string | undefined,
  note: string | undefined,
  maxChars?: number,
): string | undefined {
  if (!note) return systemAddendum;
  const base = systemAddendum?.trim() ?? "";
  if (base.length === 0) return note;
  if (maxChars !== undefined && base.length + 2 + note.length > maxChars) {
    const budget = Math.max(0, maxChars - note.length - 2);
    return budget > 0 ? `${base.slice(0, budget).trimEnd()}\n\n${note}` : note;
  }
  return `${base}\n\n${note}`;
}

export function serializeLiveState(liveState: Record<string, unknown> | undefined): string {
  if (!liveState || Object.keys(liveState).length === 0) return "";
  const json = JSON.stringify(liveState);
  return json.length <= MAX_LIVE_STATE_CHARS ? json : `${json.slice(0, MAX_LIVE_STATE_CHARS)}…`;
}

export function patchInstructionText(options: LivePatchOptions): string {
  return options.instruction?.trim() || options.label?.trim() || options.prompt?.trim() || options.patchId;
}

export function composePatchPrompt(options: LivePatchOptions): string {
  const stateText = serializeLiveState(options.liveState);
  const parts = ["Patch the current surface in place.", `Patch id: ${options.patchId}`, `Instruction: ${patchInstructionText(options)}`];
  if (stateText.length > 0) parts.push(`Live $state: ${stateText}`);
  parts.push("Return only the changed or added OpenUI Lang statements (plus the updated container statement if you add a child).");
  return parts.join("\n");
}

export function patchBodyExtra(
  options: LivePatchOptions,
  attachments?: readonly LiveAttachmentPart[],
  systemAddendum?: string,
): Record<string, unknown> {
  const extra: Record<string, unknown> = {
    mode: "patch",
    patchId: options.patchId,
    label: options.label ?? null,
    instruction: options.instruction ?? null,
    liveState: options.liveState ?? null,
  };
  if (attachments && attachments.length > 0) extra.attachments = attachments;
  const cleanAdd = sanitizePatchAddendum(systemAddendum);
  if (cleanAdd.length > 0) extra.systemAddendum = cleanAdd;
  return extra;
}

/** Render-breaking errors only; orphaned dead statements still render the root fine. */
export function hasBlockingErrors(validation: OpenUiValidation): boolean {
  return validation.errors.some((entry) => !entry.startsWith("orphaned:"));
}

/** Strict OpenUI validation: flags parser errors, unresolved refs, AND orphaned statements. */
export function hasStrictOpenUiErrors(validation: OpenUiValidation): boolean {
  return !validation.ok || validation.errors.length > 0;
}

const PATCH_DEF_RE = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(?!null(?:\s|$))/;
const ANY_DEF_RE = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/;

/** Detects non-null patch definitions dropped by `mergeStatements` because nothing reachable from `root` references them. */
function findOrphanedPatchDefs(patchCode: string, mergedCode: string): string[] {
  const mergedDefs = new Set<string>();
  for (const line of mergedCode.split("\n")) {
    const m = ANY_DEF_RE.exec(line);
    if (m) mergedDefs.add(m[1]!);
  }
  const missing: string[] = [];
  for (const line of patchCode.split("\n")) {
    const m = PATCH_DEF_RE.exec(line);
    if (m && !mergedDefs.has(m[1]!) && !missing.includes(m[1]!)) missing.push(m[1]!);
  }
  return missing.map((name) => `orphaned: ${name} is defined in patch but not referenced from root`);
}

export function parseErrorAfterRepair(): LiveStreamError {
  return new LiveStreamError({
    type: "parse_error",
    message: "Live model returned invalid OpenUI Lang after auto-repair. Retry or switch model.",
    retryable: true,
  } as LiveErrorInfo & { retryable: boolean });
}

type PatchTurnFn = (options: LivePatchOptions, patchPrompt: string, contextCode: string) => Promise<string>;

/** Surgical live patch: mergeStatements, anti-effacement guard, validate, then one silent repair. */
export async function runSurgicalLivePatch(options: LivePatchOptions, runTurn: PatchTurnFn): Promise<StreamedLivePatch> {
  const instruction = patchInstructionText(options);
  let patchCode = sanitizeOpenUiOutput(await runTurn(options, composePatchPrompt(options), options.currentCode));
  let mergedCode = mergeStatements(sanitizeOpenUiOutput(options.currentCode), patchCode, "root");
  const guard = guardDestructivePatch({ currentCode: options.currentCode, patchCode, mergedCode, instruction, liveState: options.liveState });
  ({ patchCode, mergedCode } = guard);
  const validation = validateOpenUiProgram(mergedCode);
  const patchOrphans = findOrphanedPatchDefs(patchCode, mergedCode);
  const strictErrors = [...new Set([...validation.errors, ...patchOrphans])];
  const needsRepair = !options.signal.aborted && ((guard.shouldRepair && !guard.repaired) || hasStrictOpenUiErrors(validation) || patchOrphans.length > 0);
  if (needsRepair) {
    options.onRepair?.();
    const repairErrors = guard.shouldRepair ? [...new Set([...guard.errors, ...strictErrors])] : strictErrors;
    try {
      const retry = buildRepairPrompt(instruction, patchCode, repairErrors, { mode: "patch" });
      const repairAttachments = stripImageAttachments(options.attachments);
      patchCode = sanitizeOpenUiOutput(
        await runTurn({ ...options, attachments: repairAttachments, instruction: retry, onChunk: undefined }, retry, options.currentCode),
      );
      mergedCode = mergeStatements(sanitizeOpenUiOutput(options.currentCode), patchCode, "root");
      const repairedGuard = guardDestructivePatch({ currentCode: options.currentCode, patchCode, mergedCode, instruction, liveState: options.liveState });
      ({ patchCode, mergedCode } = repairedGuard);
      const repairedValidation = validateOpenUiProgram(mergedCode);
      const repairedOrphans = findOrphanedPatchDefs(patchCode, mergedCode);
      if (repairedGuard.shouldRepair || hasStrictOpenUiErrors(repairedValidation) || repairedOrphans.length > 0) throw parseErrorAfterRepair();
      options.onChunk?.(patchCode);
    } catch (error) {
      if (options.signal.aborted) throw abortError();
      if (error instanceof LiveStreamError && error.info.type === "parse_error") throw error;
      throw parseErrorAfterRepair();
    }
  }
  return { patchCode, mergedCode };
}

/** Retries once without images if a multimodal call fails with a vision-unsupported 400/415/422. */
export async function withVisionTextFallback<T>(
  attachments: readonly LiveAttachmentPart[] | undefined,
  run: (nextAttachments: readonly LiveAttachmentPart[] | undefined, visionNote: string | undefined) => Promise<T>,
): Promise<T> {
  try {
    return await run(attachments, undefined);
  } catch (error) {
    if (!hasImageAttachments(attachments) || !(error instanceof LiveStreamError)) throw error;
    const detail = `${error.info.type} ${error.info.message}`;
    if (!isVisionUnsupportedError(error.info.status, detail)) throw error;
    if (hasLassoImage(attachments) && !hasTextAttachments(attachments)) {
      throw new LiveStreamError({
        type: "vision_unsupported",
        message: "The active model does not support vision images and no extracted text is available.",
        status: error.info.status ?? 400,
      });
    }
    return run(stripImageAttachments(attachments), VISION_UNAVAILABLE_NOTE);
  }
}
