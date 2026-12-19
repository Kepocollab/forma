import { useSyncExternalStore } from "react";

/**
 * Which demo connectors are linked. Simulated for the hackathon: a flag per
 * connector in localStorage, no network call and no real token.
 */
export type ConnectorId = "gmail" | "drive" | "calendar" | "github" | "git";

const KEY = "forma-demo-links";
const listeners = new Set<() => void>();

function load(): ReadonlySet<ConnectorId> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return new Set(Array.isArray(raw) ? raw.filter((x): x is ConnectorId => typeof x === "string") : []);
  } catch { return new Set(); }
}
let links: ReadonlySet<ConnectorId> = typeof window === "undefined" ? new Set() : load();

function save(next: Set<ConnectorId>): void {
  links = next;
  try { localStorage.setItem(KEY, JSON.stringify([...next])); } catch { /* private mode: keep it for the tab */ }
  for (const fn of listeners) fn();
}
function subscribe(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
const snapshot = () => links;
const empty: ReadonlySet<ConnectorId> = new Set();

export function isLinked(id: ConnectorId): boolean { return links.has(id); }
export function link(id: ConnectorId): void { save(new Set(links).add(id)); }
export function unlink(id: ConnectorId): void { const next = new Set(links); next.delete(id); save(next); }
export function linkMany(ids: readonly ConnectorId[]): void { const next = new Set(links); for (const id of ids) next.add(id); save(next); }
export function unlinkMany(ids: readonly ConnectorId[]): void { const next = new Set(links); for (const id of ids) next.delete(id); save(next); }
export function useLinks(): ReadonlySet<ConnectorId> { return useSyncExternalStore(subscribe, snapshot, () => empty); }
