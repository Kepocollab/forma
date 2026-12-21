import { createParser } from "@openuidev/lang-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invalidateMonidStatusCache } from "@/engine/monidClient";
import { clearMonidLiveCache, fetchMonidToolProgram } from "@/engine/monidLiveFetch";
import { buildSignalFindings } from "@/openui/components/outils/monid/monidShared";
import { formaLibrary } from "@/openui/library";
import { runMonidOverlayTask } from "./monidOverlayRunner";

const schema = formaLibrary.toJSONSchema();

const UNCONFIGURED_STATUS = {
  ok: true,
  configured: false,
  usedToday: 0,
  dailyLimit: 150,
  remaining: 150,
  cacheEntries: 0,
};

function mockUnconfiguredFetch(): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/api/monid/status")) {
        return new Response(JSON.stringify(UNCONFIGURED_STATUS), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: false, error: "monid_unconfigured" }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
}

function expectValidOpenUiSurface(code: string, expectedComp: string): void {
  const res = createParser(schema, "Surface").parse(code);
  expect(res.meta.errors, `OpenUI errors:\n${code}\n${JSON.stringify(res.meta.errors)}`).toEqual([]);
  expect(res.meta.unresolved, `unresolved:\n${code}`).toEqual([]);
  expect(res.meta.orphaned, `orphaned:\n${code}`).toEqual([]);
  expect(res.root?.typeName).toBe("Surface");
  expect(code).toContain(`${expectedComp}(`);
}

function extractSignalFindingsArray(code: string): string[] {
  const match = /MonidSignalSheet\([^,]+,\s*"[^"]*",\s*\[[^\]]*\],\s*(\[[\s\S]*?\]),\s*"/.exec(code);
  expect(match?.[1]).toBeTruthy();
  const parsed: unknown = JSON.parse(match![1]!);
  expect(Array.isArray(parsed)).toBe(true);
  return parsed as string[];
}

describe("Monid web demo fallback & localized unconfigured status", () => {
  beforeEach(() => {
    invalidateMonidStatusCache();
    clearMonidLiveCache();
    mockUnconfiguredFetch();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    invalidateMonidStatusCache();
    clearMonidLiveCache();
  });

  it("localizes unconfigured message for EN and FR in fetchMonidToolProgram", async () => {
    const enRes = await fetchMonidToolProgram("monid-trend", "Show TikTok trends", "en");
    expect(enRes).toEqual({ ok: false, reason: "unconfigured", message: "Monid not enabled" });

    const frRes = await fetchMonidToolProgram("monid-trend", "Montre les tendances TikTok", "fr");
    expect(frRes).toEqual({ ok: false, reason: "unconfigured", message: "Monid non activé" });
  });

  it("falls back to valid 0-error read-only demo OpenUI programs in EN and FR", async () => {
    const cases = [
      {
        toolId: "monid-trend" as const,
        promptEn: "Show trends on YouTube",
        promptFr: "Tendances sur YouTube",
        comp: "MonidTrendPulse",
      },
      {
        toolId: "monid-review" as const,
        promptEn: "Compare reviews and best price",
        promptFr: "Compare les avis et le meilleur prix",
        comp: "MonidReviewGauge",
      },
      {
        toolId: "monid-signal" as const,
        promptEn: "Market watch on local AI tools",
        promptFr: "Veille sur les outils IA locaux",
        comp: "MonidSignalSheet",
      },
    ];

    for (const c of cases) {
      for (const lang of ["en", "fr"] as const) {
        const prompt = lang === "fr" ? c.promptFr : c.promptEn;
        const emitted: Array<{ code: string; allowMerge: boolean }> = [];
        await runMonidOverlayTask({
          toolId: c.toolId,
          prompt,
          lang,
          signal: new AbortController().signal,
          onProgram: (code, allowMerge) => emitted.push({ code, allowMerge }),
        });
        expect(emitted).toHaveLength(1);
        const { code, allowMerge } = emitted[0]!;
        expect(allowMerge).toBe(true);
        expectValidOpenUiSurface(code, c.comp);

        const expectedNote = lang === "fr"
          ? "Démo Monid (lecture seule · sans clé API)"
          : "Monid demo (read-only · no API key)";
        expect(code).toContain(expectedNote);
        expect(code).not.toContain("Sony WH-1000XM5");

        if (c.toolId === "monid-trend") {
          expect(code).toContain('"YouTube"');
          expect(code).toContain("TikTok|");
          expect(code).toContain("YouTube|");
          expect(code).toContain("X|");
        } else if (c.toolId === "monid-review") {
          expect(code).toContain(lang === "fr" ? "Casque Studio ANC (Démo)" : "Studio ANC Headphones (Demo)");
          expect(code).toContain(lang === "fr" ? "279 €|" : "|$279|");
        } else if (c.toolId === "monid-signal") {
          const findings = buildSignalFindings(extractSignalFindingsArray(code), lang);
          const cats = new Set(findings.map((f) => f.category));
          expect(cats.has("produit")).toBe(true);
          expect(cats.has("marche")).toBe(true);
          expect(cats.has("retours")).toBe(true);
        }
      }
    }
  });
});
