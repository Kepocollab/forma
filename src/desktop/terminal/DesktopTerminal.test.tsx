import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  BANNER,
  bootLines,
  executeTerminalInput,
  formatTerminalRead,
  linesFromRawOutput,
  TERMINAL_CWD,
  TERMINAL_READ_MAX_CHARS,
} from "./terminalFeed";

const readSource = (rel: string): string => fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
const lineCount = (text: string): number => text.trimEnd().split("\n").length;

describe("DesktopTerminal universal read() and secret redaction", () => {
  it("redacts API keys, Bearer tokens, GitHub/Monid tokens, AWS keys, JWTs, and 40+ hex secrets", () => {
    const join = (...parts: string[]) => parts.join("");
    const secrets = [
      join("sk", "-live-secretValue1234567890"),
      join("pk", "-test-publicSecret1234567890"),
      join("rk", "-prod-restrictedKey12345678"),
      join("Bearer ", "eyJ", "hbGciOiJIUzI1NiJ9.payload_token_value.sig_1234567890"),
      join("Bearer ", "superSecretTokenValue1234=="),
      join("ghp", "_1234567890abcdefghij1234567890abcd"),
      join("github", "_pat_11ABCDEFG_0123456789abcdefghijkl"),
      join("monid", "_live_1234567890abcdef"),
      join("monid", "_test_abcdef1234567890"),
      join("AKIA", "IOSFODNN7EXAMPLE"),
      join("eyJ", "hbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U"),
      "0123456789abcdef".repeat(2) + "01234567",
    ];
    const lines = linesFromRawOutput(secrets.map((s, i) => `token_${i}=${s}`).join("\n"));
    const output = formatTerminalRead(lines, { banner: BANNER, cwd: TERMINAL_CWD });

    for (const secret of secrets) expect(output).not.toContain(secret);
    expect(output).toContain("[secret masqué]");
  });

  it("caps read() output around 4600 chars while preserving the latest tail errors", () => {
    const bulk = Array.from({ length: 110 }, (_, i) => `step ${i}: ${"x".repeat(60)}`).join("\n");
    const tailError = "TypeError: latest crash at checkout.ts:91 must survive truncation";
    const lines = linesFromRawOutput(`${bulk}\n${tailError}`);
    const output = formatTerminalRead(lines, { banner: BANNER, cwd: TERMINAL_CWD });

    expect(output.length).toBeLessThanOrEqual(TERMINAL_READ_MAX_CHARS);
    expect(output.startsWith("…\n")).toBe(true);
    expect(output).toContain(tailError);
  });
});

