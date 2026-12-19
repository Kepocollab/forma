import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkPatch, parsePatches, proseOf } from "../link/aiPatch";
import { listFiles, PRIVATE_FILES, readFile, resetProject, SERVER_CHECKS, writeFile } from "./projectFs";
import {
  executeTerminalInput,
  formatTerminalRead,
  linesFromRawOutput,
  MAX_LINE_CHARS,
  redactTerminalText,
  runTerminal,
} from "./terminalFeed";

const REPLY = `La date de \`lumen.md\` vaut « hier », Astro veut une date ISO.

<<<PATCH src/content/lumen.md
<<<FIND
date: hier
<<<REPLACE
date: 2026-12-14
>>>`;

beforeEach(() => resetProject());
afterEach(() => vi.useRealTimers());

describe("AI patch blocks", () => {
  it("separates the prose from the patch, even mid-stream or with inline mentions", () => {
    expect(proseOf(REPLY)).toBe("La date de `lumen.md` vaut « hier », Astro veut une date ISO.");
    expect(proseOf(REPLY.slice(0, 80))).not.toContain("<<<");
    expect(proseOf("Évite le mot `<<<PATCH` dans le texte. Fin.")).toBe("Évite le mot `<<<PATCH` dans le texte. Fin.");
  });

  it("applies a real patch that makes the server error disappear", () => {
    const [p] = parsePatches(REPLY);
    expect(p).toEqual({ path: "src/content/lumen.md", find: "date: hier", replace: "date: 2026-12-14" });
    expect(SERVER_CHECKS.lumenDate()).toBe(false);
    const check = checkPatch(p!, readFile(p!.path), PRIVATE_FILES);
    expect(check.ok).toBe(true);
    if (!check.ok) return;
    expect(check.diff.filter((d) => d.kind !== "ctx")).toEqual([
      { kind: "del", text: "date: hier", line: 3 }, { kind: "add", text: "date: 2026-12-14", line: 3 },
    ]);
    writeFile(p!.path, check.next);
    expect(SERVER_CHECKS.lumenDate()).toBe(true);
  });

  it("rejects unterminated/truncated patches and cleanly handles empty deletions", () => {
    expect(parsePatches(REPLY.replace(/\n>>>$/, ""))).toEqual([]);
    expect(parsePatches("<<<PATCH src/content/lumen.md\n<<<FIND\ndate: hier\n<<<REPLACE\ndate: 2026-12-14")).toEqual([]);
    const [del] = parsePatches("<<<PATCH src/content/lumen.md\n<<<FIND\ndate: hier\n<<<REPLACE\n>>>");
    expect(del).toEqual({ path: "src/content/lumen.md", find: "date: hier", replace: "" });
    const res = checkPatch(del!, "title: x\ndate: hier\nend: y");
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.next).not.toContain(">>>");
  });

  it("preserves Markdown code fences and trailing >>> text inside patch bodies", () => {
    const raw = [
      "<<<PATCH docs/guide.md",
      "<<<FIND",
      "```ts",
      "const a = 1;",
      "```",
      "<<<REPLACE",
      "```ts",
      "const a = 2;",
      ">>> kept note",
      "```",
      ">>>",
    ].join("\n");
    const [p] = parsePatches(raw);
    expect(p?.find).toBe("```ts\nconst a = 1;\n```");
    expect(p?.replace).toBe("```ts\nconst a = 2;\n>>> kept note\n```");
  });

  it("matches despite lost or partial indentation and keeps CRLF, blank lines, and tight diffs", () => {
    const patch = parsePatches(`<<<PATCH src/pages/api/contact.ts
<<<FIND
const transport = nodemailer.createTransport({ host: import.meta.env.SMTP_HOST, port: 587 });
<<<REPLACE
const host = import.meta.env.SMTP_HOST;
if (!host) {
  return new Response(JSON.stringify({ ok: false, error: "smtp_not_configured" }), { status: 503 });
}
const transport = nodemailer.createTransport({ host, port: 587 });
>>>`)[0]!;
    const check = checkPatch(patch, readFile(patch.path));
    expect(check.ok).toBe(true);
    if (!check.ok) return;
    expect(check.next).toContain("\n  const host = import.meta.env.SMTP_HOST;\n  if (!host) {");
    expect(SERVER_CHECKS.contactGuard()).toBe(false);
    writeFile(patch.path, check.next);
    expect(SERVER_CHECKS.contactGuard()).toBe(true);

    // Partial indent & blank first line with leading newline (start === 0)
    const leadNl = checkPatch({ path: "src/a.ts", find: "\nalpha\nbeta", replace: "\nalpha\ngamma" }, "\nalpha\nbeta\ndelta");
    expect(leadNl.ok).toBe(true);
    if (leadNl.ok) {
      expect(leadNl.diff.filter((d) => d.kind !== "ctx")).toEqual([
        { kind: "del", text: "beta", line: 3 }, { kind: "add", text: "gamma", line: 3 },
      ]);
    }
    const partial = checkPatch({ path: "src/a.ts", find: "alpha\nbeta", replace: "  alpha\n  gamma" }, "    alpha\n    beta\n");
    expect(partial.ok).toBe(true);
    if (partial.ok) expect(partial.next).toBe("    alpha\n    gamma\n");

    // CRLF preservation
    const crlf = checkPatch({ path: "src/a.md", find: "date: hier", replace: "date: 2026-12-14" }, "---\r\ndate: hier\r\n---\r\n");
    expect(crlf.ok).toBe(true);
    if (crlf.ok) expect(crlf.next).toBe("---\r\ndate: 2026-12-14\r\n---\r\n");
  });

  it("refuses missing, ambiguous, no-change, and every normalized .env/private path variant", () => {
    const content = readFile("src/content/lumen.md");
    expect(checkPatch({ path: "src/content/lumen.md", find: "date: demain", replace: "x" }, content)).toEqual({ ok: false, reason: "not_found" });
    expect(checkPatch({ path: "src/content/lumen.md", find: "---", replace: "x" }, content)).toEqual({ ok: false, reason: "ambiguous" });
    expect(checkPatch({ path: "src/content/lumen.md", find: "date: hier", replace: "date: hier" }, content)).toEqual({ ok: false, reason: "no_change" });
    expect(checkPatch({ path: "src/x.ts", find: "a", replace: "b" }, null)).toEqual({ ok: false, reason: "missing_file" });

    for (const p of [".env", "./.env", "././.env", "src/../.env", "sub/.env", ".ENV", ".env/", "src\\.env", ".env.local", ".env.production"]) {
      expect(checkPatch({ path: p, find: "a", replace: "b" }, "a", PRIVATE_FILES)).toEqual({ ok: false, reason: "private" });
      expect(readFile(p)).toBeNull();
      const cat = executeTerminalInput(`cat ${p}`);
      expect(cat.lines.some((l) => l.level === "err" && /permission denied/i.test(l.text))).toBe(true);
    }
    expect(readFile(".env.example")).toContain("SMTP_HOST");
    expect(listFiles().every((f) => f.path !== ".env")).toBe(true);
  });

  it("validates real ISO calendar dates and real SMTP guards honestly", () => {
    const setMd = (date: string, eol = "\n") => writeFile("src/content/lumen.md", `---${eol}date: ${date}${eol}---${eol}`);
    setMd("14/12/2026"); expect(SERVER_CHECKS.lumenDate()).toBe(false);
    setMd("2026-02-31"); expect(SERVER_CHECKS.lumenDate()).toBe(false);
    setMd("2026-02-29"); expect(SERVER_CHECKS.lumenDate()).toBe(false);
    setMd("2024-02-29"); expect(SERVER_CHECKS.lumenDate()).toBe(true);
    setMd("2026-12-14T10:30:00+01:00", "\r\n"); expect(SERVER_CHECKS.lumenDate()).toBe(true);

    const orig = readFile("src/pages/api/contact.ts")!;
    writeFile("src/pages/api/contact.ts", orig.replace(/const transport =[\s\S]*sendMail[^;]+;/, ""));
    expect(SERVER_CHECKS.contactGuard()).toBe(false);

    writeFile("src/pages/api/contact.ts", orig.replace(
      "const transport = nodemailer.createTransport({ host: import.meta.env.SMTP_HOST, port: 587 });",
      "const host = process.env.SMTP_HOST?.trim();\n  if (!host) return Response.json({ ok: false }, { status: 503 });\n  const transport = nodemailer.createTransport({ host, port: 587 });",
    ));
    expect(SERVER_CHECKS.contactGuard()).toBe(true);

    writeFile("src/pages/api/contact.ts", orig.replace(
      "const transport = nodemailer.createTransport({ host: import.meta.env.SMTP_HOST, port: 587 });\n  await transport.sendMail({ to: \"contact@portfolio.example\", from: email, text: message });\n  return new Response(JSON.stringify({ ok: true }), { status: 200 });",
      "const { SMTP_HOST } = import.meta.env;\n  if (SMTP_HOST) {\n    const transport = nodemailer.createTransport({ host: SMTP_HOST, port: 587 });\n    await transport.sendMail({ to: \"contact@portfolio.example\", from: email, text: message });\n    return new Response(JSON.stringify({ ok: true }), { status: 200 });\n  } else {\n    return Response.json({ ok: false }, { status: 503 });\n  }",
    ));
    expect(SERVER_CHECKS.contactGuard()).toBe(true);
  });
});

