import type { LocalSource, RetentionMode, SourceExcerpt } from "../types";
import { computeFingerprint, decodeLocalText, makeSourceId } from "./limits";

export interface ParsedMessageMeta {
  author?: string;
  timestamp?: string;
  body: string;
}

const EXCLUDED_NOTE_RE =
  /note\s+interne[^\n]*exclure|volontairement\s+exclue|ne\s+pas\s+inclure|confidentiel[^\n]*exclure/i;

const MESSAGE_HEADER_RE =
  /^([^\n·•|—–-]{2,60}?)\s*(?:[·•|—–]| - )\s*((?:\d{1,2}[:h]\d{2}(?:\s?(?:AM|PM))?)|(?:hier|aujourd'hui|today|yesterday)[^\n]{0,20})$/i;

const HTML_ENTITIES: Record<string, string> = {
  nbsp: " ", amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", eacute: "é", egrave: "è", agrave: "à",
  ccedil: "ç", ecirc: "ê", ugrave: "ù", ocirc: "ô", icirc: "î", euro: "€", hellip: "…", rsquo: "’",
  lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—",
};

function normalizeText(raw: string): string {
  return (raw.startsWith("\uFEFF") ? raw.slice(1) : raw).replace(/\r\n?/g, "\n");
}
function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (match, entity: string) => {
    if (entity.startsWith("#")) {
      const code = entity[1]?.toLowerCase() === "x" ? Number.parseInt(entity.slice(2), 16) : Number.parseInt(entity.slice(1), 10);
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return HTML_ENTITIES[entity.toLowerCase()] ?? match;
  });
}
/** Turns saved or pasted HTML (emails, receipts, web tables) into readable text with tab-separated columns. */
export function htmlToText(html: string): string {
  const body = html
    .replace(/<(script|style|head|noscript|template)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/(?:td|th)\s*>/gi, "\t")
    .replace(/<\/(?:tr|p|div|li|h[1-6]|blockquote|section|article|table)\s*>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n");
  return decodeEntities(body.replace(/<[^>]+>/g, " "))
    .replace(/[ \t\u00a0]+\n/g, "\n")
    .replace(/\t{2,}/g, "\t")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^[ \t]+|[ \t]+$/gm, "")
    .trim();
}

function quotedPrintableBytes(text: string): Uint8Array {
  const clean = text.replace(/=\r?\n/g, "");
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 1) {
    const hex = clean[i] === "=" ? clean.slice(i + 1, i + 3) : "";
    if (/^[0-9a-f]{2}$/i.test(hex)) { bytes.push(Number.parseInt(hex, 16)); i += 2; }
    else bytes.push(...new TextEncoder().encode(clean[i] ?? ""));
  }
  return Uint8Array.from(bytes);
}
function decodeMimeWords(value: string): string {
  return value.replace(/=\?([^?]+)\?([bq])\?([^?]+)\?=/gi,
    (_match, _charset: string, encoding: string, payload: string) => {
      try {
        const bytes = encoding.toLowerCase() === "b"
          ? Uint8Array.from(atob(payload), (char) => char.charCodeAt(0))
          : quotedPrintableBytes(payload.replace(/_/g, " "));
        return decodeLocalText(bytes);
      } catch {
        return payload;
      }
    });
}

