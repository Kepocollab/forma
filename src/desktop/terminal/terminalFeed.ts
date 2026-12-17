/**
 * What a real dev server prints while it runs: here `npm run dev` on the fictional
 * `portfolio-site` (Astro), the same project as the demo Git connector.
 * Errors come from the project files themselves (`projectFs`): fix the file and the
 * error stops; break it again and it comes back. In real life Forma would read the
 * process' own output (stdout/stderr) instead of this script.
 */
import type { LogLevel } from "@/logs/logSources";
import { onFileChange, readFile, SERVER_CHECKS } from "./projectFs";

export interface TermLine {
  readonly id: string;
  readonly at: number;
  readonly level: LogLevel;
  readonly tag: string;
  readonly text: string;
  /** Indented lines printed under an error (hint, file:line). */
  readonly more?: readonly string[];
}

type Row = readonly [level: LogLevel, tag: string, text: string, more?: readonly string[]];

export const TERMINAL_COMMAND = "npm run dev";
export const TERMINAL_CWD = "~/projets/portfolio-site";
export const TERMINAL_PROJECT = "portfolio-site";

export const BANNER: readonly string[] = [
  "> portfolio-site@0.4.2 dev",
  "> astro dev",
  "",
  " astro  v5.3.0 ready in 612 ms",
  "",
  "┃ Local    http://localhost:4321/",
  "┃ Network  use --host to expose",
  "",
];

/** 1-based line and column of the first match, as Node prints them. */
function where(path: string, needle: RegExp): string {
  const lines = (readFile(path) ?? "").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = needle.exec(lines[i] ?? "");
    if (m) return `${path}:${i + 1}:${m.index + 1}`;
  }
  return path;
}

function lumenRows(): Row[] {
  if (SERVER_CHECKS.lumenDate()) return [["ok", "200", "/projets/lumen 58ms"]];
  const md = readFile("src/content/lumen.md") ?? "";
  const value = /^date:\s*(.*)$/m.exec(md)?.[1]?.trim() || "(vide)";
  return [["err", "ERROR", `[content] lumen.md : la date du frontmatter n'est pas valide (${value})`,
    ["Astuce : utilise une date ISO, par ex. 2026-12-14", `Fichier : ${where("src/content/lumen.md", /(?<=^date:\s*)\S/)}`]]];
}

function contactRows(): Row[] {
  if (SERVER_CHECKS.contactGuard()) return [["warn", "503", "POST /api/contact 4ms (SMTP non configuré)"]];
  return [["err", "ERROR", "POST /api/contact → 500 : Error: getaddrinfo ENOTFOUND undefined (SMTP_HOST manquant)",
    [`at createTransport (${where("src/pages/api/contact.ts", /SMTP_HOST/)})`, "Astuce : SMTP_HOST n'est pas défini dans .env"]]];
}

const START: readonly Row[] = [
  ["info", "watch", "watching for file changes…"],
  ["ok", "200", "/ 41ms"],
  ["ok", "200", "/_astro/index.Bf3k2.css 3ms"],
  ["warn", "WARN", "[astro:assets] lumen-cover.webp pèse 2,4 Mo, pense à la réduire"],
  ["warn", "404", "/favicon-32.png 2ms"],
];

/** The loop the server keeps printing while someone browses the site. */
const LOOP: ReadonlyArray<() => Row[]> = [
  () => [["ok", "200", "/ 37ms"]],
  lumenRows,
  () => [["ok", "200", "/contact 29ms"]],
  contactRows,
  () => [["warn", "WARN", "[vite] import circulaire : Grid.astro → Card.astro → Grid.astro"]],
  () => [["info", "vite", "hmr update /src/styles/grid.css"]],
  () => [["ok", "200", "/projets 52ms"]],
  lumenRows,
  () => [["warn", "404", "/projets/mode-sombre 6ms"]],
  () => [["ok", "200", "/ 33ms"]],
  contactRows,
];

let seq = 0;
function toLine([level, tag, text, more]: Row, at: number): TermLine {
  seq += 1;
  return { id: `term-${seq}`, at, level, tag, text, ...(more ? { more } : {}) };
}

/** The lines already on screen when the window opens, ending a little before `now`. */
export function bootLines(now = Date.now()): TermLine[] {
  const rows = [...START, ...lumenRows(), ...contactRows()];
  return rows.map((row, i) => toLine(row, now - (rows.length - i) * 3_000));
}

/** After a save: Vite reloads, then the page is served again — with or without the error. */
function reloadRows(path: string): Row[] {
  const rows: Row[] = [["info", "vite", `hmr update /${path}`], ["info", "vite", `page reload ${path}`]];
  if (path.endsWith("lumen.md")) rows.push(...lumenRows());
  if (path.endsWith("contact.ts")) rows.push(...contactRows());
  return rows;
}

/** Prints the loop forever, one line every 1.6 to 4 s, plus a reload on every save. */
export function runTerminal(onLine: (line: TermLine) => void): () => void {
  let i = 0, timer = 0, stopped = false;
  const emit = (rows: Row[], gap: number) => rows.forEach((row, k) => window.setTimeout(() => { if (!stopped) onLine(toLine(row, Date.now())); }, k * gap));
  const next = () => {
    if (stopped) return;
    const make = LOOP[i % LOOP.length];
    if (make) emit(make(), 120);
    i += 1;
    timer = window.setTimeout(next, 1600 + Math.random() * 2400);
  };
  timer = window.setTimeout(next, 1800);
  const off = onFileChange((path) => emit(reloadRows(path), 260));
  return () => { stopped = true; window.clearTimeout(timer); off(); };
}

/** "18:02:14" — the stamp a dev server prints, seconds included. */
export function clockOf(at: number): string {
  return new Date(at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

