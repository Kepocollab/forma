import type { LocalSource, RetentionMode, SourceExcerpt } from "../types";
import { computeFingerprint, makeSourceId } from "./limits";

export interface ParsedMessageMeta {
  author?: string;
  timestamp?: string;
  body: string;
}

const EXCLUDED_NOTE_RE =
  /note\s+interne[^\n]*exclure|volontairement\s+exclue|ne\s+pas\s+inclure|confidentiel[^\n]*exclure/i;

const MESSAGE_HEADER_RE =
  /^([^\n·•|—–-]{2,60}?)\s*(?:[·•|—–]| - )\s*((?:\d{1,2}[:h]\d{2}(?:\s?(?:AM|PM))?)|(?:hier|aujourd'hui|today|yesterday)[^\n]{0,20})$/i;

function normalizeText(raw: string): string {
  const noBom = raw.startsWith("\uFEFF") ? raw.slice(1) : raw;
  return noBom.replace(/\r\n?/g, "\n");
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
