/**
 * What a real dev server prints while it runs: here `npm run dev` on the fictional
 * `portfolio-site` (Astro), the same project as the demo Git connector.
 * Errors come from the project files themselves (`projectFs`): fix the file and the
 * error stops; break it again and it comes back. In real life Forma would read the
 * process' own output (stdout/stderr) instead of this script.
 */
import type { LogLevel } from "@/logs/logSources";
import { isPrivateLinkPath, redactSecrets } from "../link/windowPrivacy";
import { listFiles, onFileChange, PRIVATE_FILES, readFile } from "./projectFs";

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
export const TERMINAL_CWD = "~/projects/portfolio-site";
export const TERMINAL_PROJECT = "portfolio-site";
export const MAX_LINE_CHARS = 2000;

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

const START_EN: readonly Row[] = [
  ["info", "watch", "watching for file changes…"],
  ["ok", "200", "/ 38ms"],
  ["ok", "200", "/_astro/index.Bf3k2.css 3ms"],
  ["ok", "200", "/projects/lumen 44ms"],
  ["ok", "200", "/api/health 4ms"],
];
const START_FR: readonly Row[] = [
  ["info", "watch", "surveillance des fichiers active…"],
  ["ok", "200", "/ 38ms"],
  ["ok", "200", "/_astro/index.Bf3k2.css 3ms"],
  ["ok", "200", "/projets/lumen 44ms"],
  ["ok", "200", "/api/health 4ms"],
];
const LOOP_EN: readonly Row[] = [
  ["ok", "200", "/ 34ms"],
  ["ok", "200", "/projects/lumen 41ms"],
  ["ok", "200", "/contact 27ms"],
  ["ok", "200", "/api/health 3ms"],
  ["info", "vite", "hmr update /src/styles/grid.css"],
  ["ok", "200", "/projects 39ms"],
];
const LOOP_FR: readonly Row[] = [
  ["ok", "200", "/ 34ms"],
  ["ok", "200", "/projets/lumen 41ms"],
  ["ok", "200", "/contact 27ms"],
  ["ok", "200", "/api/health 3ms"],
  ["info", "vite", "hmr update /src/styles/grid.css"],
  ["ok", "200", "/projets 39ms"],
];

let seq = 0;
function toLine([level, tag, text, more]: Row, at: number): TermLine {
  seq += 1;
  return { id: `term-${seq}`, at, level, tag, text, ...(more ? { more } : {}) };
}

/** The lines already on screen when the window opens, ending a little before `now`. */
export function bootLines(now = Date.now(), lang: "fr" | "en" = "en"): TermLine[] {
  const rows = lang === "fr" ? START_FR : START_EN;
  return rows.map((row, i) => toLine(row, now - (rows.length - i) * 3_000));
}

/** After a save: Vite reloads and serves the updated route cleanly. */
function reloadRows(path: string, lang: "fr" | "en"): Row[] {
  return [["info", "vite", `hmr update /${path}`], ["ok", "200", lang === "fr" ? `rechargé ${path} 18ms` : `reloaded ${path} 18ms`]];
}

/** Prints steady simulated dev-server traffic, plus a reload on every save. */
export function runTerminal(onLine: (line: TermLine) => void, lang: "fr" | "en" = "en"): () => void {
  type TimerId = ReturnType<typeof globalThis.setTimeout>;
  const loop = lang === "fr" ? LOOP_FR : LOOP_EN;
  let i = 0, timer: TimerId | undefined, stopped = false;
  const kids = new Set<TimerId>();
  const emit = (rows: readonly Row[], gap: number) => rows.forEach((row, k) => {
    const id: TimerId = globalThis.setTimeout(() => { kids.delete(id); if (!stopped) onLine(toLine(row, Date.now())); }, k * gap);
    kids.add(id);
  });
  const next = () => {
    if (stopped) return;
    const row = loop[i % loop.length];
    if (row) emit([row], 0);
    i += 1;
    timer = globalThis.setTimeout(next, 2400 + Math.random() * 2400);
  };
  timer = globalThis.setTimeout(next, 2200);
  const off = onFileChange((path) => emit(reloadRows(path, lang), 260));
  return () => { stopped = true; if (timer !== undefined) globalThis.clearTimeout(timer); kids.forEach((id) => globalThis.clearTimeout(id)); kids.clear(); off(); };
}

