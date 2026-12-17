/**
 * Optional, per window: what an app knows better than its pixels. Without a provider a
 * window is still linkable and readable (its visible content); with one it can say where it
 * runs, give a sharper reading (a terminal's whole output), suggest questions, and expose
 * files the AI may propose patches for. Keyed by the window's `data-link-window` id.
 */
import { useEffect, useRef } from "react";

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

const providers = new Map<string, LinkProvider>();

export function providerOf(id: string | null): LinkProvider | undefined {
  return id ? providers.get(id) : undefined;
}

/** Registers a provider for the window's lifetime; the latest props are always used. */
export function useLinkProvider(id: string, provider: LinkProvider): void {
  const latest = useRef(provider);
  latest.current = provider;
  useEffect(() => {
    const live: LinkProvider = {
      get place() { return latest.current.place; },
      get suggestions() { return latest.current.suggestions; },
      get files() { return latest.current.files; },
      read: () => latest.current.read?.() ?? "",
    };
    providers.set(id, live);
    return () => { if (providers.get(id) === live) providers.delete(id); };
  }, [id]);
}
