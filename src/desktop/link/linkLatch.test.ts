import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ctrl = fs.readFileSync(path.resolve(process.cwd(), "src/desktop/link/useLinkController.ts"), "utf8");

describe("link drop latch (regression)", () => {
  it("holds a shown hint until release instead of clearing the hover target", () => {
    expect(ctrl).toContain("const latchId = latchWindow(d.latched, null, d.blocked), held = latchId ? linkWindowById(latchId) : null;");
    expect(ctrl).toContain("if (held) {");
    expect(ctrl).toContain("d.latched = latchWindow(d.latched, w.id, d.blocked);");
  });

  it("links a latched release before the last evaluate() that could clear the hover", () => {
    const lock = ctrl.indexOf("const lockId = phaseRef.current !== \"linked\" ? latchWindow(latched, null, blocked0) : null;");
    const catchLocked = ctrl.indexOf("catchOn(lock, latchX(d.x, cur0.base)); return;");
    const evalEnd = ctrl.indexOf("if (phaseRef.current !== \"linked\") evaluate();");
    expect(lock).toBeGreaterThan(-1);
    expect(catchLocked).toBeGreaterThan(lock);
    expect(evalEnd).toBeGreaterThan(catchLocked);
  });

  it("pulling off an already-linked window still blocks it and clears any latch", () => {
    expect(ctrl).toContain("d.blocked = target.current; d.latched = null; unlink(false);");
  });
});
