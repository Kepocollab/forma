import { describe, expect, it } from "vitest";
import { createInitialFs, duplicateFsNode, localizeSystemNodes } from "./explorerFs";

describe("createInitialFs (clean English desktop without QA artifacts)", () => {
  it("removes Forma-QA, Lisez-moi.txt, and all QA fixtures", () => {
    for (const lang of ["en", "fr"] as const) {
      const nodes = createInitialFs(lang);
      const ids = nodes.map((n) => n.id);
      const names = nodes.map((n) => n.name);
      expect(ids).not.toContain("desk-forma-qa");
      expect(ids).not.toContain("desk-readme");
      expect(ids).not.toContain("qa-courses");
      expect(names).not.toContain("Forma-QA");
      expect(names).not.toContain("Lisez-moi.txt");
    }
  });

  it("uses 100% English names, size units, URLs, and copy labels when lang is en", () => {
    const nodes = createInitialFs("en");
    expect(nodes.find((n) => n.id === "drive-c")?.sizeLabel).toBe("476 GB");
    expect(nodes.find((n) => n.id === "doc-roadmap")?.sizeLabel).toBe("2 KB");
    expect(nodes.find((n) => n.id === "dl-installer")?.sizeLabel).toBe("1.8 MB");
    expect(nodes.find((n) => n.id === "doc-wiki")?.url).toContain("en.wikipedia.org");
    expect(nodes.find((n) => n.id === "doc-projets")?.name).toBe("Projects");
    expect(nodes.find((n) => n.id === "doc-budget")?.content).toContain("$750");
    expect(nodes.find((n) => n.id === "doc-budget")?.content).not.toContain("€");
    expect(nodes.find((n) => n.id === "proj-landing")?.content).toContain("$4,250 / mo");
    const dup = duplicateFsNode(nodes, "doc-roadmap", "documents", "en");
    expect(dup.some((n) => n.name === "Roadmap_TRAIT - copy.md")).toBe(true);
  });

  it("re-localizes system nodes on language switch while preserving custom user files", () => {
    const custom = { id: "user-1", name: "My_Notes.txt", kind: "file" as const, parentId: "documents", ext: "txt" as const, modified: "14/12/2026 10:00", content: "hello" };
    const switched = localizeSystemNodes([...createInitialFs("fr"), custom], "en");
    expect(switched.find((n) => n.id === "thispc")?.name).toBe("This PC");
    expect(switched.find((n) => n.id === "trash")?.name).toBe("Recycle Bin");
    expect(switched.find((n) => n.id === "downloads")?.name).toBe("Downloads");
    expect(switched.find((n) => n.id === "user-1")?.name).toBe("My_Notes.txt");
  });
});
