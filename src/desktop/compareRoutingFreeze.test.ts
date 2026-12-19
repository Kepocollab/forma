import { createParser } from "@openuidev/lang-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildDesktopCompareFallback } from "@/openui/desktopCompareFallback";
import { formaLibrary } from "@/openui/library";
import { executeDesktopPrompt, type CompanionRunnerEnv } from "./companionRunner";

const formaSchema = formaLibrary.toJSONSchema();

function createTestEnv(overrides: Partial<CompanionRunnerEnv> = {}) {
  const calls = {
    openUi: [] as Array<{ prompt: string; ctx?: string; mode?: string; targetToolId?: string }>,
    chrome: [] as string[],
    explorer: 0,
    cannot: [] as Array<{ text: string; tone?: string }>,
    cues: [] as string[],
  };
  const env: CompanionRunnerEnv = {
    lang: "fr",
    isCurrent: () => true,
    after: (_ms, fn) => fn(),
    setBase: () => {},
    fireCue: (k) => { calls.cues.push(k); },
    pulseActor: () => {},
    showCannot: (text, tone) => { calls.cannot.push({ text, tone }); },
    setAbort: () => {},
    ops: {
      onOpenChromeSearch: (q) => { calls.chrome.push(q); },
      onOpenExplorer: () => { calls.explorer += 1; },
      onRunOpenUiPrompt: (prompt, ctx, mode, targetToolId) => {
        calls.openUi.push({ prompt, ctx, mode, targetToolId });
      },
    },
    ...overrides,
  };
  return { env, calls };
}

function assertValidWeightedMatrix(code: string | null, expectedTitle?: string): void {
  expect(code).not.toBeNull();
  if (!code) return;
  expect(code).toContain("WeightedMatrix(");
  if (expectedTitle) {
    expect(code).toContain(`SurfaceHeader(${JSON.stringify(expectedTitle)}`);
  }
  const parsed = createParser(formaSchema, "Surface").parse(code);
  expect(parsed.meta.errors).toEqual([]);
  expect(parsed.meta.unresolved).toEqual([]);
  expect(parsed.meta.orphaned).toEqual([]);
  expect(parsed.root?.typeName).toBe("Surface");
}

describe("P1.1 compare routing & fallback freeze", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("routes bill splits with 'between' straight to addition without compare fallback or fetch", () => {
    const prompt = "Split $78 dinner between Alex and Maya";
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { env, calls } = createTestEnv({ lang: "en" });

    expect(buildDesktopCompareFallback(prompt, "en")).toBeNull();
    executeDesktopPrompt(prompt, "", env);

    expect(calls.openUi).toEqual([{ prompt, ctx: undefined, mode: "auto", targetToolId: "addition" }]);
    expect(calls.cannot).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("routes morning routines with 'entre Xh et Yh' straight to routine without compare fallback or fetch", () => {
    const prompt = "Routine du matin entre 7h et 8h";
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { env, calls } = createTestEnv({ lang: "fr" });

    expect(buildDesktopCompareFallback(prompt, "fr")).toBeNull();
    executeDesktopPrompt(prompt, "", env);

    expect(calls.openUi).toEqual([{ prompt, ctx: undefined, mode: "auto", targetToolId: "routine" }]);
    expect(calls.cannot).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "routes unit-price comparisons straight to kilo (offline=%s) without compare fallback or fetch",
    (offline) => {
      const prompt = "Compare le prix au kilo entre 250g et 1kg";
      const fetchSpy = vi.spyOn(globalThis, "fetch");
      const { env, calls } = createTestEnv({ lang: "fr", offline });

      expect(buildDesktopCompareFallback(prompt, "fr")).toBeNull();
      executeDesktopPrompt(prompt, "", env);

      expect(calls.openUi).toEqual([{ prompt, ctx: undefined, mode: "auto", targetToolId: "kilo" }]);
      expect(calls.cannot).toHaveLength(0);
      expect(fetchSpy).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["Rent vs Buy", "Rent vs Buy"],
    ["Compare Notion and Linear", "Notion vs Linear"],
  ] as const)(
    "routes unambiguous comparison %s to rich mode with a valid WeightedMatrix (%s)",
    (prompt, expectedTitle) => {
      const fetchSpy = vi.spyOn(globalThis, "fetch");
      const { env, calls } = createTestEnv({ lang: "en" });

      assertValidWeightedMatrix(buildDesktopCompareFallback(prompt, "en"), expectedTitle);
      executeDesktopPrompt(prompt, "", env);

      expect(calls.openUi).toEqual([{ prompt, ctx: undefined, mode: "rich", targetToolId: undefined }]);
      expect(calls.cannot).toHaveLength(0);
      expect(fetchSpy).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["Entre 7h et 8h", "fr"],
    ["Meeting between 8am and 9am", "en"],
    ["Partager 60€ entre Léo et Sam", "fr"],
  ] as const)("returns null for non-comparison phrase: %s (%s)", (prompt, lang) => {
    expect(buildDesktopCompareFallback(prompt, lang)).toBeNull();
  });

  it.each([
    ["J'hésite entre Paris et Lyon", "fr", "Paris vs Lyon"],
    ["MacBook Air contre ThinkPad", "fr", undefined],
  ] as const)("builds a valid WeightedMatrix for %s (%s)", (prompt, lang, expectedTitle) => {
    assertValidWeightedMatrix(buildDesktopCompareFallback(prompt, lang), expectedTitle);
  });
});