describe("Terminal feed & DesktopTerminal hardening", () => {
  it("clears child timers on unmount, caps huge lines, keeps command prompts, and redacts extended secrets", () => {
    vi.useFakeTimers();
    const got: string[] = [];
    const stop = runTerminal((l) => got.push(l.text));
    writeFile("src/content/lumen.md", readFile("src/content/lumen.md")!);
    stop();
    const countAfterStop = got.length;
    vi.advanceTimersByTime(10_000);
    expect(got.length).toBe(countAfterStop);

    const huge = linesFromRawOutput("x".repeat(MAX_LINE_CHARS + 500));
    expect(huge[0]?.text.length).toBeLessThanOrEqual(MAX_LINE_CHARS);

    const nodeCmd = executeTerminalInput('node -e "throw new Error(\'x\')"');
    expect(nodeCmd.lines[0]?.tag).toBe("$");
    const grepCmd = executeTerminalInput("grep failed app.log");
    expect(grepCmd.lines[0]?.tag).toBe("$");

    const j = (...p: string[]) => p.join("");
    const ext = [
      j("oc_", "sk_1234567890abcdef"),
      j("AI", "za", "0123456789abcdefghijklmnopqrstuvwxyz".slice(0, 35)),
      j("-----BEGIN ", "PRIVATE KEY-----\nabc\n-----END ", "PRIVATE KEY-----"),
    ];
    for (const s of ext) expect(redactTerminalText(s)).not.toContain(s);
    expect(formatTerminalRead(huge, { maxChars: 1 })).toBe("…");
    expect(formatTerminalRead(huge, { maxChars: 0 })).toBe("");
  });

  it("enforces DesktopTerminal prompt cwd, private input draft, exact verify, and safe drag", () => {
    const tsx = fs.readFileSync(path.resolve(process.cwd(), "src/desktop/terminal/DesktopTerminal.tsx"), "utf8");
    expect(tsx).toContain("<b>{TERMINAL_CWD}</b>");
    expect(tsx).toContain('data-private=""');
    expect(tsx).toContain('path === "src/content/lumen.md"');
    expect(tsx).toContain("e.button !== 0");
    expect(tsx).toContain("onLostPointerCapture");
    expect(tsx).toContain("dataset.dragging");
    expect(tsx).not.toContain("Math.max(120, y)");
    expect(tsx).not.toContain("~/project");
  });
});
