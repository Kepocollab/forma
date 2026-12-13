import { LiveStreamError, streamReviewedLiteral } from "./liveClient";
import type { ReviewedRoute } from "./types";
import { abortError } from "./transport";

const MAX_VALUE = 480;
const MAX_INSTRUCTION = 1600;
const MAX_RESPONSE = 8192;

const NOT_ONE_LINE = /[\u0000-\u001f\u007f-\u009f\uD800-\uDFFF]/u;
const INVALID_INSTRUCTION = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\uD800-\uDFFF]/u;
const VISIBLE_TEXT = /[^\s\p{Default_Ignorable_Code_Point}]/u;
const GATEWAY_HEADER = /^\]\]>openui:content(?:\?[\w.%&=+-]{1,256})?[ \t]*\r?\n/u;
const GATEWAY_END = "]]>openui:end";
const CODE_FENCE = /^\x60{3}(?:openui-lang|openui)?[ \t]*\r?\n/u;
const FENCE_END = /\r?\n\x60{3}$/u;

// An intentionally tiny, complete grammar: never run the renderer or the general OpenUI normalizer.
const LITERAL_PROGRAM = /^root[ \t]*=[ \t]*Surface\([ \t]*\[[ \t]*result[ \t]*\][ \t]*\)[ \t]*\r?\n[ \t]*result[ \t]*=[ \t]*SurfaceHeader\([ \t]*("(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*")[ \t]*\)$/u;

interface FieldSuggestionInput { route: ReviewedRoute; value: string; instruction: string; signal: AbortSignal }

function readable(value: string, max: number, controls: RegExp): boolean {
  return typeof value === "string" && value.length <= max && !controls.test(value) && VISIBLE_TEXT.test(value);
}

function suggestionError(type: string, message: string): LiveStreamError {
  return new LiveStreamError({ type, message });
}

function unwrapOfficialEnvelope(raw: string): string | null {
  let body = raw.trim();
  const header = GATEWAY_HEADER.exec(body);
  if (header) {
    if (!body.endsWith(GATEWAY_END)) return null;
    body = body.slice(header[0].length, -GATEWAY_END.length).trim();
  }
  const fence = CODE_FENCE.exec(body);
  if (fence) {
    const end = FENCE_END.exec(body);
    if (!end || end.index < fence[0].length) return null;
    body = body.slice(fence[0].length, end.index).trim();
  }
  return body;
}

function replacementText(raw: string): string | null {
  if (raw.length > MAX_RESPONSE) return null;
  const envelope = unwrapOfficialEnvelope(raw);
  const literal = envelope === null ? undefined : LITERAL_PROGRAM.exec(envelope)?.[1];
  if (!literal) return null;
  const text: unknown = JSON.parse(literal);
  return typeof text === "string" && readable(text, MAX_VALUE, NOT_ONE_LINE) ? text : null;
}

/** One consented request. A candidate is plain text, not code to merge, render, or save. */
export async function suggestFieldText({ value, instruction, signal, route }: FieldSuggestionInput): Promise<string> {
  if (signal.aborted) throw abortError();
  if (!readable(value, MAX_VALUE, NOT_ONE_LINE) || !readable(instruction, MAX_INSTRUCTION, INVALID_INSTRUCTION)) {
    throw suggestionError("field_suggestion_input", "Select one short line of text and enter an instruction.");
  }
  const raw = await streamReviewedLiteral({value,instruction}, signal, route);
  if (signal.aborted) throw abortError();
  const replacement = replacementText(raw);
  if (replacement === null) throw suggestionError("field_suggestion_invalid", "No single safe text replacement was returned.");
  if (replacement === value) throw suggestionError("field_suggestion_unchanged", "The selected text was not changed.");
  return replacement;
}

