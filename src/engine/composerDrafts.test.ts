import { describe, expect, it, vi } from "vitest";
import { RunRegistry } from "@/hooks/runRegistry";
import { createComposerDrafts, preparePasteOffer, stripPastedOffer, watchCorrection } from "./composerDrafts";

const long = "PASSAGE FICTIF À NE PAS TRANSFÉRER";
describe("Unsubmitted pieces stay with their owner", () => {
  it("keeps previous paste offers when switching between home and two other spaces", () => {
    const drafts = createComposerDrafts();
    const a = preparePasteOffer(long + " A", "", 0, 0, { multiline: true });
    const h = preparePasteOffer(long + " HOME", "", 0, 0, { multiline: true });
    drafts.setOffer("a", a);
    drafts.setOffer("home", h);
    expect(drafts.offer("b")).toBeNull();
    expect(drafts.offer("a")).toBe(a);
    expect(drafts.offer("home")).toBe(h);
    expect(drafts.takeOffer("b", a)).toBe(false);
    expect(drafts.takeOffer("a", a)).toBe(true);
    expect(drafts.offer("a")).toBeNull();
    expect(drafts.offer("home")).toBe(h);
  });

  it("does not consume another newer paste if an earlier callback finishes late", () => {
    const drafts = createComposerDrafts();
    const first = preparePasteOffer(long + " first", "", 0, 0, { multiline: false });
    const second = preparePasteOffer(long + " second", "", 0, 0, { multiline: false });
    drafts.setOffer("a", first);
    drafts.setOffer("a", second);
    expect(drafts.takeOffer("a", first)).toBe(false);
    expect(drafts.offer("a")).toBe(second);
  });

  it("removes the selected paste, not the same passage already in a prompt", () => {
    const before = long + " + modifier [ … ] aujourd’hui";
    const start = before.indexOf("[");
    const end = before.indexOf("]") + 1;
    const offer = preparePasteOffer(long, before, start, end, { multiline: true });
    expect(stripPastedOffer(offer?.after ?? "", offer)).toBe(long + " + modifier  aujourd’hui");
    expect(stripPastedOffer(before, offer)).toBeNull();
  });

  it("keeps the original source but matches clipboard text normalized and limited by the field", () => {
    const raw = "Ligne un\r\nLigne deux\nLigne trois";
    const home = preparePasteOffer(raw, "AbCD", 2, 3, { multiline: true, maxLength: 13 });
    expect(home).toMatchObject({ text: raw, after: "AbLigne un\nLD" });
    expect(stripPastedOffer(home?.after ?? "", home)).toBe("AbD");
    const single = preparePasteOffer(raw, "", 0, 0, { multiline: false });
    expect(single).toMatchObject({ text: raw, after: "Ligne unLigne deuxLigne trois" });
    expect(stripPastedOffer(single?.after ?? "", single)).toBe("");
  });
});

describe("A correction is cleared only when the exact request succeeds", () => {
  it("keeps two spaces independent and only clears a successful one", () => {
    const drafts = createComposerDrafts();
    const registry = new RunRegistry();
    const a = drafts.setCorrection("a", "Une correction");
    const b = drafts.setCorrection("b", "Un autre brouillon");
    const run = registry.start("a", "refine", "context + une correction");
    watchCorrection(registry, drafts, "a", a, run);
    expect(drafts.correction("a")).toEqual(a);
    expect(drafts.correction("b")).toEqual(b);
    registry.finish(run, "done");
    expect(drafts.correction("a").text).toBe("");
    expect(drafts.correction("b")).toEqual(b);
  });

  it.each(["error", "stopped"] as const)("preserves the original typed draft after %s", phase => {
    const drafts = createComposerDrafts();
    const registry = new RunRegistry();
    const draft = drafts.setCorrection("a", "Une correction ");
    const run = registry.start("a", "refine", "Une correction");
    watchCorrection(registry, drafts, "a", draft, run);
    if (phase === "stopped") registry.stop("a"); else registry.finish(run, phase, "une erreur");
    expect(drafts.correction("a")).toEqual(draft);
  });

  it("does not clear a newly composed request with identical words after a late success", () => {
    const drafts = createComposerDrafts();
    const registry = new RunRegistry();
    const a = drafts.setCorrection("a", "Une correction");
    const run = registry.start("a", "refine", a.text);
    watchCorrection(registry, drafts, "a", a, run);
    drafts.setCorrection("a", "Autre demande");
    const revised = drafts.setCorrection("a", a.text);
    registry.finish(run, "done");
    expect(drafts.correction("a")).toEqual(revised);
  });

  it("never writes raw pasted text to disk", () => {
    const setItem = vi.fn();
    vi.stubGlobal("sessionStorage", { setItem });
    try {
      const drafts = createComposerDrafts();
      const offer = preparePasteOffer(long, "", 0, 0, { multiline: false });
      drafts.setOffer("a", offer);
      drafts.setCorrection("a", offer?.after ?? "");
      expect(setItem).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });
});
