import type {
  LocalSource,
  RemoteConsentItem,
  RemoteConsentRequest,
  SanitizedExportCheck,
  SourceExcerpt,
  WorkspaceContextRecord,
} from "@/context/types";
import { inflateRawBytes } from "./inflateRaw";

import { serializeCsvColumns } from "../sources/csvReader";

/** Builds a remote consent manifest containing ONLY selected excerpts (never excluded pages/columns/lines or detached sources). */
export function buildRemoteConsentRequest(params: {
  workspaceId: string;
  destination: string;
  actionLabel: string;
  prompt: string;
  sources: LocalSource[];
  excerpts: SourceExcerpt[];
  stateSummary?: Record<string, unknown>;
}): RemoteConsentRequest {
  const byId = new Map(params.sources.map((s) => [s.id, s]));
  const items: RemoteConsentItem[] = [];
  const cleanPrompt = params.prompt.trim();
  if (cleanPrompt.length > 0) {
    items.push({ id: "prompt", label: "Demande", kind: "prompt", preview: cleanPrompt, included: true });
  }

  for (const excerpt of params.excerpts) {
    if (!excerpt.selected) continue;
    const source = byId.get(excerpt.sourceId);
    if (!source || source.availability !== "ready") continue;
    let preview = excerpt.text;
    if (source.kind === "csv") {
      // Regenerate from the current approved columns. Never fall back to stale
      // preview text or split a quoted label / decimal into several cells.
      preview = serializeCsvColumns(source.csvHeaders ?? [], source.csvRows ?? [], excerpt.includedColumns ?? [], ",");
    }
    if (!preview.trim()) continue;
    // Page numbers identify a passage. An old excerpt label may contain text since removed.
    const label = excerpt.anchor.kind === "pdf" ? source.title + " · p. " + excerpt.anchor.page : source.title;
    const columns = source.kind === "csv" ? excerpt.includedColumns?.length : undefined;
    items.push({ id: excerpt.id, label, kind: "excerpt", preview, included: true, columns });
  }

  if (params.stateSummary && Object.keys(params.stateSummary).length > 0) {
    items.push({ id: "state", label: "État actuel", kind: "state", preview: JSON.stringify(params.stateSummary), included: true });
  }

  return {
    id: `consent-${params.workspaceId}-${Date.now().toString(36)}`,
    workspaceId: params.workspaceId,
    destination: params.destination,
    actionLabel: params.actionLabel,
    items,
  };
}

/** Builds the exact outbound string payload strictly from items where `included === true`. */
export function buildApprovedRemotePayload(request: RemoteConsentRequest): string {
  // Labels can contain file names, private workspace titles or an unedited first line.
  // Never send them or fall back to text that is absent from the consent screen.
  return request.items.filter(item => item.included).map(item => item.preview).join("\n\n");
}