describe("DesktopTerminal arbitrary stack traces and shell commands", () => {
  it("classifies Python, Rust, and TypeScript stack traces as error lines and exposes them via read()", () => {
    const pythonTrace = [
      "Traceback (most recent call last):",
      '  File "worker.py", line 42, in process',
      "    return payload['id']",
      "KeyError: 'id'",
    ].join("\n");
    const rustError = [
      "error[E0382]: borrow of moved value: `cfg`",
      " --> src/main.rs:19:22",
      "thread 'main' panicked at 'index out of bounds'",
    ].join("\n");
    const tsError = [
      "TypeError: Cannot read properties of undefined (reading 'map')",
      "    at renderBoard (src/board.tsx:28:14)",
      "ENOENT: no such file or directory, open 'missing.json'",
    ].join("\n");

    const pyLines = linesFromRawOutput(pythonTrace);
    const rsLines = linesFromRawOutput(rustError);
    const tsLines = linesFromRawOutput(tsError);

    expect(pyLines.length).toBe(4);
    expect(pyLines.some((l) => l.text.includes("Traceback") && l.level === "err")).toBe(true);
    expect(pyLines.some((l) => l.text.includes('File "worker.py"') && l.level === "err")).toBe(true);
    expect(pyLines.some((l) => l.text.includes("KeyError") && l.level === "err")).toBe(true);

    expect(rsLines.every((l) => l.level === "err")).toBe(true);
    expect(tsLines.every((l) => l.level === "err")).toBe(true);

    const readOut = formatTerminalRead([...pyLines, ...rsLines, ...tsLines]);
    expect(readOut).toContain("KeyError: 'id'");
    expect(readOut).toContain("error[E0382]");
    expect(readOut).toContain("renderBoard (src/board.tsx:28:14)");
  });

  it("refuses cat on private .env files while allowing public project files", () => {
    for (const target of [".env", "./.env", ".env.local"]) {
      const denied = executeTerminalInput(`cat ${target}`);
      expect(denied.lines.some((l) => l.level === "err" && /permission denied/i.test(l.text))).toBe(true);
    }

    const lumen = executeTerminalInput("cat src/content/lumen.md");
    expect(lumen.lines.some((l) => l.text.includes("Lumen"))).toBe(true);
    expect(lumen.lines.every((l) => l.level !== "err")).toBe(true);

    const example = executeTerminalInput("cat .env.example");
    expect(example.lines.some((l) => l.text.includes("SMTP_HOST"))).toBe(true);
  });

  it("handles built-in shell commands and arbitrary single-line commands/errors cleanly", () => {
    expect(executeTerminalInput("clear").clear).toBe(true);
    expect(executeTerminalInput("pwd").lines.some((l) => l.text === TERMINAL_CWD)).toBe(true);
    expect(executeTerminalInput("ls").lines.some((l) => l.text.includes("lumen.md"))).toBe(true);
    expect(executeTerminalInput("help").lines.some((l) => l.text.includes("cat <file>"))).toBe(true);
    expect(executeTerminalInput("echo build green").lines.some((l) => l.text === "build green" && l.level === "info")).toBe(true);
    expect(executeTerminalInput("npm run dev").restartDev).toBe(true);

    const singleErr = executeTerminalInput("SyntaxError: Unexpected token '}'");
    expect(singleErr.lines[0]?.level).toBe("err");
    const frameErr = executeTerminalInput("    at renderBoard (src/board.tsx:28:14)");
    expect(frameErr.lines[0]?.level).toBe("err");
    expect(frameErr.lines[0]?.text).toContain("renderBoard");
    const customCmd = executeTerminalInput("cargo test --workspace");
    expect(customCmd.lines[0]?.tag).toBe("$");
    expect(customCmd.lines[0]?.text).toBe("cargo test --workspace");
  });
});

describe("DesktopTerminal component & CSS invariants", () => {
  it("preserves AUTO_SCROLL_EPS = 40, live read() provider, interactive input, and zero blue focus rings", () => {
    const tsx = readSource("src/desktop/terminal/DesktopTerminal.tsx");
    const feed = readSource("src/desktop/terminal/terminalFeed.ts");
    const css = readSource("src/styles/terminal.css");

    expect(tsx).toContain("AUTO_SCROLL_EPS = 40");
    expect(tsx).toContain("<= AUTO_SCROLL_EPS");
    expect(tsx).toContain('useLinkProvider("terminal"');
    expect(tsx).toContain("read: () => formatTerminalRead(");
    expect(tsx).toContain("files: FILES");
    expect(tsx).toContain('data-testid="terminal-input"');
    expect(tsx).not.toMatch(/(?::\s*any\b|as\s+any\b|<any>)/);
    expect(tsx).not.toContain("@ts-ignore");

    expect(css).toContain("overflow-y: auto");
    expect(css).toContain(".ft-input:focus, .ft-input:focus-visible { outline: none; box-shadow: none; }");
    expect(css).not.toMatch(/\.ft-scroll\s*\{[^}]*justify-content:\s*flex-end/);
    expect(css).not.toMatch(/\.ft-scroll\s*\{[^}]*overflow:\s*hidden/);
    expect(css).not.toMatch(/focus[^{]*\{[^}]*(?:var\(--signal\)|#1E5A78|#6CB4D9|blue)/i);

    expect(lineCount(tsx)).toBeLessThanOrEqual(260);
    expect(lineCount(feed)).toBeLessThanOrEqual(200);
    expect(lineCount(css)).toBeLessThanOrEqual(180);
  });

  it("boots with healthy English dev-server logs without SMTP_HOST errors or French text", () => {
    const rows = bootLines(1700000000000, "en");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.level !== "err")).toBe(true);
    expect(rows.some((r) => /SMTP_HOST|ENOTFOUND|manquant|Astuce|projets/i.test(r.text))).toBe(false);
    expect(TERMINAL_CWD).toBe("~/projects/portfolio-site");
  });
});
