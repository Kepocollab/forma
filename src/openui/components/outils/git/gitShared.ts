/* État persisté partagé, données démo & client live lecture seule pour les 5 outils Git. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { StateField } from "@openuidev/react-lang";
import { clearGitBridgeCache } from "@/engine/gitBridgeClient";
import { GIT_REPO_EVENT } from "@/engine/gitDiscoveryClient";
import { emitOutilToast } from "../cadre";
import { loadLastToolState, saveLastToolState } from "../cadre/outilBudgetStore";

export type GitLang = "fr" | "en";

export interface CommitFileItem { readonly id: string; readonly name: string; readonly plus: number; readonly minus: number; readonly staged: boolean; readonly note: string; }
export interface CommitBoxState { readonly commits: number; readonly files: readonly CommitFileItem[]; readonly lastSealed: { readonly title: string; readonly removed: readonly CommitFileItem[] } | null; }
export interface TimeStop { readonly id: string; readonly tick: string; readonly when: string; readonly title: string; readonly files: number; readonly plus: number; readonly minus: number; readonly detail: string; }
export interface BridgePacket { readonly id: string; readonly label: string; }
export interface ConflictChunk { readonly id: string; readonly file: string; readonly mine: string; readonly theirs: string; readonly both: string; readonly choice: "mine" | "theirs" | "both" | null; }
export interface LiveGitResult<T> { readonly live: T | null; readonly loading: boolean; readonly error: string | null; readonly refresh: () => void; }

function toErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message.trim().length > 0) return err.message.trim();
  if (typeof err === "string" && err.trim().length > 0) return err.trim();
  return "Network error";
}

/** Fetches live read-only repository data from the local Git bridge with AbortController cleanup. */
export function useLiveGit<T>(loader: (signal: AbortSignal) => Promise<T | null>): LiveGitResult<T> {
  const [live, setLive] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  useEffect(() => {
    if (typeof window === "undefined") return;
    const ac = new AbortController();
    setLoading(true);
    setError(null);
    loaderRef.current(ac.signal)
      .then((payload) => { if (!ac.signal.aborted) { setLive(payload); setError(null); setLoading(false); } })
      .catch((err: unknown) => { if (!ac.signal.aborted) { setLive(null); setError(toErrorMessage(err)); setLoading(false); } });
    return () => ac.abort();
  }, [tick]);

  const refresh = useCallback(() => {
    clearGitBridgeCache();
    setTick((n) => n + 1);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.addEventListener(GIT_REPO_EVENT, refresh);
    return () => window.removeEventListener(GIT_REPO_EVENT, refresh);
  }, [refresh]);

  return { live, loading, error, refresh };
}

function writeClipboard(text: string): void {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    void navigator.clipboard.writeText(text).catch(() => undefined);
  }
}

/** Copies an exact Git CLI command to the clipboard and shows a calm toast. */
export function copyGitCommand(cmd: string, fr: boolean): void {
  writeClipboard(cmd);
  emitOutilToast(fr ? `Copié : ${cmd}` : `Copied: ${cmd}`);
}

/** Copies a multi-line code snippet without flooding the toast with raw newlines. */
export function copyGitSnippet(text: string, label: string, fr: boolean): void {
  writeClipboard(text);
  emitOutilToast(fr ? `Extrait copié (${label}) — lecture seule` : `Snippet copied (${label}) — read-only`);
}

export function quoteGitPath(value: string): string {
  return /^[A-Za-z0-9_./:-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`;
}

export function quoteGitMsg(value: string): string {
  return `"${value.replace(/["\\`$]/g, "\\$&")}"`;
}

/** Pre-samples SVG path coordinates synchronously outside any rAF callback. */
export function sampleSvgPathPoints(pathEl: SVGPathElement, steps = 32): ReadonlyArray<{ readonly x: number; readonly y: number }> {
  const len = pathEl.getTotalLength();
  const count = Math.max(2, steps);
  return Array.from({ length: count + 1 }, (_, i) => {
    const pt = pathEl.getPointAtLength((len * i) / count);
    return { x: pt.x, y: pt.y };
  });
}

export function parseGitJson<T>(raw: unknown): T | null {
  if (typeof raw !== "string" || !raw.trim().startsWith("{")) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as T) : null;
  } catch {
    return null;
  }
}

/** Shared persisted state hook for Git & GitHub Trait-drawn OpenUI tools. */
export function useGitToolState<T>(
  toolId: string,
  seedKey: string,
  field: Pick<StateField<string>, "value" | "setValue">,
  readOnly: boolean,
  isValid: (v: unknown) => v is T,
  buildFallback: () => T,
  allowDiskRestore: boolean,
): readonly [T, (next: T) => void] {
  const [model, setModel] = useState<T>(() => {
    const fromField = parseGitJson<T>(field.value);
    if (isValid(fromField)) return fromField;
    if (allowDiskRestore) {
      const fromDisk = loadLastToolState<T>(toolId);
      if (isValid(fromDisk)) return fromDisk;
    }
    return buildFallback();
  });

  const lastSeedRef = useRef(seedKey);
  const lastSavedRef = useRef("");

  const commit = useCallback((next: T) => {
    if (readOnly) return;
    setModel(next);
    const serialized = JSON.stringify(next);
    lastSavedRef.current = serialized;
    field.setValue(serialized);
    saveLastToolState(toolId, next);
  }, [field, readOnly, toolId]);

  useEffect(() => {
    if (typeof field.value === "string" && field.value.trim().startsWith("{")) {
      lastSeedRef.current = seedKey;
      if (field.value === lastSavedRef.current) return;
      const parsed = parseGitJson<T>(field.value);
      if (isValid(parsed)) {
        lastSavedRef.current = field.value;
        setModel(parsed);
      }
      return;
    }
    if (seedKey !== lastSeedRef.current) {
      lastSeedRef.current = seedKey;
      setModel(buildFallback());
    }
  }, [field.value, seedKey, isValid, buildFallback]);

  return [model, commit] as const;
}

