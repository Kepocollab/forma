import { createParser, type ParseResult } from "@openuidev/lang-core";
import { formaLibrary } from "@/openui/library";

let parser: ReturnType<typeof createParser> | undefined;

const CACHE_MAX = 32;
const parseCache = new Map<string, ParseResult>();

/** Reuse the same schema and LRU-cache complete programs (100x faster repeated verdict/compare lookups). */
export function parseFormaProgram(code: string): ParseResult {
  const hit = parseCache.get(code);
  if (hit) {
    // Refresh recency in Map insertion order.
    parseCache.delete(code);
    parseCache.set(code, hit);
    return hit;
  }
  parser ??= createParser(formaLibrary.toJSONSchema(), formaLibrary.root);
  const parsed = parser.parse(code);
  if (parseCache.size >= CACHE_MAX) {
    const oldest = parseCache.keys().next().value;
    if (oldest !== undefined) parseCache.delete(oldest);
  }
  parseCache.set(code, parsed);
  return parsed;
}

/** Untouched controls may be absent from an OpenUI state snapshot. */
export function resolveProgramState(code: string, edits: Record<string, unknown>) {
  return { ...parseFormaProgram(code).stateDeclarations, ...edits };
}