function base64UrlToBytes(token: string): Uint8Array | null {
  try {
    const normalized = token.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/** Extracts and decodes any `#forma=u.<b64>` or `#forma=d.<b64>` payloads synchronously for leak scanning. */
function decodeEmbeddedSharePayloads(content: string): string[] {
  const decoded: string[] = [];
  const matches = content.matchAll(/(?:#?forma=|\b)((?:d|u)\.[A-Za-z0-9_-]{8,})/g);
  const decoder = new TextDecoder("utf-8", { fatal: false });
  for (const m of matches) {
    const token = m[1];
    if (!token) continue;
    const isDeflate = token.startsWith("d.");
    const raw = base64UrlToBytes(token.slice(2));
    if (!raw) continue;
    if (isDeflate) {
      const inflated = inflateRawBytes(raw);
      if (inflated) decoded.push(decoder.decode(inflated));
    } else {
      decoded.push(decoder.decode(raw));
    }
  }
  return decoded;
}

function extractForbiddenTokensFromText(text: string, into: Set<string>): void {
  const trimmed = text.trim();
  if (trimmed.length >= 6) into.add(trimmed);
  for (const line of trimmed.split(/\r?\n/)) {
    const clean = line.trim();
    if (clean.length >= 6) into.add(clean);
  }
  // Canary / identifier / email-like / high-entropy tokens
  for (const match of trimmed.matchAll(/[A-Z][A-Z0-9_-]{4,}|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) {
    if (match[0] && match[0].length >= 5) into.add(match[0]);
  }
}

/** With no selected columns, ordinary labels and amounts are not evidence of a leak. */
function extractDistinctCsvTokens(cell: string, into: Set<string>): void {
  for (const match of cell.matchAll(/\b[A-Z][A-Z0-9_-]{5,}\b|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) {
    if (/[@\d_-]/.test(match[0])) into.add(match[0]);
  }
}

function collectForbiddenTokens(record: WorkspaceContextRecord): string[] {
  const forbidden = new Set<string>();
  const allowedText = record.excerpts.filter((e) => e.selected).map((e) => e.text).join("\n");

  for (const excerpt of record.excerpts) {
    if (!excerpt.selected) extractForbiddenTokensFromText(excerpt.text, forbidden);
  }

  for (const source of record.sources) {
    const sourceExcerpts = record.excerpts.filter((e) => e.sourceId === source.id);
    if (source.availability === "detached") {
      if (source.rawText) extractForbiddenTokensFromText(source.rawText, forbidden);
      for (const row of source.csvRows ?? []) for (const cell of row) extractForbiddenTokensFromText(cell, forbidden);
      for (const page of source.pdfPages ?? []) extractForbiddenTokensFromText(page.text, forbidden);
      continue;
    }
    if (source.kind === "csv" && source.csvHeaders && source.csvRows) {
      const selectedCols = new Set(sourceExcerpts.filter((e) => e.selected).flatMap((e) => e.includedColumns ?? []));
      if (selectedCols.size > 0) {
        source.csvHeaders.forEach((h, col) => {
          if (!selectedCols.has(col)) extractForbiddenTokensFromText(h, forbidden);
        });
        for (const row of source.csvRows) {
          row.forEach((cell, col) => {
            if (!selectedCols.has(col)) extractForbiddenTokensFromText(cell, forbidden);
          });
        }
      } else {
        for (const row of source.csvRows) for (const cell of row) extractDistinctCsvTokens(cell, forbidden);
      }
    }
    if (source.kind === "pdf" && source.pdfPages) {
      const selectedPages = new Set(sourceExcerpts.filter((e) => e.selected).flatMap((e) => e.includedPages ?? []));
      if (selectedPages.size > 0) {
        for (const page of source.pdfPages) {
          if (!selectedPages.has(page.page)) extractForbiddenTokensFromText(page.text, forbidden);
        }
      }
    }
  }

  // Never flag a token that was ALSO explicitly inside a selected excerpt
  return [...forbidden].filter((tok) => tok.length >= 5 && !allowedText.includes(tok));
}

/** Verifies exported content (plain text AND decoded `#forma=` share hashes) contains zero excluded local data. */
export function checkExportSafety(params: {
  content: string;
  record?: WorkspaceContextRecord;
  includeDerivedNotice?: boolean;
}): SanitizedExportCheck {
  const { content, record, includeDerivedNotice = true } = params;
  const leakedTokens: string[] = [];
  if (record) {
    const forbidden = collectForbiddenTokens(record);
    const corpus = [content, ...decodeEmbeddedSharePayloads(content)].join("\n");
    for (const token of forbidden) {
      if (corpus.includes(token)) leakedTokens.push(token);
    }
  }

  let redactedContent = content;
  for (const token of leakedTokens) {
    redactedContent = redactedContent.split(token).join("[REDACTED]");
  }

  const derivedValuesNotice =
    record?.hasPrivateSources && includeDerivedNotice
      ? (() => {
          const labels = record.facts.slice(0, 6).map((f) => `${f.label}: ${f.rawValue}`);
          return labels.length > 0
            ? `Ce partage contient des valeurs dérivées de vos documents locaux (${labels.join(" · ")}). Les extraits exclus ne sont pas inclus.`
            : "Ce partage contient des valeurs dérivées de vos documents locaux. Les extraits exclus ne sont pas inclus.";
        })()
      : undefined;

  if (leakedTokens.length > 0) {
    return {
      allowed: false,
      blockedReason: `Export bloqué : ${leakedTokens.length} élément(s) provenant d’extraits exclus ou oubliés détecté(s).`,
      ...(derivedValuesNotice ? { derivedValuesNotice } : {}),
      redactedContent,
      leakedTokens,
    };
  }

  return {
    allowed: true,
    ...(derivedValuesNotice ? { derivedValuesNotice } : {}),
    redactedContent: content,
    leakedTokens: [],
  };
}
