import { createParser } from "@openuidev/lang-core";
import { mergeStatements } from "@openuidev/react-lang";
import { describe, expect, it } from "vitest";
import { formaLibrary } from "@/openui/library";
import { extractOpenUiProgram } from "./liveShared";
import { normalizeOpenUiSyntax, sanitizeOpenUiOutput, validateOpenUiProgram } from "./liveRepair";
import { hasUsableProgram } from "./transport";

const BASE_SURFACE = `$pick = "lisbon"
root = Surface([head, matrix])
head = SurfaceHeader("Cities", "3 cities")
matrix = WeightedMatrix("Score by priority", $pick, [cCost, cTz], [mLisbon, mTokyo, mBerlin])
cCost = MatrixCriterion("cost", "Monthly cost", 50)
cTz = MatrixCriterion("tz", "Timezone", 50)
mLisbon = MatrixCandidate("lisbon", "Lisbon", "UTC+0", [80, 85], "Sun and walkability", "Summer crowds", "Balanced")
mTokyo = MatrixCandidate("tokyo", "Tokyo", "UTC+9", [70, 60], "Transit and safety", "Timezone distance", "Fastest")
mBerlin = MatrixCandidate("berlin", "Berlin", "UTC+1", [75, 90], "Rail and tech scene", "Grey winters", "Hub")`;

// Faithful replay of the real OpenUI Gateway Refine payload captured live:
// envelope marker first, markers glued after a statement and before the next.
const RECORDED_REFINE_PATCH = `]]>openui:content?thesys=true&libraryVersion=forma-slow-burn
head = SurfaceHeader("Cities: Lisbon, Tokyo, Berlin, Amsterdam", "4 cities")
matrix = WeightedMatrix("Score by priority", $pick, [cCost, cTz], [mLisbon, mTokyo, mBerlin, mAmsterdam])
mAmsterdam = MatrixCandidate("amsterdam", "Amsterdam", "UTC+1", [56, 92], "Bikeable canals, fluent English", "High housing costs", "Best transit")]]>openui:content?thesys=true&libraryVersion=forma-slow-burn
]]>openui:endhead = SurfaceHeader("Cities: Lisbon, Tokyo, Berlin, Amsterdam", "4 cities")`;

// Faithful replay of a real Gateway New payload: envelope + fence + end marker.
const RECORDED_NEW_PAYLOAD = `]]>openui:content?thesys=true&libraryVersion=forma-slow-burn
\`\`\`openui-lang
${BASE_SURFACE}
\`\`\`
]]>openui:end`;

describe("sanitizeOpenUiOutput (Gateway envelope)", () => {
  it("strips envelope markers glued to statements without losing any statement", () => {
    const clean = sanitizeOpenUiOutput(RECORDED_REFINE_PATCH);
    expect(clean).not.toContain("]]>");
    expect(clean).not.toContain("openui:");
    expect(clean).not.toContain("<![CDATA[");
    expect(clean).toContain('mAmsterdam = MatrixCandidate("amsterdam", "Amsterdam", "UTC+1", [56, 92], "Bikeable canals, fluent English", "High housing costs", "Best transit")');
    expect(clean).toContain('head = SurfaceHeader("Cities: Lisbon, Tokyo, Berlin, Amsterdam", "4 cities")');
    expect(clean).toContain("mAmsterdam]");
  });

  it("removes markers split across the stream and CDATA wrappers", () => {
    const wrapped = `<![CDATA[head = SurfaceHeader("Cities", "3 cities")\n]]>openui:end`;
    const clean = sanitizeOpenUiOutput(wrapped);
    expect(clean).not.toContain("]]>");
    expect(clean).not.toContain("CDATA");
    expect(clean).toContain('head = SurfaceHeader("Cities", "3 cities")');
  });

  it("treats an envelope-only streaming chunk as no program yet", () => {
    const envelopeOnly = "]]>openui:content?thesys=true&libraryVersion=forma-slow-burn";
    expect(extractOpenUiProgram(envelopeOnly)).toBe("");
    expect(hasUsableProgram(sanitizeOpenUiOutput(envelopeOnly))).toBe(false);
    expect(hasUsableProgram(envelopeOnly)).toBe(false);
  });
});

describe("recorded Gateway Refine payload (first pass, no retry)", () => {
  it("mergeStatements + createParser reach zero errors after sanitizing", () => {
    const merged = mergeStatements(BASE_SURFACE, sanitizeOpenUiOutput(RECORDED_REFINE_PATCH), "root");
    expect(merged).toContain('mAmsterdam = MatrixCandidate("amsterdam", "Amsterdam"');
    expect(merged).toContain("Amsterdam");
    expect(validateOpenUiProgram(merged)).toEqual({ ok: true, errors: [] });
    const parsed = createParser(formaLibrary.toJSONSchema(), formaLibrary.root).parse(merged);
    expect(parsed.meta.errors).toEqual([]);
    expect(parsed.meta.unresolved).toEqual([]);
    expect(parsed.meta.orphaned).toEqual([]);
  });

  it("normalizeOpenUiSyntax cleans the glued-marker patch the same way", () => {
    const cleaned = normalizeOpenUiSyntax(RECORDED_REFINE_PATCH);
    const merged = mergeStatements(BASE_SURFACE, cleaned, "root");
    expect(validateOpenUiProgram(merged).ok).toBe(true);
  });
});

describe("recorded Gateway New payload", () => {
  it("normalize + validate reach zero errors despite fence and markers", () => {
    const cleaned = normalizeOpenUiSyntax(RECORDED_NEW_PAYLOAD);
    expect(cleaned).not.toContain("]]>");
    expect(cleaned).not.toContain("```");
    expect(validateOpenUiProgram(cleaned)).toEqual({ ok: true, errors: [] });
  });
});
