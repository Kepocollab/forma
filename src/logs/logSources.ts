/**
 * Every log Forma can read, as one ordered stream of lines.
 * - git / github: the simulated demo connectors (fictional data, read only, shown only once linked);
 * - forma: this browser's own activity (saved spaces, live generations), never sent anywhere.
 */
import { readLocalWorkspaceMirror } from "@/engine/workspaceStore";
import { runSignals } from "@/hooks/runSignals";
import type { ConnectorId } from "@/connectors/demo/links";

export type LogSourceId = "git" | "github" | "forma";
export type LogLevel = "info" | "ok" | "warn" | "err";
export type LogLang = "fr" | "en";

export interface LogLine {
  readonly id: string;
  readonly at: number;
  readonly source: LogSourceId;
  readonly level: LogLevel;
  /** Short mono tag: a commit hash, a PR number, a level word. */
  readonly tag: string;
  readonly text: string;
  /** Shown when the line is opened. */
  readonly detail?: string;
}

export const LOG_SOURCE_IDS: readonly LogSourceId[] = ["git", "github", "forma"];
export const LOG_SOURCE_LABEL: Record<LogSourceId, string> = { git: "Git", github: "GitHub", forma: "Forma" };
/** The connector a source needs before it can be read; Forma's own activity needs none. */
export const LOG_SOURCE_CONNECTOR: Record<LogSourceId, ConnectorId | null> = { git: "git", github: "github", forma: null };

const DAY = 86_400_000;
/** A moment `days` before `now`, at a fixed local hour, so demo stamps stay plausible every day. */
function ago(now: number, days: number, hh: number, mm: number): number {
  const d = new Date(now - days * DAY);
  d.setHours(hh, mm, 0, 0);
  return Math.min(d.getTime(), now - 60_000);
}

type Row = readonly [days: number, hh: number, mm: number, level: LogLevel, tag: string, text: string, detail?: string];

// Same facts as `connectors/demo/git.ts`, laid out as a timeline.
const GIT_ROWS: readonly Row[] = [
  [12, 9, 41, "info", "b2e04f1", "feat: début du mode sombre", "Branche feature/mode-sombre, sans commit depuis 12 jours."],
  [6, 16, 40, "ok", "c19b7d4", "feat: page contact", "feature/etude-lumen · 1 fichier ajouté : src/pages/contact.astro"],
  [5, 18, 12, "warn", "stash@{0}", "wip: mode sombre mis de côté", "1 entrée dans le stash, jamais réappliquée."],
  [3, 11, 5, "ok", "3fe8a50", "chore: mise à jour d'Astro", "package.json, package-lock.json"],
  [1, 14, 22, "ok", "7d02b11", "fix: marges mobiles de la grille projets", "src/styles/grid.css"],
  [1, 17, 48, "ok", "a41c9e2", "feat: étude de cas Lumen — première version", "src/content/lumen.md, src/pages/index.astro"],
  [0, 9, 12, "warn", "status", "2 fichiers modifiés non commités", "src/pages/index.astro\nsrc/content/lumen.md"],
  [0, 9, 12, "info", "status", "non suivi : public/lumen-cover.webp"],
  [0, 9, 13, "info", "branch", "feature/etude-lumen · 2 commits en avance sur origin, 0 en retard"],
];

// Same facts as `connectors/demo/github.ts`.
const GITHUB_ROWS: readonly Row[] = [
  [4, 10, 2, "info", "#22", "issue ouverte · portfolio-site « Images lentes sur mobile »"],
  [3, 15, 30, "warn", "#61", "review demandée · design-tokens « Couleurs d'alerte AA »", "Demandée par @sam-k (exemple) il y a 3 jours."],
  [3, 8, 14, "err", "CI", "budget-cli · main en échec · csv::parses_french_amounts", "Le test échoue depuis le 12/12 : les montants avec espace insécable cassent l'import (issue #9)."],
  [2, 19, 6, "warn", "#9", "issue assignée · budget-cli « Espace insécable dans l'import »"],
  [1, 18, 2, "info", "#15", "PR brouillon · portfolio-site « Mode sombre »"],
  [0, 8, 55, "warn", "#14", "PR ouverte · portfolio-site « Ajout étude de cas Lumen » · 2 commentaires à traiter"],
];

function fromRows(source: LogSourceId, rows: readonly Row[], now: number): LogLine[] {
  return rows.map(([days, hh, mm, level, tag, text, detail], i) => ({
    id: `${source}-${i}`, at: ago(now, days, hh, mm), source, level, tag, text, ...(detail ? { detail } : {}),
  }));
}

