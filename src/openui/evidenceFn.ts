import { defineFunction } from "@openuidev/react-lang";
import { z } from "zod";
import { compareGrid, readGrid } from "./components/evidence/evidenceMath";
import { evidenceSummary } from "./components/evidence/evidenceText";

export const EvidenceSummary = defineFunction({
  name: "EvidenceSummary",
  description: "Live summary from the same four arguments as EvidenceGrid. Use inside @CopySummary for that grid.",
  params: z.object({ names: z.array(z.string()), purpose: z.string(), lang: z.enum(["en", "fr"]), evidence: z.string() }),
  returns: z.string(),
  fn: ({ names, purpose, lang, evidence }) => {
    const grid = readGrid(names, purpose, lang, evidence);
    return evidenceSummary(grid, compareGrid(grid, lang), lang, purpose);
  },
});