/** Parses optional AI file specs `"name:+14:-3:staged|work"` or returns default portfolio-site files. */
export function buildDefaultCommitFiles(rawFiles: readonly string[], lang: GitLang): readonly CommitFileItem[] {
  const fr = lang !== "en";
  if (rawFiles.length > 0) {
    return rawFiles.slice(0, 8).map((entry, idx) => {
      const [nameRaw, plusRaw, minusRaw, zone] = entry.split(":").map((s) => s.trim());
      const plus = Math.max(0, Number.parseInt(plusRaw ?? "8", 10) || 8);
      const minus = Math.max(0, Number.parseInt(minusRaw ?? "0", 10) || 0);
      return {
        id: `f-${idx}`,
        name: nameRaw || `file-${idx + 1}.ts`,
        plus,
        minus,
        staged: zone ? zone === "staged" : idx < 2,
        note: fr ? `Modification prête dans ${nameRaw || "ce fichier"}.` : `Pending edit in ${nameRaw || "this file"}.`,
      };
    });
  }
  return [
    { id: "f1", name: "src/pages/index.astro", plus: 14, minus: 3, staged: true, note: fr ? "Ajoute la carte Étude de cas Lumen en haut de l’accueil." : "Adds the Lumen case study card at the top of home." },
    { id: "f2", name: "src/content/lumen.md", plus: 42, minus: 0, staged: true, note: fr ? "Texte complet de l’étude de cas Lumen (3 sections)." : "Full Lumen case study draft (3 sections)." },
    { id: "f3", name: "public/lumen-cover.webp", plus: 1, minus: 0, staged: false, note: fr ? "Nouvelle image de couverture (118 Ko, optimisée)." : "New cover image (118 KB, optimized)." },
    { id: "f4", name: "src/styles/grid.css", plus: 5, minus: 2, staged: false, note: fr ? "Resserre les marges sur petit écran (24 px → 16 px)." : "Tightens mobile grid padding (24 px → 16 px)." },
  ];
}

export function buildDefaultTimeStops(lang: GitLang): readonly TimeStop[] {
  const fr = lang !== "en";
  return [
    { id: "c19b7d4", tick: fr ? "Il y a 6 j" : "6d ago", when: fr ? "Il y a 6 j" : "6d ago", title: fr ? "Page contact en ligne" : "Contact page live", files: 3, plus: 84, minus: 4, detail: fr ? "Formulaire sobre + lien mail direct." : "Clean form + direct mail link." },
    { id: "3fe8a50", tick: fr ? "Il y a 3 j" : "3d ago", when: fr ? "Il y a 3 j" : "3d ago", title: fr ? "Mise à jour du moteur Astro" : "Astro engine update", files: 2, plus: 19, minus: 17, detail: fr ? "Dépendances actualisées, aucun changement visuel." : "Dependencies updated, zero visual change." },
    { id: "7d02b11", tick: fr ? "Hier 15h" : "Yest 15:10", when: fr ? "Hier · 15:10" : "Yesterday · 15:10", title: fr ? "Marges mobiles de la grille" : "Mobile grid margins", files: 1, plus: 11, minus: 6, detail: fr ? "Cartes projets alignées proprement à 390 px." : "Project cards aligned cleanly at 390 px." },
    { id: "a41c9e2", tick: fr ? "Hier 18h" : "Yest 18:42", when: fr ? "Hier · 18:42" : "Yesterday · 18:42", title: fr ? "Étude de cas Lumen — v1" : "Lumen case study — v1", files: 3, plus: 56, minus: 3, detail: fr ? "Récit complet + image de couverture optimisée." : "Full write-up + optimized cover image." },
    { id: "now", tick: fr ? "Maintenant" : "Now", when: fr ? "Maintenant" : "Now", title: fr ? "Brouillon en cours sur ton Mac" : "Current local draft", files: 2, plus: 14, minus: 2, detail: fr ? "Modifications non encore scellées sur index.astro." : "Unsealed edits in index.astro." },
  ];
}

export function buildDefaultConflicts(lang: GitLang): readonly ConflictChunk[] {
  const fr = lang !== "en";
  return [
    {
      id: "c1", file: "src/pages/index.astro · L42",
      mine: fr ? 'title = "Étude de cas · Lumen"' : 'title = "Case study · Lumen"',
      theirs: fr ? 'title = "Projets récents · 2026"' : 'title = "Recent work · 2026"',
      both: fr ? 'title = "Étude de cas · Lumen"\nsubtitle = "Projets récents · 2026"' : 'title = "Case study · Lumen"\nsubtitle = "Recent work · 2026"',
      choice: null,
    },
    {
      id: "c2", file: "src/styles/grid.css · L18",
      mine: "gap: 16px; padding-inline: 14px;",
      theirs: "gap: 20px; padding-inline: 16px;",
      both: "gap: 16px; padding-inline: 16px;",
      choice: null,
    },
  ];
}