const FORMA_TEXT = {
  fr: { saved: (t: string, n: number) => `espace « ${t} » enregistré${n > 0 ? ` · ${n} modification${n > 1 ? "s" : ""}` : ""}`, locked: "verrouillé", cut: (t: string) => `génération interrompue · « ${t} »` },
  en: { saved: (t: string, n: number) => `space “${t}” saved${n > 0 ? ` · ${n} change${n > 1 ? "s" : ""}` : ""}`, locked: "locked", cut: (t: string) => `generation interrupted · “${t}”` },
};

/** Forma's own activity in this browser: the saved spaces, newest twelve at most. */
function formaLines(lang: LogLang): LogLine[] {
  const t = FORMA_TEXT[lang];
  return readLocalWorkspaceMirror().slice(0, 12).map((ws) => ({
    id: `forma-ws-${ws.id}`,
    at: ws.updatedAt,
    source: "forma",
    level: ws.run ? "warn" : "info",
    tag: ws.run ? "run" : "save",
    text: ws.run ? t.cut(ws.title) : t.saved(ws.title, ws.patchCount),
    ...(ws.status === "locked" ? { detail: t.locked } : {}),
  }));
}

/** The lines of the sources that can be read right now, oldest first. */
export function readLogLines(sources: readonly LogSourceId[], readable: (id: LogSourceId) => boolean, lang: LogLang, now = Date.now()): LogLine[] {
  const out: LogLine[] = [];
  for (const id of sources) {
    if (!readable(id)) continue;
    if (id === "git") out.push(...fromRows("git", GIT_ROWS, now));
    else if (id === "github") out.push(...fromRows("github", GITHUB_ROWS, now));
    else out.push(...formaLines(lang));
  }
  return out.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}

const RUN_TEXT = {
  fr: { chunk: (t: string, n: number) => `génération en cours · « ${t} » · ${n} fragment${n > 1 ? "s" : ""}`, done: (t: string) => `génération terminée · « ${t} »`, error: (t: string) => `génération en erreur · « ${t} »`, stopped: (t: string) => `génération arrêtée · « ${t} »`, untitled: "espace" },
  en: { chunk: (t: string, n: number) => `generating · “${t}” · ${n} chunk${n > 1 ? "s" : ""}`, done: (t: string) => `generation done · “${t}”`, error: (t: string) => `generation failed · “${t}”`, stopped: (t: string) => `generation stopped · “${t}”`, untitled: "space" },
};

/** Live Forma lines from real generation runs. One line per run, updated in place. */
export function subscribeFormaRuns(lang: LogLang, onLine: (line: LogLine) => void): () => void {
  const t = RUN_TEXT[lang];
  const counts = new Map<string, { n: number; run: number }>();
  let runs = 0;
  const titleOf = (id: string) => readLocalWorkspaceMirror().find((ws) => ws.id === id)?.title ?? t.untitled;
  return runSignals.subscribe((signal) => {
    const prev = counts.get(signal.workspaceId);
    if (signal.type === "chunk") {
      const entry = prev ?? { n: 0, run: ++runs };
      entry.n += 1; counts.set(signal.workspaceId, entry);
      onLine({ id: `forma-run-${signal.workspaceId}-${entry.run}`, at: Date.now(), source: "forma", level: "info", tag: "run", text: t.chunk(titleOf(signal.workspaceId), entry.n) });
      return;
    }
    const run = prev?.run ?? ++runs;
    counts.delete(signal.workspaceId);
    const level: LogLevel = signal.phase === "done" ? "ok" : signal.phase === "error" ? "err" : "warn";
    onLine({ id: `forma-run-${signal.workspaceId}-${run}`, at: Date.now(), source: "forma", level, tag: "run", text: t[signal.phase](titleOf(signal.workspaceId)) });
  });
}

/** "14:32", "hier 17:48", "12 déc. 10:02". */
export function stampOf(at: number, lang: LogLang, now = Date.now()): string {
  const d = new Date(at), today = new Date(now);
  const hm = d.toLocaleTimeString(lang === "fr" ? "fr-FR" : "en-GB", { hour: "2-digit", minute: "2-digit" });
  const dayDiff = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / DAY);
  if (dayDiff <= 0) return hm;
  if (dayDiff === 1) return `${lang === "fr" ? "hier" : "yest."} ${hm}`;
  const date = d.toLocaleDateString(lang === "fr" ? "fr-FR" : "en-GB", { day: "numeric", month: "short" });
  return `${date} ${hm}`;
}
