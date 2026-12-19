/**
 * The files of the fictional `portfolio-site` project the Terminal is serving.
 * The simulated dev server reads them: an error is printed only while the code is
 * really broken, so a patch that fixes the file makes the error disappear, and one
 * that does not, does not. Everything stays in memory, in this tab.
 */
import { isPrivateLinkPath } from "../link/windowPrivacy";

export interface ProjectFile { readonly path: string; readonly content: string }

const LUMEN_MD = `---
title: "Lumen — refonte de l'app de méditation"
date: hier
cover: /lumen-cover.webp
tags: [ux, mobile, étude de cas]
---

Lumen voulait une app plus calme. J'ai repensé l'accueil,
simplifié la navigation et réduit l'onboarding de 6 à 2 écrans.
`;

const CONTACT_TS = `import type { APIRoute } from "astro";
import nodemailer from "nodemailer";

export const POST: APIRoute = async ({ request }) => {
  const data = await request.formData();
  const email = String(data.get("email") ?? "");
  const message = String(data.get("message") ?? "");
  if (!email || !message) {
    return new Response(JSON.stringify({ ok: false, error: "missing_fields" }), { status: 400 });
  }

  const transport = nodemailer.createTransport({ host: import.meta.env.SMTP_HOST, port: 587 });
  await transport.sendMail({ to: "contact@portfolio.example", from: email, text: message });
  return new Response(JSON.stringify({ ok: true }), { status: 200 });
};
`;

const ENV_EXAMPLE = `# Copie ce fichier en .env et remplis les valeurs
SMTP_HOST=smtp.example.com
SMTP_USER=
SMTP_PASS=
`;

const INITIAL: readonly ProjectFile[] = [
  { path: "src/content/lumen.md", content: LUMEN_MD },
  { path: "src/pages/api/contact.ts", content: CONTACT_TS },
  { path: ".env.example", content: ENV_EXAMPLE },
];

/** Files Forma never reads (secrets). `.env.*` variants are also blocked by `isPrivateLinkPath`. */
export const PRIVATE_FILES: readonly string[] = [".env"];

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,6})?)?(?:Z|([+-])(\d{2}):?(\d{2}))?)?$/;

function normalizeKey(raw: string): string {
  return raw.trim().replace(/^['"`]|['"`]$/g, "").replace(/\\/g, "/").replace(/^(?:\.\/)+/, "");
}

let files = new Map(INITIAL.map((f) => [f.path, f.content]));
const listeners = new Set<(path: string) => void>();

export function listFiles(): ProjectFile[] {
  return [...files]
    .filter(([path]) => !isPrivateLinkPath(path, PRIVATE_FILES))
    .map(([path, content]) => ({ path, content }));
}

export function readFile(path: string): string | null {
  const clean = normalizeKey(path);
  if (!clean || isPrivateLinkPath(path, PRIVATE_FILES) || isPrivateLinkPath(clean, PRIVATE_FILES)) return null;
  return files.get(clean) ?? null;
}

export function writeFile(path: string, content: string): void {
  const clean = normalizeKey(path);
  if (!clean || !files.has(clean) || isPrivateLinkPath(path, PRIVATE_FILES) || isPrivateLinkPath(clean, PRIVATE_FILES)) return;
  files.set(clean, content);
  for (const fn of listeners) fn(clean);
}

export function onFileChange(fn: (path: string) => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }

/** Back to the original broken project (tests, or a fresh Terminal). */
export function resetProject(): void { files = new Map(INITIAL.map((f) => [f.path, f.content])); }

function escapeRe(s: string): string { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

/** What the dev server checks, exactly like Astro and Node would fail at runtime. */
export const SERVER_CHECKS = {
  /** Astro's content schema wants a real ISO calendar date in the frontmatter. */
  lumenDate(): boolean {
    const md = (readFile("src/content/lumen.md") ?? "").replace(/\r\n?/g, "\n");
    const front = /^---\n([\s\S]*?)\n---/.exec(md)?.[1] ?? "";
    const value = /^date:\s*["']?([^"'\n]*)["']?\s*$/m.exec(front)?.[1]?.trim() ?? "";
    const m = ISO_DATE_RE.exec(value);
    if (!m) return false;
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
    const cal = new Date(Date.UTC(y, mo - 1, d));
    if (cal.getUTCFullYear() !== y || cal.getUTCMonth() !== mo - 1 || cal.getUTCDate() !== d) return false;
    if (m[4] !== undefined && (Number(m[4]) > 23 || Number(m[5]) > 59 || Number(m[6] ?? 0) > 59)) return false;
    if (m[8] !== undefined && (Number(m[8]) > 23 || Number(m[9]) > 59)) return false;
    return !Number.isNaN(Date.parse(value.replace(" ", "T")));
  },
  /** Without SMTP_HOST, nodemailer throws: the route must answer cleanly before creating the transport. */
  contactGuard(): boolean {
    const ts = (readFile("src/pages/api/contact.ts") ?? "").replace(/\r\n?/g, "\n");
    const at = ts.indexOf("createTransport");
    if (at < 0) return false;
    const before = ts.slice(0, at);
    const exprs = new Set<string>(["import\\.meta\\.env\\.SMTP_HOST", "process\\.env\\.SMTP_HOST"]);
    const assigned = /(?:const|let|var)\s+(\w+)\s*=\s*(?:String\(\s*)?(?:import\.meta|process)\.env\.SMTP_HOST\b/g;
    for (const hit of before.matchAll(assigned)) if (hit[1]) exprs.add(escapeRe(hit[1]));
    const destruct = /(?:const|let|var)\s*\{[^}]*\bSMTP_HOST(?:\s*:\s*(\w+))?[^}]*\}\s*=\s*(?:import\.meta|process)\.env\b/g;
    for (const hit of before.matchAll(destruct)) exprs.add(escapeRe(hit[1] ?? "SMTP_HOST"));
    const nameGroup = [...exprs].join("|");
    const negCond = `!(?:Boolean\\(\\s*)?(?:${nameGroup})(?:\\?\\.trim\\(\\)|\\.trim\\(\\))?\\s*\\)?|(?:${nameGroup})\\s*===?\\s*(?:undefined|null|["']["'])`;
    const negIf = new RegExp(`if\\s*\\(\\s*(?:${negCond})\\s*(?:\\|\\|[^)]*)?\\)\\s*(?:\\{[^}]*return\\s+(?:new\\s+Response|Response\\.json)|return\\s+(?:new\\s+Response|Response\\.json))`);
    if (negIf.test(before)) return true;
    const posIf = new RegExp(`if\\s*\\(\\s*(?:Boolean\\(\\s*)?(?:${nameGroup})(?:\\?\\.trim\\(\\)|\\.trim\\(\\))?\\s*\\)?\\s*\\)\\s*\\{[\\s\\S]*?createTransport`);
    const elseAfter = /\belse\b[\s\S]*?return\s+(?:new\s+Response|Response\.json)\s*\(/;
    return posIf.test(ts) && elseAfter.test(ts.slice(at));
  },
};
