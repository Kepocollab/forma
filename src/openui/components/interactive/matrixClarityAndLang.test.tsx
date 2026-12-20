import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Renderer } from "@openuidev/react-lang";
import { describe, expect, it } from "vitest";
import { FormaHostContext, type FormaHost } from "../../hostContext";
import { formaLibrary } from "../../library";
import { detectOutilLang } from "@/engine/outilsIntent";
import { detectCodeExplicitLang, detectTextLang, extractProgramStringLiterals, resolveSurfaceLang } from "../../surfaceLang";
import { buildDesktopCompareFallback } from "../../desktopCompareFallback";
import { MatrixCandidate, MatrixVerdict } from "./MatrixRows";
import { WeightedSpotlight } from "./WeightedSpotlight";
import { WeightedMatrixContext, type WeightedCandidate, type WeightedCriterion, type WeightedMatrixState } from "./weightedContext";

const hostFor = (lang: "fr" | "en", overrides: Partial<FormaHost> = {}): FormaHost => ({
  workspaceId: "clarity-test", lang, readOnly: false, run: null, progress: null,
  stop: () => undefined, regenerate: () => undefined, ...overrides,
});

const TRAIN_BUS_FR = [
  "root = Surface([head, board])",
  '$pick = ""',
  "$w0 = 65",
  "$w1 = 20",
  "$w2 = 15",
  'head = SurfaceHeader("Train vs Bus", "2 options")',
  'board = WeightedMatrix("Comparatif", $pick, [c0, c1, c2], [o0, o1])',
  'c0 = MatrixCriterion("prix", "Prix", $w0)',
  'c1 = MatrixCriterion("duree", "Durée du trajet", $w1)',
  'c2 = MatrixCriterion("confort", "Confort", $w2)',
  'o0 = MatrixCandidate("train", "Train", "58 € · 2h", [45, 92, 84], "Rapide et direct", "Billet plus cher", "", @Set($pick, "train"))',
  'o1 = MatrixCandidate("bus", "Bus", "19 € · 5h", [95, 38, 52], "Très économique", "Trajet plus long", "", @Set($pick, "bus"))',
].join("\n");

describe("resolveSurfaceLang & detectOutilLang FR/EN parity", () => {
  it("detects French comparison prompts even when app UI defaults to English", () => {
    expect(detectOutilLang("Compare le train et le bus", "en")).toBe("fr");
    expect(detectOutilLang("J’hésite entre le train et le bus", "en")).toBe("fr");
    expect(detectOutilLang("Train vs Bus : prix, durée, confort", "en")).toBe("fr");
    expect(detectOutilLang("Louer vs acheter", "en")).toBe("fr");
    expect(detectOutilLang("MacBook Air contre ThinkPad", "en")).toBe("fr");
    expect(resolveSurfaceLang("Compare le train et le bus", "", "en")).toBe("fr");
  });

  it("recovers French from quoted OpenUI literals on reopened saved creations without being fooled by English component names", () => {
    expect(detectTextLang("Train vs Bus")).toBeNull();
    const literals = extractProgramStringLiterals(TRAIN_BUS_FR);
    expect(literals).not.toContain("WeightedMatrix");
    expect(literals).not.toContain("Surface");
    expect(literals).toContain("Durée du trajet");
    expect(resolveSurfaceLang("Train vs Bus", TRAIN_BUS_FR, "en")).toBe("fr");
    expect(detectCodeExplicitLang('root = Surface([t])\n$s = ""\nt = KitchenTimer("Pâtes", 9, $s, "fr")')).toBe("fr");
    expect(resolveSurfaceLang("Pasta timer", 'root = Surface([t])\n$s = ""\nt = KitchenTimer("Pâtes", 9, $s, "fr")', "en")).toBe("fr");
  });

  it("keeps English prompts, bilingual English homographs, and English fallback matrices strictly in English", () => {
    expect(detectOutilLang("Rent vs Buy", "fr")).toBe("en");
    expect(detectOutilLang("Compare Notion and Linear", "fr")).toBe("en");
    expect(detectOutilLang("Split $78 dinner between Alex and Maya", "fr")).toBe("en");
    expect(detectOutilLang("Morning routine", "fr")).toBe("en");
    expect(detectOutilLang("Meeting notes", "en")).toBe("en");
    expect(detectOutilLang("Release notes", "en")).toBe("en");
    expect(detectOutilLang("PR comment", "en")).toBe("en");
    expect(detectOutilLang("Daily routine", "en")).toBe("en");
    expect(detectOutilLang("Routine du matin", "en")).toBe("fr");
    const enCompare = buildDesktopCompareFallback("Rent vs Buy", "en")!;
    expect(resolveSurfaceLang("Rent vs Buy", enCompare, "en")).toBe("en");
    expect(resolveSurfaceLang("", enCompare, "fr")).toBe("en");
  });
});

