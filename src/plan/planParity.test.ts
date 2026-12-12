import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createParser } from "@openuidev/react-lang";
import { describe, expect, it } from "vitest";
import { formaLibrary } from "@/openui/library";
import { resolvePlanScenario } from "./planScenario";

const DIR = path.resolve(__dirname, "parity");
const parser = createParser(formaLibrary.toJSONSchema(), "Surface");
const rows = readFileSync(path.join(DIR, "prompts.txt"), "utf8").trim().split("\n").map((line) => {
  const [name = "", today = "", ...rest] = line.split("|");
  return { name, today, prompt: rest.join("|") };
});

/** The same fixture files are asserted by `cargo test` (engine-rs/src/plan/parity_tests.rs). */
describe("TS ⇄ Rust plan parity fixtures", () => {
  it.each(rows)("$name", ({ name, today, prompt }) => {
    const generated = resolvePlanScenario(prompt, today);
    expect(generated).not.toBeNull();
    const code = generated?.code ?? "";
    const file = path.join(DIR, `${name}.openui`);
    if (process.env.UPDATE_PARITY === "1" || !existsSync(file)) writeFileSync(file, `${code}\n`);
    expect(code).toBe(readFileSync(file, "utf8").trimEnd());
    const result = parser.parse(code);
    expect(result.meta.errors).toEqual([]);
    expect(result.meta.unresolved).toEqual([]);
    expect(result.meta.orphaned).toEqual([]);
  });
});