/** "18:02:14" — the stamp a dev server prints, seconds included. */
export function clockOf(at: number, lang: "fr" | "en" = "en"): string {
  return new Date(at).toLocaleTimeString(lang === "fr" ? "fr-FR" : "en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
}

export const TERMINAL_READ_MAX_CHARS = 4600;
const ERROR_TEXT_RE = /error|exception|traceback|panic|failed|ENOENT|TypeError|SyntaxError/i;
const ERROR_START_RE = /^(?:error|exception|traceback|panic|syntaxerror|typeerror|referenceerror|keyerror|valueerror|enoent|eaddrinuse)\b/i;
const STACK_FRAME_RE = /^\s*(?:at\s+\S|File\s+"[^"]+",\s+line\s+\d+|-->\s+\S+:\d+|\|\s*[\^~])/;
const KNOWN_CMD_RE = /^(?:help|clear|ls|cat|pwd|echo|npm|node|git|cargo|python3?|grep|rg|curl|tsc|vitest|pytest|yarn|pnpm|bun)\b/i;
const clipLine = (s: string): string => (s.length > MAX_LINE_CHARS ? `${s.slice(0, MAX_LINE_CHARS - 1)}…` : s);

/** Masks API keys, Bearer/Basic headers, JWTs, PEM blocks, DSNs, AWS/GitHub/Monid tokens, and 40+ hex secrets. */
export const redactTerminalText = (text: string): string => redactSecrets(text);

/** Classifies arbitrary output or pasted stack-trace lines into error vs info levels. */
export const classifyTerminalLevel = (text: string, inErrorBlock = false): LogLevel =>
  ERROR_TEXT_RE.test(text) || (inErrorBlock && STACK_FRAME_RE.test(text)) ? "err" : "info";

/** Splits pasted multi-line terminal output or stack traces into individual `.ft-ln` rows. */
export function linesFromRawOutput(raw: string, now = Date.now()): TermLine[] {
  const parts = raw.replace(/\r\n?/g, "\n").split("\n").filter((s) => s.trim().length > 0).map(clipLine);
  const hasErr = ERROR_TEXT_RE.test(raw);
  return parts.map((line) => toLine([classifyTerminalLevel(line, hasErr), "", line], now));
}

export interface TerminalExecResult { readonly lines: TermLine[]; readonly clear?: boolean; readonly restartDev?: boolean; readonly commandLabel?: string; }

/** Executes built-in shell helpers or records any arbitrary command / pasted log output. */
export function executeTerminalInput(raw: string, opts?: { cwd?: string; now?: number; lang?: "fr" | "en" }): TerminalExecResult {
  const now = opts?.now ?? Date.now(), cwd = opts?.cwd ?? TERMINAL_CWD, lang = opts?.lang ?? "en";
  if (/[\r\n]/.test(raw)) return { lines: linesFromRawOutput(raw, now) };
  const trimmed = raw.trim();
  if (!trimmed) return { lines: [] };
  if (trimmed === "clear") return { lines: [], clear: true };
  if (!KNOWN_CMD_RE.test(trimmed) && (ERROR_START_RE.test(trimmed) || STACK_FRAME_RE.test(trimmed))) return { lines: [toLine(["err", "", clipLine(trimmed)], now)] };
  const cmdLine = toLine(["info", "$", clipLine(trimmed)], now);
  const [cmd = "", ...rest] = trimmed.split(/\s+/), arg = trimmed.slice(cmd.length).trim();
  if (cmd === "help") return { lines: [cmdLine, toLine(["info", "", "help · clear · ls · cat <file> · pwd · echo <text> · npm run dev · paste any log"], now)], commandLabel: "help" };
  if (cmd === "pwd") return { lines: [cmdLine, toLine(["info", "", cwd], now)], commandLabel: "pwd" };
  if (cmd === "ls") return { lines: [cmdLine, ...listFiles().map((f) => toLine(["info", "", f.path], now))], commandLabel: trimmed };
  if (cmd === "echo") return { lines: [cmdLine, toLine([classifyTerminalLevel(arg), "", clipLine(arg)], now)], commandLabel: "echo" };
  if (cmd === "cat") {
    if (!arg) return { lines: [cmdLine, toLine(["err", "", "cat: missing file operand"], now)], commandLabel: "cat" };
    const clean = arg.replace(/^['"`]|['"`]$/g, "").replace(/\\/g, "/").replace(/^(?:\.\/)+/, "");
    if (isPrivateLinkPath(clean, PRIVATE_FILES)) return { lines: [cmdLine, toLine(["err", "", `cat: ${clean}: permission denied (private file)`], now)], commandLabel: trimmed };
    const found = readFile(clean) ?? listFiles().find((f) => f.path.endsWith(`/${clean}`))?.content ?? null;
    if (found === null) return { lines: [cmdLine, toLine(["err", "", `cat: ${clean}: No such file or directory`], now)], commandLabel: trimmed };
    return { lines: [cmdLine, ...found.replace(/\n$/, "").split("\n").map((line) => toLine(["info", "", clipLine(line)], now))], commandLabel: trimmed };
  }
  if (trimmed === TERMINAL_COMMAND || (cmd === "npm" && rest[0] === "run" && rest[1] === "dev")) return { lines: [cmdLine, ...bootLines(now, lang)], restartDev: true, commandLabel: TERMINAL_COMMAND };
  return { lines: [cmdLine], commandLabel: trimmed.slice(0, 40) };
}

/** Formats the live terminal buffer (up to 120 lines) for Trait, keeping the latest tail redacted. */
export function formatTerminalRead(lines: readonly TermLine[], opts?: { banner?: readonly string[]; cwd?: string; command?: string; maxChars?: number; lang?: "fr" | "en" }): string {
  const maxChars = opts?.maxChars ?? TERMINAL_READ_MAX_CHARS, lang = opts?.lang ?? "en";
  if (maxChars <= 0) return "";
  const out: string[] = [`${opts?.cwd ?? TERMINAL_CWD} $ ${opts?.command ?? TERMINAL_COMMAND}`];
  for (const b of opts?.banner ?? []) if (b.trim()) out.push(b);
  for (const l of lines.slice(-120)) {
    out.push(l.tag === "$" ? `$ ${l.text}` : l.tag ? `${clockOf(l.at, lang)} ${l.tag} ${l.text}` : l.text);
    for (const m of l.more ?? []) out.push(`  ${m}`);
  }
  const redacted = redactTerminalText(out.join("\n"));
  if (redacted.length <= maxChars) return redacted;
  if (maxChars < 2) return "…";
  const tail = redacted.slice(-(maxChars - 2)), nl = tail.indexOf("\n");
  return `…\n${nl >= 0 && nl < 160 ? tail.slice(nl + 1) : tail}`;
}
