import { describe, expect, it } from "vitest";
import { inferWorkspaceLang } from "./useContextWorkspace";

describe("inferWorkspaceLang", () => {
  it("uses French on empty Home in fr-FR browsers while honoring English workspaces like Rent vs buy", () => {
    expect(inferWorkspaceLang({
      override: null, showHome: true, code: "", title: "Forma", draftText: "", navLang: "fr-FR",
    })).toBe("fr");

    expect(inferWorkspaceLang({
      override: null, showHome: false, code: 'root = Surface([head])\nhead = SurfaceHeader("Rent vs buy")',
      title: "Rent vs Buy Home Simulator", activePrompt: "Rent vs buy", draftText: "", navLang: "fr-FR",
    })).toBe("en");

    expect(inferWorkspaceLang({
      override: null, showHome: false, code: '$dayLang = "fr"\nroot = Surface([d])',
      title: "Planning", activePrompt: "Je dois poster ma demo", draftText: "", navLang: "fr-FR",
    })).toBe("fr");

    expect(inferWorkspaceLang({
      override: "en", showHome: true, code: "", title: "Forma", draftText: "", navLang: "fr-FR",
    })).toBe("en");
  });
});
