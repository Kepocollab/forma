import { describe, expect, it } from "vitest";
import { createInitialFs } from "./explorerFs";
import { addSavedNoteToFs, formatLooseSheetMarkdown, formatNotebookMarkdown, slugifyNoteFilename } from "./savedNotes";

describe("savedNotes", () => {
  it("slugifies titles into clean .md filenames", () => {
    expect(slugifyNoteFilename("Dîner de samedi / amis")).toBe("Dîner_de_samedi_amis.md");
    expect(slugifyNoteFilename("   ")).toBe("Note.md");
  });

  it("returns null for an empty notebook", () => {
    expect(formatNotebookMarkdown({
      paperStyle: "lined",
      activeIdx: 0,
      pages: [{ id: "p1", title: "Vide", rows: [], freeText: "   " }],
    })).toBeNull();
  });

  it("formats sections, tasks, bullets, and deduplicates in Downloads", () => {
    const payload = formatNotebookMarkdown({
      paperStyle: "lined",
      activeIdx: 0,
      pages: [{
        id: "p1",
        title: "Courses de demain",
        rows: [
          { id: "r1", kind: "section", text: "BOULANGERIE" },
          { id: "r2", kind: "task", text: "Pain", done: true },
          { id: "r3", kind: "bullet", text: "Lait" },
        ],
        freeText: "Penser au sac",
      }],
    });
    expect(payload).not.toBeNull();
    expect(payload?.filename).toBe("Courses_de_demain.md");
    expect(payload?.content).toContain("## BOULANGERIE");
    expect(payload?.content).toContain("- [x] Pain");
    expect(payload?.content).toContain("- Lait");

    const base = createInitialFs("fr");
    const first = addSavedNoteToFs(base, payload!, "fr");
    expect(first.created.parentId).toBe("downloads");
    expect(first.created.name).toBe("Courses_de_demain.md");

    const second = addSavedNoteToFs(first.nodes, payload!, "fr");
    expect(second.created.name).toBe("Courses_de_demain (2).md");
  });

  it("formats non-empty torn sheets and skips empty ones", () => {
    expect(formatLooseSheetMarkdown("Note", [])).toBeNull();
    const sheet = formatLooseSheetMarkdown("Idées", ["• Un", "• Deux"]);
    expect(sheet?.content).toBe("# Idées\n\n- Un\n- Deux\n");
  });
});
