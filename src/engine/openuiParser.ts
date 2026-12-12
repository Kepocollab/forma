import { createParser } from "@openuidev/lang-core";
import { formaLibrary } from "@/openui/library";

let parser: ReturnType<typeof createParser> | undefined;

/** Reuse the same schema for complete programs outside the streaming renderer. */
export function parseFormaProgram(code: string) {
  parser ??= createParser(formaLibrary.toJSONSchema(), formaLibrary.root);
  return parser.parse(code);
}

/** Untouched controls may be absent from an OpenUI state snapshot. */
export function resolveProgramState(code: string, edits: Record<string, unknown>) {
  return { ...parseFormaProgram(code).stateDeclarations, ...edits };
}