describe("WeightedMatrix clarity: Recommended (#1) vs My pick (user choice)", () => {
  it("starts with zero phantom checkmarks on initial render and renders 100% French labels/buttons", () => {
    const surfaceLang = resolveSurfaceLang("Compare le train et le bus", TRAIN_BUS_FR, "en");
    expect(surfaceLang).toBe("fr");

    const ssrHtml = renderToStaticMarkup(
      createElement(
        FormaHostContext.Provider,
        { value: hostFor(surfaceLang) },
        createElement(Renderer, { response: TRAIN_BUS_FR, library: formaLibrary, isStreaming: false }),
      ),
    );
    expect(ssrHtml).toContain("+ Ajouter un critère");
    expect(ssrHtml).toContain("+ Ajouter une option");
    expect(ssrHtml).toContain("Annuler");
    expect(ssrHtml).toContain("Ajouter");
    expect(ssrHtml).not.toContain("Mon choix");
    expect(ssrHtml).not.toContain('aria-pressed="true"');

    const criteria: WeightedCriterion[] = [
      { id: "prix", label: "Prix", weight: 65 },
      { id: "duree", label: "Durée du trajet", weight: 20 },
      { id: "confort", label: "Confort", weight: 15 },
    ];
    const bus: WeightedCandidate = { id: "bus", name: "Bus", meta: "19 € · 5h", scores: [95, 38, 52], highlight: "Très économique", tradeoff: "Trajet plus long" };
    const train: WeightedCandidate = { id: "train", name: "Train", meta: "58 € · 2h", scores: [45, 92, 84], highlight: "Rapide", tradeoff: "Plus cher" };
    const noop = () => undefined;
    const unpickedCtx: WeightedMatrixState = {
      lang: "fr", criterionCount: 3, criteria, candidates: [train, bus], ranked: [bus, train],
      rankedIds: ["bus", "train"], customCandidates: [], normalizedWeights: [0.65, 0.2, 0.15],
      leader: { id: "bus", name: "Bus", score: 77 }, selected: "",
      tippingByCriterion: [[], [], []], selectedDominated: false, hoveredCriterionIndex: null,
      setHoveredCriterionIndex: noop, previewWeights: null, previewRawWeights: null, setPreviewRawWeights: noop,
      select: noop, addCandidate: noop, updateCustomCandidate: noop, removeCustomCandidate: noop,
      applyPreset: noop, registerCriterion: noop, removeCriterion: noop, registerCandidate: noop, removeCandidate: noop,
    };
    const html = renderToStaticMarkup(
      createElement(
        WeightedMatrixContext.Provider,
        { value: unpickedCtx },
        createElement(MatrixVerdict, { name: "Bus", score: 77, lang: "fr", tied: false, picked: null }),
        createElement(MatrixCandidate.component, { props: { ...bus, onSelect: undefined }, renderNode: () => null }),
        createElement(MatrixCandidate.component, { props: { ...train, onSelect: undefined }, renderNode: () => null }),
        createElement(WeightedSpotlight),
      ),
    );

    expect(html).toContain("#1 · Recommandé");
    expect(html).toContain("Recommandé · +17 pts");
    expect(html).toContain("Détail du score &amp; préréglages");
    expect(html).toContain("Équilibrer");
    expect(html).toContain("Écart net");
    expect(html).not.toContain("Mon choix");
    expect(html).not.toContain('aria-pressed="true"');
    expect(html).not.toContain('data-testid="matrix-verdict-pick"');
    for (const leaked of ["Why #1", "Score breakdown", "+ Add criterion", "+ Add option", "Balanced", "Weights", "Restore", "Recommended", "My pick", "Stays #1", "It holds while", "Il tient tant que"]) {
      expect(ssrHtml).not.toContain(leaked);
      expect(html).not.toContain(leaked);
    }
  });

  it("distinguishes Recommandé (Bus #1) from Mon choix (Train #2) unmistakably in header and rows", () => {
    const criteria: WeightedCriterion[] = [
      { id: "prix", label: "Prix", weight: 65 },
      { id: "duree", label: "Durée", weight: 20 },
      { id: "confort", label: "Confort", weight: 15 },
    ];
    const bus: WeightedCandidate = { id: "bus", name: "Bus", meta: "19 € · 5h", scores: [95, 38, 52], highlight: "Très économique", tradeoff: "Trajet plus long" };
    const train: WeightedCandidate = { id: "train", name: "Train", meta: "58 € · 2h", scores: [45, 92, 84], highlight: "Rapide", tradeoff: "Plus cher" };
    const noop = () => undefined;
    const ctx: WeightedMatrixState = {
      lang: "fr", criterionCount: 3, criteria, candidates: [train, bus], ranked: [bus, train],
      rankedIds: ["bus", "train"], customCandidates: [], normalizedWeights: [0.65, 0.2, 0.15],
      leader: { id: "bus", name: "Bus", score: 77 }, selected: "train",
      tippingByCriterion: [[], [], []], selectedDominated: false, hoveredCriterionIndex: null,
      setHoveredCriterionIndex: noop, previewWeights: null, previewRawWeights: null, setPreviewRawWeights: noop,
      select: noop, addCandidate: noop, updateCustomCandidate: noop, removeCustomCandidate: noop,
      applyPreset: noop, registerCriterion: noop, removeCriterion: noop, registerCandidate: noop, removeCandidate: noop,
    };

    const html = renderToStaticMarkup(
      createElement(
        WeightedMatrixContext.Provider,
        { value: ctx },
        createElement(MatrixVerdict, { name: "Bus", score: 77, lang: "fr", tied: false, picked: { id: "train", name: "Train", rank: 2, score: 60 } }),
        createElement(MatrixCandidate.component, { props: { ...bus, onSelect: undefined }, renderNode: () => null }),
        createElement(MatrixCandidate.component, { props: { ...train, onSelect: undefined }, renderNode: () => null }),
        createElement(WeightedSpotlight),
      ),
    );

    expect(html).toContain("#1 · Recommandé");
    expect(html).toContain('data-testid="matrix-verdict-pick"');
    expect(html).toContain("Mon choix :");
    expect(html).toContain("(#2 · 60/100)");
    expect(html).toContain("Recommandé · +17 pts");
    expect(html).toContain('data-testid="matrix-pick-badge">Mon choix<');
    expect(html).toContain("Mettre Train en tête");
    expect(html).toContain("bg-[var(--fg)]");
    expect(html).not.toContain("bg-[var(--ink-data,var(--signal))]");
  });

  it("shows Égalité / Tied instead of Recommandé on a #1 tie and omits redundant pick line when pick === #1", () => {
    const tieFr = renderToStaticMarkup(createElement(MatrixVerdict, { name: "Train", score: 74, lang: "fr", tied: true, picked: null }));
    expect(tieFr).toContain('data-tied="true"');
    expect(tieFr).toContain(">Égalité<");
    expect(tieFr).not.toContain("Recommandé");
    expect(tieFr).not.toContain('data-testid="matrix-verdict-pick"');

    const alignedEn = renderToStaticMarkup(createElement(MatrixVerdict, { name: "Bus", score: 80, lang: "en", tied: false, picked: null }));
    expect(alignedEn).toContain("#1 · Recommended");
    expect(alignedEn).not.toContain('data-testid="matrix-verdict-pick"');
  });

  it("guards toggle-to-unpick against @Set re-writing $pick, clears pick on custom delete, localizes SurfaceHeader badges, and measures AvatarSizeMenu width dynamically", () => {
    const wm = readFileSync(resolve(process.cwd(), "src/openui/components/interactive/WeightedMatrix.tsx"), "utf8");
    expect(wm).toContain('const next = selected === id ? "" : id;');
    expect(wm).toContain("if (next && actionValue) void triggerAction");
    expect(wm).toContain('if (removed && liveSelected === id && canEdit()) setSelected("")');
    expect(wm).toContain('role="group"');
    expect(wm).not.toContain('role="radiogroup"');

    const sh = readFileSync(resolve(process.cwd(), "src/openui/components/blocks/SurfaceHeader.tsx"), "utf8");
    expect(sh).toContain("finalistes");
    expect(sh).toContain('fr ? "Continuer" : "Continue"');

    const avatarMenu = readFileSync(resolve(process.cwd(), "src/components/companion/trait/AvatarSizeMenu.tsx"), "utf8");
    expect(avatarMenu).toContain("const menuW = box.current?.offsetWidth || MENU_W;");
    expect(avatarMenu).toContain("const menuH = box.current?.offsetHeight || MENU_H;");
    expect(avatarMenu).toContain("if (box.current) ro.observe(box.current);");

    const overlay = readFileSync(resolve(process.cwd(), "src/desktop/DesktopOpenUiOverlay.tsx"), "utf8");
    expect(overlay).toContain('resolveSurfaceLang(activePrompt || routingPrompt || "", code, lang)');
    expect(overlay).toContain("sanitizeAndRepair(nextCode, resolveSurfaceLang(lastPromptRef.current, nextCode, lang))");
    expect(overlay).toContain("}, [lang, setStreamGated]);");

    const matrixCss = readFileSync(resolve(process.cwd(), "src/styles/matrix.css"), "utf8");
    expect(matrixCss).toContain("@container (max-width: 26rem)");
    expect(matrixCss).toContain("grid-column: 1 / -1; justify-self: start;");
  });
});
