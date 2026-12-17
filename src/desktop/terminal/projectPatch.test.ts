import { beforeEach, describe, expect, it } from "vitest";
import { checkPatch, parsePatches, proseOf } from "../link/aiPatch";
import { readFile, resetProject, SERVER_CHECKS, writeFile } from "./projectFs";

const REPLY = `La date de \`lumen.md\` vaut « hier », Astro veut une date ISO.

<<<PATCH src/content/lumen.md
<<<FIND
date: hier
<<<REPLACE
date: 2026-12-14
>>>`;

beforeEach(() => resetProject());

describe("AI patch blocks", () => {
  it("separates the prose from the patch, even mid-stream", () => {
    expect(proseOf(REPLY)).toBe("La date de `lumen.md` vaut « hier », Astro veut une date ISO.");
    expect(proseOf(REPLY.slice(0, 80))).not.toContain("<<<");
  });

  it("applies a real patch that makes the server error disappear", () => {
    const [p] = parsePatches(REPLY);
    expect(p).toEqual({ path: "src/content/lumen.md", find: "date: hier", replace: "date: 2026-12-14" });
    expect(SERVER_CHECKS.lumenDate()).toBe(false);
    const check = checkPatch(p!, readFile(p!.path));
    expect(check.ok).toBe(true);
    if (!check.ok) return;
    expect(check.diff.filter((d) => d.kind !== "ctx")).toEqual([
      { kind: "del", text: "date: hier", line: 3 }, { kind: "add", text: "date: 2026-12-14", line: 3 },
    ]);
    writeFile(p!.path, check.next);
    expect(SERVER_CHECKS.lumenDate()).toBe(true);
  });

  it("matches despite lost indentation and keeps the file's indentation", () => {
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
  });

  it("refuses what it cannot apply honestly", () => {
    const content = readFile("src/content/lumen.md");
    expect(checkPatch({ path: "src/content/lumen.md", find: "date: demain", replace: "x" }, content)).toEqual({ ok: false, reason: "not_found" });
    expect(checkPatch({ path: "src/content/lumen.md", find: "---", replace: "x" }, content)).toEqual({ ok: false, reason: "ambiguous" });
    expect(checkPatch({ path: ".env", find: "a", replace: "b" }, "a", [".env"])).toEqual({ ok: false, reason: "private" });
    expect(checkPatch({ path: "src/x.ts", find: "a", replace: "b" }, null)).toEqual({ ok: false, reason: "missing_file" });
  });

  it("a wrong fix keeps the error: the server checks the file, not the intention", () => {
    writeFile("src/content/lumen.md", readFile("src/content/lumen.md")!.replace("date: hier", "date: 14/12/2026"));
    expect(SERVER_CHECKS.lumenDate()).toBe(false);
  });
});