function mimeBlocks(body: string): { head: string; payload: string }[] {
  return body.split(/\r?\n--[^\r\n]*/).map((block) => {
    const split = /\r?\n\r?\n/.exec(block);
    return split ? { head: block.slice(0, split.index).toLowerCase(), payload: block.slice(split.index + split[0].length) }
      : { head: "", payload: block };
  });
}
/** Attachments, inline images and base64 blobs never become user text. */
function mimeText({ head, payload }: { head: string; payload: string }): string {
  if (/content-disposition:\s*attachment/.test(head) ||
    /content-type:\s*(?:image|application|audio|video)\//.test(head)) return "";
  const encoding = /content-transfer-encoding:\s*([^\r\n;]+)/.exec(head)?.[1]?.trim().toLowerCase();
  if (encoding === "base64") return "";
  const decoded = encoding === "quoted-printable" ? decodeLocalText(quotedPrintableBytes(payload)) : payload;
  return /content-type:\s*text\/html/.test(head) ? htmlToText(decoded) : /content-type:\s*text\/plain/.test(head) ? decoded : "";
}

/** Extracts the readable text of a saved email: useful headers first, then the richest text part. */
export function emailToText(raw: string): string {
  const split = /\r?\n\r?\n/.exec(raw);
  const head = (split ? raw.slice(0, split.index) : raw).replace(/\r?\n[ \t]+/g, " ");
  const fields = new Map<string, string>();
  for (const line of head.split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon > 0) fields.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
  }
  const body = split ? raw.slice(split.index + split[0].length) : "";
  const readable = (name: string) => decodeMimeWords(fields.get(name) ?? "").trim();
  const header = [["Subject", readable("subject")], ["From", readable("from")], ["Date", readable("date")]]
    .filter(([, value]) => value).map(([name, value]) => `${name}: ${value}`).join("\n");
  const typed = mimeBlocks(body).filter((block) => /content-type:/.test(block.head));
  const top = `content-type: ${fields.get("content-type") ?? "text/plain"}\ncontent-transfer-encoding: ${fields.get("content-transfer-encoding") ?? ""}`;
  const texts = (typed.length ? typed : [{ head: top, payload: body }]).map(mimeText).filter((text) => text.trim().length > 0);
  return [header, (texts.sort((a, b) => a.length - b.length).at(-1) ?? "").trim()].filter(Boolean).join("\n\n");
}
/** Excel/Sheets and Slack put both a table and an image on the clipboard; keep the real text. */
export function meaningfulClipboardText(plain: string, html: string): string {
  if (plain.trim().length > 0) return plain;
  return /<table[\s>]/i.test(html) ? htmlToText(html) : "";
}

/**
 * Recognizes pasted message headers such as `Équipe QA · 09:42` or `Alice - 14:15`
 * without mutating ordinary prose paragraphs.
 */
