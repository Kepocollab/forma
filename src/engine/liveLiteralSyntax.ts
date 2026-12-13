const closingQuote: Readonly<Record<string, string | undefined>> = { "“": "”", "«": "»", "‘": "’" };
const tokenBoundary = /[)\]},;.:?+*\/<>=!&|%#-]/u;
const space = /\s/u;
const word = /[\p{L}\p{N}\p{M}_]/u;

function afterValue(line: string, at: number): boolean {
  // Whitespace following different closing candidates cannot overlap.
  while (at < line.length && space.test(line.charAt(at))) at++;
  return at === line.length || tokenBoundary.test(line.charAt(at));
}

function quotedEnd(line: string, from: number, quote: string): number {
  for (let i = from + 1; i < line.length; i++) {
    const c = line.charAt(i);
    if (c === "\\") i++;
    else if (c === quote) return i;
  }
  return -1;
}

/** Repair an outer pair only, never the typography inside the value. */
function typographicEnd(line: string, from: number, close: string): number {
  const nested = [close];
  for (let i = from + 1; i < line.length; i++) {
    const c = line.charAt(i);
    if (c === "\\") { i++; continue; }
    if (c === nested[nested.length - 1]) {
      const following = c === "’" ? line.codePointAt(i + 1) : undefined;
      if (following !== undefined && word.test(String.fromCodePoint(following))) continue;
      if (nested.length > 1) nested.pop();
      else if (afterValue(line, i + 1)) return i;
    } else {
      const inner = closingQuote[c];
      if (inner) nested.push(inner);
    }
  }
  return -1;
}

/** New ASCII delimiter: escape only unescaped occurrences of that delimiter in its value. */
function encodeBody(line: string, from: number, to: number, quote: string): string {
  const chunks: string[] = [];
  let copied = from;
  for (let i = from; i < to; i++) {
    const c = line.charAt(i);
    if (c === "\\") i++;
    else if (c === quote) {
      chunks.push(line.slice(copied, i), "\\", c);
      copied = i + 1;
    }
  }
  chunks.push(line.slice(copied, to));
  return chunks.join("");
}

/**
 * OpenUI's one-line statements can be seen mid-literal during streaming.
 * Keep existing literals verbatim, and don't trim their pending tail.
 * Each character is scanned at most a constant number of times.
 */
export function normalizeOpenUiStatement(line: string): string {
  const chunks: string[] = [];
  let copied = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line.charAt(i);
    if (c === "#" || c === "/" && line.charAt(i + 1) === "/") break;
    if (c === '"' || c === "'") {
      const end = quotedEnd(line, i, c);
      if (end < 0) return chunks.concat(line.slice(copied)).join("");
      i = end;
      continue;
    }
    const close = closingQuote[c];
    if (!close) continue;
    const end = typographicEnd(line, i, close);
    // Don't guess a closing character for a fragment or an ambiguous pair.
    if (end < 0) return chunks.concat(line.slice(copied)).join("");
    const quote = c === "‘" ? "'" : '"';
    chunks.push(line.slice(copied, i), quote, encodeBody(line, i + 1, end, quote), quote);
    copied = end + 1;
    i = end;
  }
  chunks.push(line.slice(copied));
  const cleaned = chunks.join("").trimEnd();
  return cleaned.endsWith(";") ? cleaned.slice(0, -1).trimEnd() : cleaned;
}
