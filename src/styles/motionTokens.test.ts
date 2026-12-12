import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const stylesDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(stylesDir, "..", "..");

function cssFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? cssFiles(path.join(dir, entry.name)) : entry.name.endsWith(".css") ? [path.join(dir, entry.name)] : [],
  );
}

describe("motion tokens", () => {
  it("defines every --ease-* variable used by the stylesheets", () => {
    const files = cssFiles(stylesDir);
    const defined = new Set<string>();
    const used = new Set<string>();
    for (const file of files) {
      const css = readFileSync(file, "utf8");
      for (const match of css.matchAll(/(--ease-[\w-]+)\s*:/g)) { const name = match[1]; if (name) defined.add(name); }
      for (const match of css.matchAll(/var\((--ease-[\w-]+)\)/g)) { const name = match[1]; if (name) used.add(name); }
    }
    expect([...used].filter((name) => !defined.has(name))).toEqual([]);
  });

  it("keeps the 12px type floor in CompareSplitCanvas", () => {
    const source = readFileSync(path.join(root, "src/components/CompareSplitCanvas.tsx"), "utf8");
    expect(source).not.toContain("text-[11px]");
  });
});