export function parsePastedMessageMeta(raw: string): ParsedMessageMeta {
  const normalized = normalizeText(raw);
  const firstNewline = normalized.indexOf("\n");
  if (firstNewline < 0) {
    return { body: normalized };
  }

  const firstLine = normalized.slice(0, firstNewline).trim();
  const rest = normalized.slice(firstNewline + 1);
  if (rest.trim().length === 0) {
    return { body: normalized };
  }

  // Ordinary sentences or markdown headings/bullets should never be misread as chat headers.
  if (/[.!?]$/.test(firstLine) || /^[-*#>]/.test(firstLine)) {
    return { body: normalized };
  }

  const match = MESSAGE_HEADER_RE.exec(firstLine);
  if (!match) {
    return { body: normalized };
  }

  const author = match[1]?.trim();
  const timestamp = match[2]?.trim();
  if (!author || !timestamp) {
    return { body: normalized };
  }

  return { author, timestamp, body: rest.trimStart() };
}

export function isExcludedInternalNote(text: string): boolean {
  return EXCLUDED_NOTE_RE.test(text);
}

interface TextSegment {
  start: number;
  end: number;
  text: string;
  excludedByDefault: boolean;
}

function splitIntoAnchoredSegments(raw: string): TextSegment[] {
  const segments: TextSegment[] = [];
  const blockRe = /[^\n]+(?:\n(?![ \t]*\n)[^\n]+)*/g;
  let match: RegExpExecArray | null = blockRe.exec(raw);

  while (match !== null) {
    const blockStart = match.index;
    const blockText = match[0];

    // If a block mixes ordinary lines with an explicit internal exclusion note line,
    // split out the internal note line cleanly so it can be unselected independently.
    const lines = blockText.split("\n");
    const hasMixedExcluded =
      lines.length > 1 && lines.some((line) => isExcludedInternalNote(line));

    if (!hasMixedExcluded) {
      const trimmed = blockText.trim();
      if (trimmed.length > 0) {
        const leadingWs = blockText.length - blockText.trimStart().length;
        const start = blockStart + leadingWs;
        const end = start + trimmed.length;
        segments.push({
          start,
          end,
          text: trimmed,
          excludedByDefault: isExcludedInternalNote(trimmed),
        });
      }
    } else {
      let cursor = blockStart;
      let groupStart = -1;
      let groupEnd = -1;

      const flushGroup = (): void => {
        if (groupStart >= 0 && groupEnd > groupStart) {
          const slice = raw.slice(groupStart, groupEnd).trim();
          if (slice.length > 0) {
            const lead = raw.slice(groupStart, groupEnd).length - raw.slice(groupStart, groupEnd).trimStart().length;
            const s = groupStart + lead;
            segments.push({
              start: s,
              end: s + slice.length,
              text: slice,
              excludedByDefault: false,
            });
          }
        }
        groupStart = -1;
        groupEnd = -1;
      };

      for (const line of lines) {
        const lineStart = cursor;
        const lineEnd = cursor + line.length;
        cursor = lineEnd + 1;
        if (isExcludedInternalNote(line)) {
          flushGroup();
          const trimmed = line.trim();
          if (trimmed.length > 0) {
            const lead = line.length - line.trimStart().length;
            const s = lineStart + lead;
            segments.push({
              start: s,
              end: s + trimmed.length,
              text: trimmed,
              excludedByDefault: true,
            });
          }
        } else {
          if (groupStart < 0) groupStart = lineStart;
          groupEnd = lineEnd;
        }
      }
      flushGroup();
    }

    match = blockRe.exec(raw);
  }

  return segments;
}

function buildExcerptLabel(segment: TextSegment, index: number): string {
  const firstLine = (segment.text.split("\n")[0] ?? "").replace(/^#+\s*/, "").trim();
  const base = firstLine.length > 42 ? `${firstLine.slice(0, 41)}…` : firstLine;
  if (segment.excludedByDefault) {
    return base.length > 0 ? `Note interne · ${base}` : `Note interne #${index + 1}`;
  }
  return base.length > 0 ? base : `Paragraphe ${index + 1}`;
}

export function readTextSource(params: {
  ownerWorkspaceId: string;
  title: string;
  rawText: string;
  kind: "text" | "markdown";
  sizeBytes: number;
  retention?: RetentionMode;
}): { source: LocalSource; excerpts: SourceExcerpt[] } {
  const normalized = normalizeText(params.rawText);
  const meta = parsePastedMessageMeta(normalized);
  const sourceId = makeSourceId(params.kind === "markdown" ? "md" : "txt");

  const segments = splitIntoAnchoredSegments(normalized);
  const excerpts: SourceExcerpt[] = segments.map((segment, index) => ({
    id: makeSourceId("exc"),
    sourceId,
    version: 1,
    label: buildExcerptLabel(segment, index),
    anchor: {
      kind: "text",
      start: segment.start,
      end: segment.end,
      quote: segment.text.slice(0, 140),
    },
    text: segment.text,
    selected: !segment.excludedByDefault,
  }));

  const source: LocalSource = {
    id: sourceId,
    ownerWorkspaceId: params.ownerWorkspaceId,
    version: 1,
    kind: params.kind,
    title: params.title,
    availability: "ready",
    retention: params.retention ?? "memory",
    fingerprint: computeFingerprint(normalized),
    sizeBytes: params.sizeBytes,
    mimeType: params.kind === "markdown" ? "text/markdown" : "text/plain",
    ...(meta.author ? { author: meta.author } : {}),
    ...(meta.timestamp ? { timestamp: meta.timestamp } : {}),
    addedAt: Date.now(),
    rawText: normalized,
  };

  return { source, excerpts };
}
