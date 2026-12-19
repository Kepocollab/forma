/**
 * Optional, per window: what an app knows better than its pixels. Without a provider a
 * window is still linkable and readable (its visible content); with one it can say where it
 * runs, give a sharper reading (a terminal's whole output), suggest questions, and expose
 * files the AI may propose patches for. Keyed by the window's `data-link-window` id.
 */
import { useEffect, useRef } from "react";
import {
  neutralizeInlineDelimiters, normalizePlace, redactSecrets, stripInvisibleChars,
} from "./windowPrivacy";

export { isPrivateLinkPath } from "./windowPrivacy";

export const MAX_PROVIDER_READ_CHARS = 12_000;

export interface LinkFiles {
  list(): ReadonlyArray<{ readonly path: string; readonly content: string }>;
  read(path: string): string | null;
  write(path: string, content: string): void;
  readonly privatePaths: readonly string[];
  /** After a save: is the problem in this file gone? null when the app cannot tell. */
  verify?(path: string): boolean | null;
}

export interface LinkProvider {
  /** Shown under the title: what is running in it ("npm run dev"). */
  readonly place?: string;
  /** Replaces the generic reading of the visible content. */
  read?(): string;
  readonly suggestions?: { readonly fr: readonly string[]; readonly en: readonly string[] };
  readonly files?: LinkFiles;
}

const providerStacks = new Map<string, LinkProvider[]>();

function sanitizeProviderRead(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const cleaned = redactSecrets(stripInvisibleChars(raw));
  const safe = cleaned.replace(/\r\n?/g, "\n").split("\n").map((line) => neutralizeInlineDelimiters(line)).join("\n").trim();
  return safe.length > MAX_PROVIDER_READ_CHARS ? `${safe.slice(0, MAX_PROVIDER_READ_CHARS - 1)}…` : safe;
}

/** Wraps a provider getter so `place` is single-line/safe and `read()` cannot throw or leak secrets. */
export function wrapLinkProvider(getCurrent: () => LinkProvider): LinkProvider {
  return {
    get place() {
      const normalized = normalizePlace(getCurrent().place);
      return normalized || undefined;
    },
    get suggestions() { return getCurrent().suggestions; },
    get files() { return getCurrent().files; },
    read: () => {
      try {
        return sanitizeProviderRead(getCurrent().read?.());
      } catch {
        return "";
      }
    },
  };
}

export function providerOf(id: string | null): LinkProvider | undefined {
  if (!id) return undefined;
  const stack = providerStacks.get(id);
  return stack && stack.length ? stack[stack.length - 1] : undefined;
}

/** Registers a provider for the window's lifetime; the latest props are always used. */
export function useLinkProvider(id: string, provider: LinkProvider): void {
  const latest = useRef(provider);
  latest.current = provider;
  useEffect(() => {
    const live = wrapLinkProvider(() => latest.current);
    const stack = providerStacks.get(id) ?? [];
    stack.push(live);
    providerStacks.set(id, stack);
    return () => {
      const cur = providerStacks.get(id);
      if (!cur) return;
      const idx = cur.lastIndexOf(live);
      if (idx >= 0) cur.splice(idx, 1);
      if (!cur.length) providerStacks.delete(id);
    };
  }, [id]);
}
