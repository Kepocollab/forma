/**
 * The files of the fictional `portfolio-site` project the Terminal is serving.
 * The simulated dev server reads them: an error is printed only while the code is
 * really broken, so a patch that fixes the file makes the error disappear, and one
 * that does not, does not. Everything stays in memory, in this tab.
 */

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

/** Files Forma never reads (secrets). */
export const PRIVATE_FILES: readonly string[] = [".env"];

let files = new Map(INITIAL.map((f) => [f.path, f.content]));
const listeners = new Set<(path: string) => void>();

export function listFiles(): ProjectFile[] { return [...files].map(([path, content]) => ({ path, content })); }
export function readFile(path: string): string | null { return files.get(path) ?? null; }
export function writeFile(path: string, content: string): void {
  if (!files.has(path) || PRIVATE_FILES.includes(path)) return;
  files.set(path, content);
  for (const fn of listeners) fn(path);
}
export function onFileChange(fn: (path: string) => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
/** Back to the original broken project (tests, or a fresh Terminal). */
export function resetProject(): void { files = new Map(INITIAL.map((f) => [f.path, f.content])); }

/** What the dev server checks, exactly like Astro and Node would fail at runtime. */
export const SERVER_CHECKS = {
  /** Astro's content schema wants a real date in the frontmatter. */
  lumenDate(): boolean {
    const md = readFile("src/content/lumen.md") ?? "";
    const front = /^---\n([\s\S]*?)\n---/.exec(md)?.[1] ?? "";
    const value = /^date:\s*["']?([^"'\n]*)["']?\s*$/m.exec(front)?.[1]?.trim() ?? "";
    return /^\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+Z?)?$/.test(value) && !Number.isNaN(Date.parse(value));
  },
  /** Without SMTP_HOST, nodemailer throws: the route must answer cleanly before creating the transport. */
  contactGuard(): boolean {
    const ts = readFile("src/pages/api/contact.ts") ?? "";
    const at = ts.indexOf("createTransport");
    if (at < 0) return true;
    const before = ts.slice(0, at);
    const hostVar = /(?:const|let)\s+(\w+)\s*=\s*import\.meta\.env\.SMTP_HOST\b/.exec(before)?.[1];
    const names = ["import\\.meta\\.env\\.SMTP_HOST", ...(hostVar ? [hostVar] : [])].join("|");
    return new RegExp(`if\\s*\\(\\s*!\\s*(?:${names})\\s*\\)[\\s\\S]{0,240}?return\\s+new\\s+Response`).test(before);
  },
};
