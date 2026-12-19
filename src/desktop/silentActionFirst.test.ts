import { beforeEach, describe, expect, it, vi } from "vitest";
import { link, unlink } from "@/connectors/demo/links";
import { parseCustomAccessoryJson } from "@/components/companion/trait/accessories/customAccessory";
import { applyTraitAccessoryAction, getTraitOutfit, resetTraitOutfit, resolveOutfitDef } from "@/components/companion/trait/accessories/traitOutfitStore";
import { routeOutilPrompt } from "@/engine/outilsIntent";
import { HOME_STARTER_PROMPTS } from "@/components/HomeHeroStarters";
import { parseCompanionAction } from "./companionAction";
import { executeDesktopPrompt, type CompanionRunnerEnv } from "./companionRunner";
import { classifyDesktopPrompt, fetchCompanionReply, offlineFallbackDesktopIntent } from "./companionSpeech";
import { LIVE_ERROR_EVENT } from "./liveErrorNotice";
import { consumeOfflinePromptHint } from "./desktopOverlayPlacement";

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
      onRunOpenUiPrompt: (prompt, ctx, mode, targetToolId) => { calls.openUi.push({ prompt, ctx, mode, targetToolId }); },
    },
    ...overrides,
  };
  return { env, calls };
}

describe("Silent Action-First Trait companion (costumes, custom SVGs, rich visualizations, zero chat)", () => {
  beforeEach(() => {
    resetTraitOutfit();
    unlink("gmail");
    unlink("calendar");
    unlink("drive");
  });

  it("transforms Trait visually into Princess, Chef, Pirate, Wizard, Doctor, Astro, Ninja, Cowboy, Cat, Angel, DJ with ZERO speech bubble", () => {
    const cases: Array<[string, string]> = [
      ["Mets-toi en princesse", "tiara-princess"],
      ["Déguise-toi en chef cuisinier", "hat-chef"],
      ["Habille-toi en pirate", "hat-pirate"],
      ["Transforme-toi en sorcier", "hat-wizard"],
      ["Mets-toi en docteur", "head-doctor"],
      ["Mets-toi en astronaute", "helmet-astro"],
      ["Passe en cowboy", "hat-cowboy"],
      ["Mets-toi en ninja", "headband-ninja"],
      ["Sois un chat", "ears-cat"],
      ["Mets-toi en ange", "halo-angel"],
      ["Mets-toi en DJ", "headphones-dj"],
    ];
    for (const [prompt, expectedHead] of cases) {
      const { env, calls } = createTestEnv();
      executeDesktopPrompt(prompt, "", env);
      expect(getTraitOutfit().head, prompt).toBe(expectedHead);
      expect(calls.cannot, `${prompt} must stay silent`).toHaveLength(0);
    }
  });

  it("cleanly replaces incompatible slots when switching from Pirate to Princess", () => {
    const { env } = createTestEnv();
    executeDesktopPrompt("Habille-toi en pirate", "", env);
    expect(getTraitOutfit()).toMatchObject({ head: "hat-pirate", eyes: "eyepatch-pirate", hand: "tool-compass" });

    executeDesktopPrompt("Mets-toi en princesse", "", env);
    expect(getTraitOutfit()).toMatchObject({ head: "tiara-princess", eyes: "lashes-princess", hand: "wand-magic" });
  });

  it("detects arbitrary unlisted costumes/items and validates live AI custom SVG sketches safely", () => {
    const viking = classifyDesktopPrompt("Mets-toi en viking", "fr");
    expect(viking).toEqual({ kind: "accessory", action: { kind: "custom_style", subject: "viking" } });

    const mustache = classifyDesktopPrompt("Dessine-toi une moustache", "fr");
    expect(mustache).toEqual({ kind: "accessory", action: { kind: "custom_style", subject: "moustache" } });

    const validJson = JSON.stringify({
      head: {
        fills: [{ d: "M21 14 c2 -20 13 -29 29 -29 c16 0 27 9 29 29 q-29 4 -58 0 z", fill: "steel" }],
        strokes: [
          { d: "M21 14 c2 -20 13 -29 29 -29 c16 0 27 9 29 29", cls: "trait-steel", w: 2.9 },
          { d: "M22 2 c-14 -4 -19 -17 -12 -28", cls: "trait-ink", w: 2.8 },
        ],
      },
      face: { eyes: "neutral", mouth: "grin", brows: "focus" },
    });
    const defs = parseCustomAccessoryJson(validJson, "viking");
    expect(defs).toHaveLength(1);
    const next = applyTraitAccessoryAction({ kind: "custom", defs, clearOthers: true });
    expect(next.head).toMatch(/^custom-head-/);
    expect(resolveOutfitDef(next, "head")?.strokes).toHaveLength(2);

    // Reject XSS / script injection / out-of-bounds paths
    const evilJson = JSON.stringify({
      head: { strokes: [{ d: 'M0 0"><script>alert(1)</script>', cls: "trait-ink", w: 2.5 }] },
      eyes: { strokes: [{ d: "M9999 9999 L0 0", cls: "trait-ink", w: 2.5 }] },
    });
    expect(parseCustomAccessoryJson(evilJson, "evil")).toHaveLength(0);
  });

  it("routes 'Check mes mails, visualise-moi ça' via AI-first router and rescues offline without passive chat", async () => {
    // AI-first: never intercepted by web or passive chat
    expect(classifyDesktopPrompt("Check mes mails, visualise-moi ça", "fr").kind).toBe("chat");
    expect(routeOutilPrompt("Check mes mails, visualise-moi ça", { lang: "fr", connectedPlugins: [] }).kind).toBe("plugin");
    expect(offlineFallbackDesktopIntent("Check mes mails, visualise-moi ça", "fr")).toEqual({ kind: "tool", toolId: "gmail" });

    // Linked + real AI response -> silent visual OpenUI dispatch
    link("gmail");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("[OPEN:gmail]", { status: 200, headers: { "Content-Type": "text/plain" } }),
    );
    try {
      const { env, calls } = createTestEnv();
      executeDesktopPrompt("Check mes mails, visualise-moi ça", "", env);
      await vi.waitFor(() => expect(calls.openUi).toHaveLength(1));
      expect(calls.cannot).toHaveLength(0);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("routes broad drawing, tables, planning, budgets, comparisons via AI-first + offline rescue silently", () => {
    const richPrompts = [
      "Visualise-moi mes tâches de la semaine",
      "Fais-moi un tableau comparatif iPhone vs Pixel",
      "Fais-moi un planning de lancement produit",
      "Crée un budget vacances",
      "Compare Paris vs Lyon vs Bordeaux",
    ];
    for (const p of richPrompts) {
      expect(classifyDesktopPrompt(p, "fr").kind, p).toBe("chat");
      expect(offlineFallbackDesktopIntent(p, "fr")?.kind, p).toBe("draw");
    }

    // Pomodoro -> KitchenTimer 25 min
    const pom = routeOutilPrompt("Lance un pomodoro", { lang: "fr" });
    expect(pom.kind).toBe("tool");
    if (pom.kind === "tool") {
      expect(pom.toolIds[0]).toBe("minuteur");
      expect(pom.code).toContain("25");
      expect(pom.code).toContain("Pomodoro");
    }
  });

  it("stays silent on greetings ('Bonjour', 'Merci') and ONLY speaks on impossible/refused requests", () => {
    const greet = createTestEnv();
    executeDesktopPrompt("Bonjour", "", greet.env);
    expect(greet.calls.cannot).toHaveLength(0);
    expect(greet.calls.cues).toContain("wink");

    const refusal = createTestEnv();
    executeDesktopPrompt("Supprime mes fichiers", "", refusal.env);
    expect(refusal.calls.cannot).toHaveLength(1);
    expect(refusal.calls.cannot[0]?.tone).toBe("cannot");
    expect(refusal.calls.cues).toContain("oops");
  });

  it("parses [STYLE_SVG:{...}] directly from the Action-First AI router and rescues visual prompts", () => {
    const tag = `[STYLE_SVG:{"head":{"strokes":[{"d":"M20 14 L50 -20 L80 14","cls":"trait-amber","w":2.8}]}}]`;
    const parsed = parseCompanionAction(tag, "mets-toi un chapeau pointu");
    expect(parsed.action?.kind).toBe("style");
    expect(parsed.cannot).toBe(false);

    const rescuedViz = parseCompanionAction("Voici un aperçu de tes données.", "Visualise-moi ça en tableau");
    expect(rescuedViz.action).toEqual({ kind: "draw", prompt: "Visualise-moi ça en tableau" });
  });

  it("bypasses the 1st LLM router on unambiguous single-tool asks ('Kitchen timer for pasta 10 minutes') without equipping stopwatch", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const { env, calls } = createTestEnv({ lang: "en" });
      executeDesktopPrompt("Kitchen timer for pasta 10 minutes", "", env);
      expect(calls.openUi).toEqual([{ prompt: "Kitchen timer for pasta 10 minutes", ctx: undefined, mode: "auto", targetToolId: "minuteur" }]);
      expect(getTraitOutfit().hand).toBeNull();
      expect(calls.cannot).toHaveLength(0);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("bypasses the 1st LLM router for all 6 Home starters (EN/FR) and unambiguous A vs B comparisons", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const expected = [
        { mode: "auto", targetToolId: "addition" },
        { mode: "auto", targetToolId: "habitudes" },
        { mode: "notebook", targetToolId: undefined },
      ] as const;
      for (const lang of ["en", "fr"] as const) {
        HOME_STARTER_PROMPTS[lang].forEach((prompt, idx) => {
          const { env, calls } = createTestEnv({ lang });
          executeDesktopPrompt(prompt, "", env);
          expect(calls.openUi, prompt).toEqual([{ prompt, ctx: undefined, ...expected[idx]! }]);
          expect(calls.cannot, prompt).toHaveLength(0);
        });
      }
      const { env, calls } = createTestEnv({ lang: "en" });
      executeDesktopPrompt("Rent vs Buy", "", env);
      expect(calls.openUi).toEqual([{ prompt: "Rent vs Buy", ctx: undefined, mode: "rich", targetToolId: undefined }]);
      expect(consumeOfflinePromptHint("Rent vs Buy")).toBe(false);
      expect(consumeOfflinePromptHint(HOME_STARTER_PROMPTS.en[0]!)).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("never retries HTTP 429, 401, or 403 on ambiguous prompts or companion replies and emits toast without duplicate bubble", async () => {
    for (const status of [429, 401, 403] as const) {
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("err", { status }));
      const fakeWindow = new EventTarget(); const toasts: string[] = [];
      vi.stubGlobal("window", fakeWindow);
      fakeWindow.addEventListener(LIVE_ERROR_EVENT, (e) => { toasts.push((e as CustomEvent<{ message: string }>).detail.message); });
      try {
        const { env, calls } = createTestEnv({ lang: "fr" });
        executeDesktopPrompt("Aide-moi à y voir plus clair sur mes priorités", "", env);
        await vi.waitFor(() => expect(toasts).toHaveLength(1));
        expect(calls.cannot).toHaveLength(0);
        expect(fetchSpy, `status ${status}`).toHaveBeenCalledTimes(1);
        expect(await fetchCompanionReply("Aide-moi à y voir plus clair sur mes priorités", "fr")).toMatch(/^\[CANNOT\]/);
        expect(fetchSpy, `reply status ${status}`).toHaveBeenCalledTimes(2);
      } finally { vi.unstubAllGlobals(); fetchSpy.mockRestore(); }
    }
  });

  it("makes strictly zero fetch calls in offline ('On this device') mode even on ambiguous prompts and custom styles", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const amb = createTestEnv({ lang: "fr", offline: true });
      executeDesktopPrompt("Aide-moi à y voir plus clair sur mes priorités", "", amb.env);
      expect(amb.calls.cannot).toHaveLength(1);
      const style = createTestEnv({ lang: "fr", offline: true });
      executeDesktopPrompt("Mets-toi en viking", "", style.env);
      expect(getTraitOutfit().head || getTraitOutfit().eyes || getTraitOutfit().hand).toBeTruthy();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("sends follow-ups straight to live OpenUI when hasActiveSurface is true without misrouting to calendar", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const { env, calls } = createTestEnv({ lang: "fr", hasActiveSurface: true });
      executeDesktopPrompt("Ajoute aussi mon boss et décale à 22h30", "", env);
      expect(calls.openUi).toEqual([
        { prompt: "Ajoute aussi mon boss et décale à 22h30", ctx: undefined, mode: "auto", targetToolId: undefined },
      ]);
      expect(calls.openUi[0]?.targetToolId).toBeUndefined();
      expect(calls.cannot).toHaveLength(0);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("routes explicit notebook / meeting-prep asks locally without a flaky AI router round-trip", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const { env, calls } = createTestEnv();
      executeDesktopPrompt("Prépare mes notes de réunion", "", env);
      expect(calls.openUi).toEqual([{ prompt: "Prépare mes notes de réunion", ctx: undefined, mode: "notebook", targetToolId: undefined }]);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("keeps linked connectors from disabling AI action routing on unrelated prompts", async () => {
    link("gmail");
    expect(classifyDesktopPrompt("Mets-toi en princesse", "fr").kind).toBe("accessory");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("[DRAW:Tableau de bord des priorités]", { status: 200, headers: { "Content-Type": "text/plain" } }),
    );
    try {
      const { env, calls } = createTestEnv();
      executeDesktopPrompt("Aide-moi à y voir plus clair sur mes priorités", "", env);
      await vi.waitFor(() => expect(calls.openUi).toHaveLength(1));
      expect(calls.openUi[0]?.mode).toBe("rich");
      expect(calls.cannot).toHaveLength(0);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
