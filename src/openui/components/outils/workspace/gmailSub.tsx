/* Shared GmailStack constants, state parser & shimmer loading card. */
import type { JSX } from "react";
import { parseWorkspaceJson, type GmailFilter, type GmailPersistedState } from "./workspaceLogic";

export const FILTERS: readonly GmailFilter[] = ["inbox", "unread", "archive", "trash", "spam", "all"];
export const LABELS: Readonly<Record<GmailFilter, readonly [string, string]>> = {
  inbox: ["Boîte", "Inbox"], unread: ["Non lus", "Unread"], archive: ["Archives", "Archive"],
  trash: ["Corbeille", "Trash"], spam: ["Spam", "Spam"], all: ["Tous", "All"],
};
export const DEFAULT_GMAIL_STATE: GmailPersistedState = { order: [], archivedIds: [], filter: "inbox", query: "" };

function toStringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item: unknown): item is string => typeof item === "string") : [];
}

export function coerceGmailState(value: unknown): GmailPersistedState | null {
  const parsed = typeof value === "string"
    ? parseWorkspaceJson<Partial<GmailPersistedState>>(value)
    : value && typeof value === "object" ? (value as Partial<GmailPersistedState>) : null;
  const filter = parsed ? FILTERS.find((entry) => entry === parsed.filter) : undefined;
  if (!parsed || !filter) return null;
  return {
    order: toStringList(parsed.order),
    archivedIds: toStringList(parsed.archivedIds),
    filter,
    query: typeof parsed.query === "string" ? parsed.query : "",
  };
}

export function excerpt(body: string): string {
  const clean = body.replace(/\s+/g, " ").trim();
  const cut = clean.slice(0, 190);
  return clean.length <= 190 ? clean : `${cut.slice(0, Math.max(0, cut.lastIndexOf(" "))).replace(/[\s.…]+$/, "")}…`;
}

export function GmailLoadingCard({ closing, label }: { readonly closing: boolean; readonly label: string }): JSX.Element {
  return (
    <div
      className="ws-env-loading forma-shimmer"
      data-closing={closing ? "true" : undefined}
      aria-busy={!closing}
      aria-label={label}
    >
      <div className="ws-skel-row">
        <span className="ws-skel-line short" />
        <span className="ws-skel-stamp" />
      </div>
      <div className="ws-skel-seal" />
      <div className="ws-skel-foot">
        <span className="ws-skel-line med" />
        <span className="ws-skel-line" />
      </div>
    </div>
  );
}
