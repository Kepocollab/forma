import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveMonidSubject } from "@/engine/monidContext";
import type { LinkProvider } from "./linkProviders";
import { buildLinkedDrawContext, detectUnambiguousLinkDraw, type LinkDrawSnapshot } from "./linkDrawIntent";
import { markLayout, PIN, type Box } from "./repereGeometry";
import { captureWindowSnapshot, drawContext, formatBlocksForPrompt, type LiveMark } from "./reperesCapture";
import { setRealWindows } from "./windowTargets";

const mockProvider = vi.hoisted(() => vi.fn<(id: string | null) => LinkProvider | undefined>(() => undefined));
vi.mock("./linkProviders", async (orig) => {
  const actual = await orig<typeof import("./linkProviders")>();
  return { ...actual, providerOf: (id: string | null) => mockProvider(id) ?? actual.providerOf(id) };
});

class FakeCustomEvent<T = unknown> {
  readonly type: string;
  readonly detail: T | undefined;
  constructor(type: string, init?: { detail?: T }) { this.type = type; this.detail = init?.detail; }
}

const SAMPLE_SNAP: LinkDrawSnapshot = {
  title: "Sony WH-1000XM5 Casque Bluetooth — Amazon.fr",
  app: "Google Chrome",
  blocks: [
    { text: "Sony WH-1000XM5 Casque Bluetooth sans fil à réduction de bruit" },
    { text: "249,00 € · Livraison gratuite" },
    { text: "4,6 sur 5 étoiles · 12 480 évaluations" },
  ],
};

describe("detectUnambiguousLinkDraw", () => {
  it.each([
    "c'est quoi cette page ?",
    "résume cet article",
    "explique ce paragraphe",
    "où est le menu ?",
    "combien coûte ce produit sur la page ?",
    "t'en penses quoi ?",
    "c'est bien ?",
    "fais un point sur cette page",
    "y a-t-il des erreurs ?",
    "aide-moi pour ce soir",
    "organise ma journée",
    "analyse cette fenêtre",
    "traduis ce texte",
    "what is on this page?",
    "summarize this document",
  ])("keeps plain or ambiguous question %s in linked repères Q&A", (q) => {
    expect(detectUnambiguousLinkDraw(q, SAMPLE_SNAP, "fr")).toBeNull();
  });

  it.each([
    "c'est quoi ton avis sur ce mail ?",
    "explique l'avis de confidentialité",
    "c'est quoi cet avis d'échéance ?",
    "avis sur ma PR ?",
    "summarize the reviews on this PR",
    "check my code review comments here",
    "c'est quoi l'actu de cette page ?",
    "c'est quoi cette vidéo youtube ?",
    "resume ce tiktok",
    "est-ce que c'est une review de code ?",
    "should i rent or buy this place?",
    "should i buy this apartment?",
    "j'ai fait git push mais ça marche pas",
    "pk ma pr est rouge",
    "mon dépôt github a une erreur",
    "c'est un conflit de merge",
    "je comprends pas ce git diff",
    "pk le minuteur sonne pas",
    "le timer est bloqué",
    "ce prix au kilo est cher",
    "ouvre l'enveloppe",
    "l'enveloppe budgétaire",
    "j'ai déjà acheté la liste de courses",
    "mon carnet est vide",
    "c'est faux dans mon bloc-notes",
    "j'ai ajouté ça dans mon carnet",
    "ouvre le menu",
    "prépare-moi un truc quand je suis prêt",
    "pk ça plante",
    "en gros je fais quoi là",
    "fais un recap quick en 3 bullet points stp",
    "pk tu dis ça ? montre moi où c'est écrit",
    "wait is this good?",
    "whats broken here",
    "sum this up",
    "fix that",
    "tldr",
    "is this actually worth it?",
  ])("rejects false-positive Q&A / diagnostic / statement hijack: %s", (q) => {
    expect(detectUnambiguousLinkDraw(q, SAMPLE_SNAP, "fr")).toBeNull();
  });

  it("routes unambiguous Monid asks on a linked page (FR/EN + reviews > youtube trend)", () => {
    expect(detectUnambiguousLinkDraw("avis Monid sur ce produit", SAMPLE_SNAP, "fr")?.targetToolId).toBe("monid-review");
    expect(detectUnambiguousLinkDraw("meilleur prix pour ce casque ?", SAMPLE_SNAP, "fr")?.targetToolId).toBe("monid-review");
    expect(detectUnambiguousLinkDraw("tendances TikTok sur ce sujet", SAMPLE_SNAP, "fr")?.targetToolId).toBe("monid-trend");
    expect(detectUnambiguousLinkDraw("veille Monid sur cette marque", SAMPLE_SNAP, "fr")?.targetToolId).toBe("monid-signal");
    expect(detectUnambiguousLinkDraw("ça buzz sur tiktok ce truc ou c mort ?", SAMPLE_SNAP, "fr")?.targetToolId).toBe("monid-trend");
    expect(detectUnambiguousLinkDraw("check tiktok trends on this topic", SAMPLE_SNAP, "en")?.targetToolId).toBe("monid-trend");
    expect(detectUnambiguousLinkDraw("check les reviews youtube de ce micro stp", SAMPLE_SNAP, "fr")?.targetToolId).toBe("monid-review");
    expect(detectUnambiguousLinkDraw("check reviews on this", SAMPLE_SNAP, "en")?.targetToolId).toBe("monid-review");
    const en59 = detectUnambiguousLinkDraw("check les avis et fais un quick note dessus", SAMPLE_SNAP, "en");
    expect(en59?.targetToolId).toBe("monid-review");
    expect(resolveMonidSubject("check les avis et fais un quick note dessus", "monid-review", en59?.context)).toBe("Sony WH-1000XM5");
  });

  it("routes casual FR/EN/typo/franglais drawn tools, notebooks, Git, Workspace & rich surfaces", () => {
    expect(detectUnambiguousLinkDraw("fais-moi un carnet de notes sur cette page", SAMPLE_SNAP, "fr")?.mode).toBe("notebook");
    expect(detectUnambiguousLinkDraw("mets les étapes en checklist stp", SAMPLE_SNAP, "fr")?.mode).toBe("rich");
    expect(detectUnambiguousLinkDraw("sors moi une checkilst avant que je vide la corbeille", SAMPLE_SNAP, "fr")?.mode).toBe("rich");
    expect(detectUnambiguousLinkDraw("jot these ideas down in a quick note", SAMPLE_SNAP, "en")?.mode).toBe("notebook");
    expect(detectUnambiguousLinkDraw("fais un compte rendu propre ds un bloc notes stp", SAMPLE_SNAP, "fr")?.mode).toBe("notebook");

    expect(detectUnambiguousLinkDraw("minuteur 10 min", SAMPLE_SNAP, "fr")?.targetToolId).toBe("minuteur");
    expect(detectUnambiguousLinkDraw("resume vite fait et mets un minuteur 15min", SAMPLE_SNAP, "fr")?.targetToolId).toBe("minuteur");
    expect(detectUnambiguousLinkDraw("set a 15m tmer pls", SAMPLE_SNAP, "en")?.targetToolId).toBe("minuteur");
    expect(detectUnambiguousLinkDraw("trace une liste de courses avec cette recette", SAMPLE_SNAP, "fr")?.targetToolId).toBe("courses");
    expect(detectUnambiguousLinkDraw("turn this recipe into a shopping list", SAMPLE_SNAP, "en")?.targetToolId).toBe("courses");
    expect(detectUnambiguousLinkDraw("add these to my grocery list", SAMPLE_SNAP, "en")?.targetToolId).toBe("courses");
    expect(detectUnambiguousLinkDraw("adapte la recete pr 6 pers stp", SAMPLE_SNAP, "fr")?.targetToolId).toBe("recette");
    expect(detectUnambiguousLinkDraw("partage 94e a 4 avec ce qu'on a note la", SAMPLE_SNAP, "fr")?.targetToolId).toBe("addition");
    expect(detectUnambiguousLinkDraw("split this bill 3 ways w/ 10% tip", SAMPLE_SNAP, "en")?.targetToolId).toBe("addition");
    expect(detectUnambiguousLinkDraw("calcule le pri o kilo entre les 2 paquets la", SAMPLE_SNAP, "fr")?.targetToolId).toBe("kilo");
    expect(detectUnambiguousLinkDraw("prepare moi un planning d'arrosage pr mes plantes", SAMPLE_SNAP, "fr")?.targetToolId).toBe("arrosage");

    const combo = detectUnambiguousLinkDraw("fais-moi un carnet et un minuteur 10 min", SAMPLE_SNAP, "fr");
    expect(combo?.mode).toBe("auto");
    expect(combo?.targetToolId).toBeUndefined();
    expect(detectUnambiguousLinkDraw("fais moi un carnet et une liste de courses ac cette recette", SAMPLE_SNAP, "fr")?.mode).toBe("auto");

    expect(detectUnambiguousLinkDraw("ouvre la fiche de ce dépôt GitHub", SAMPLE_SNAP, "fr")?.targetToolId).toBe("gh-depot");
    expect(detectUnambiguousLinkDraw("open this github repo card", SAMPLE_SNAP, "en")?.targetToolId).toBe("gh-depot");
    expect(detectUnambiguousLinkDraw("open ci checks for acme/demo-app", SAMPLE_SNAP, "en")?.targetToolId).toBe("gh-ci");
    expect(detectUnambiguousLinkDraw("montre le diff visuel stp c illisible la", SAMPLE_SNAP, "fr")?.targetToolId).toBe("gh-diff");
    expect(detectUnambiguousLinkDraw("pull up my google calendar for tomorrow", SAMPLE_SNAP, "en")?.targetToolId).toBe("calendar");

    expect(detectUnambiguousLinkDraw("transforme ces options en tableau comparatif", SAMPLE_SNAP, "fr")?.mode).toBe("rich");
    expect(detectUnambiguousLinkDraw("turn this into a quick table", SAMPLE_SNAP, "en")?.mode).toBe("rich");
    expect(detectUnambiguousLinkDraw("fais un chart de ce pricing", SAMPLE_SNAP, "en")?.mode).toBe("rich");
    expect(detectUnambiguousLinkDraw("fais moi un ptit truc pour comparer ca", SAMPLE_SNAP, "fr")?.mode).toBe("rich");
    expect(detectUnambiguousLinkDraw("trace moi un budget avec ca", SAMPLE_SNAP, "fr")?.mode).toBe("rich");
    expect(detectUnambiguousLinkDraw("fais moi un grafique avc ces chiffres", SAMPLE_SNAP, "fr")?.mode).toBe("rich");
    expect(detectUnambiguousLinkDraw("sors un ptit dashboard sur ce csv stp", SAMPLE_SNAP, "fr")?.mode).toBe("rich");
    expect(detectUnambiguousLinkDraw("turn ce pricing en chart stp c plus lisible", SAMPLE_SNAP, "fr")?.mode).toBe("rich");
    expect(detectUnambiguousLinkDraw("fais un comparatif des 2 offres et dis moi si c une douille", SAMPLE_SNAP, "fr")?.mode).toBe("rich");
    expect(detectUnambiguousLinkDraw("fais-moi un tableau des abonnements", SAMPLE_SNAP, "fr")?.mode).toBe("rich");
  });

  it.each([
    "montre-moi les erreurs dans la trace",
    "affiche les erreurs de cette page",
    "montre le budget sur cette page",
    "show me the errors in this log",
    "montre moi les chiffres ici",
    "affiche la trace de cette erreur",
    "show me the bugs here",
  ])("keeps passive inspection Q&A %s in linked repères", (q) => {
    expect(detectUnambiguousLinkDraw(q, SAMPLE_SNAP, "fr")).toBeNull();
  });

  it("still allows passive verbs with explicit create/diff/tool targets", () => {
    expect(detectUnambiguousLinkDraw("montre le diff visuel stp c illisible la", SAMPLE_SNAP, "fr")?.targetToolId).toBe("gh-diff");
    expect(detectUnambiguousLinkDraw("affiche moi un tableau comparatif sur cette page", SAMPLE_SNAP, "fr")?.mode).toBe("rich");
    expect(detectUnambiguousLinkDraw("montre-moi le dashboard ici", SAMPLE_SNAP, "fr")?.mode).toBe("rich");
    expect(detectUnambiguousLinkDraw("trace moi un budget avec ca", SAMPLE_SNAP, "fr")?.mode).toBe("rich");
  });

  it("deduplicates, appends snap.extra, skips real boilerplate, and redacts title/place/extra", () => {
    const fakeKey = ["sk", "proj", "0123456789abcdef"].join("-");
    const ctx = buildLinkedDrawContext({
      title: `Recette Crêpes ${fakeKey}`,
      app: "Safari",
      extra: "Fenêtre réelle : Safari — Test\nRéponds uniquement à partir des blocs fournis\n100 g sucre\n250g farine",
      blocks: [{ text: "250g farine" }, { text: "250g farine" }, { text: "3 oeufs" }],
    });
    expect(ctx).toContain("Recette Crêpes");
    expect(ctx).toContain("250g farine");
    expect(ctx).toContain("3 oeufs");
    expect(ctx).toContain("100 g sucre");
    expect(ctx).not.toContain(fakeKey);
    expect(ctx).not.toContain("Fenêtre réelle");
    expect(ctx).not.toContain("Réponds uniquement");
    expect(ctx.match(/250g farine/g)).toHaveLength(1);
  });

  afterEach(() => { setRealWindows([]); mockProvider.mockReset(); vi.unstubAllGlobals(); });

  it("routes checklist to ChecklistBoard (never notebook) and handles FR/EN linked draw intents vs Q&A", () => {
    const cases: ReadonlyArray<readonly [string, "fr" | "en", "rich" | "notebook"]> = [
      ["fais une checklist des étapes de cette page", "fr", "rich"], ["make a checklist from this page", "en", "rich"],
      ["résume cette page en carnet", "fr", "notebook"], ["summarize this page into a notebook", "en", "notebook"],
      ["compare les 2 offres de cette page", "fr", "rich"], ["compare the options on this page", "en", "rich"],
      ["extrais les chiffres de cette facture en budget", "fr", "rich"], ["extract the numbers into a budget", "en", "rich"],
      ["liste les tâches de cette page", "fr", "rich"], ["list the tasks on this page", "en", "rich"],
      ["planifie les dates de cette page", "fr", "rich"], ["build a timeline from this page", "en", "rich"],
    ];
    for (const [q, l, mode] of cases) expect(detectUnambiguousLinkDraw(q, SAMPLE_SNAP, l)?.mode).toBe(mode);
    for (const [q, l] of [["explique ce graphique", "fr"], ["qu'est-ce qui cloche ici ?", "fr"], ["compare les 2 la", "fr"], ["what is the total?", "en"], ["explain this chart", "en"], ["compare these two options quickly", "en"]] as const) {
      expect(detectUnambiguousLinkDraw(q, SAMPLE_SNAP, l)).toBeNull();
    }
  });

  it("preserves 100% of Budget_Q4.csv in snap.extra even when DOM has > 20 blocks (FR & EN)", () => {
    const domNoise = Array.from({ length: 26 }, (_, i) => ({ text: `Sidebar item ${i + 1}` }));
    const frCsv = "Contenu de « Budget_Q4.csv » :\nCatégorie,Prévu (€),Réel (€),Écart\nHébergement,120,118,-2\nDesign,480,520,+40\nPolices,90,90,0\nOutils,140,135,-5\nDivers,60,42,-18\nTotal,890,905,+15";
    const enCsv = 'Content of "Budget_Q4.csv":\nCategory,Planned ($),Actual ($),Delta\nHosting,120,118,-2\nDesign,480,520,+40\nTypography,90,90,0\nTools,140,135,-5\nMisc,60,42,-18\nTotal,890,905,+15';
    const ctxFr = buildLinkedDrawContext({ title: "Explorateur", app: "Explorer", blocks: domNoise, extra: frCsv });
    const ctxEn = buildLinkedDrawContext({ title: "Explorer", app: "Explorer", blocks: domNoise, extra: enCsv });
    for (const row of ["Hébergement,120,118,-2", "Polices,90,90,0", "Outils,140,135,-5", "Divers,60,42,-18", "Total,890,905,+15"]) expect(ctxFr).toContain(row);
    for (const row of ["Hosting,120,118,-2", "Typography,90,90,0", "Tools,140,135,-5", "Misc,60,42,-18", "Total,890,905,+15"]) expect(ctxEn).toContain(row);
  });

  it("includes provider.read() & real-window blocks in drawContext(), preserves res.title, maps AXImage to [Visuel], and prevents 1440px pin occlusion", async () => {
    const fakeKey = ["sk", "live", "0123456789abcdef"].join("_");
    const mark: LiveMark = { anchor: "b1", form: "point", tone: "info", title: "Budget", body: "Écart +15 €", el: null, status: "open" };
    mockProvider.mockReturnValueOnce({ place: "Ce PC / Documents", read: () => `Contenu de « Budget_Q4.csv » :\nDesign,480,520,+40\nTotal,890,905,+15\nkey=${fakeKey}` });
    const domCtx = drawContext("explorer", "Explorateur", mark);
    expect(domCtx).toContain("Budget_Q4.csv"); expect(domCtx).toContain("Total,890,905,+15"); expect(domCtx).not.toContain(fakeKey);

    setRealWindows([{ id: "real-77", app: "Numbers", title: "", pid: 99, windowId: 77, x: 100, y: 100, w: 600, h: 420 }]);
    vi.stubGlobal("CustomEvent", FakeCustomEvent);
    vi.stubGlobal("window", {
      setTimeout: (...args: Parameters<typeof setTimeout>) => globalThis.setTimeout(...args),
      clearTimeout: (...args: Parameters<typeof clearTimeout>) => globalThis.clearTimeout(...args),
      dispatchEvent: () => true,
      __TAURI_INTERNALS__: {
        invoke: vi.fn(async () => ({
          trusted: true, reason: "ok", title: "Budget_Q4.csv — Numbers",
          blocks: [{ id: "ax1", text: "Revenue chart", x: 20, y: 60, w: 200, h: 120, role: "AXImage" }, { id: "ax2", text: "Total,890,905,+15", x: 20, y: 200, w: 200, h: 24, role: "AXStaticText" }],
        })),
      },
    });
    const snap = await captureWindowSnapshot("real-77", "Numbers", "en");
    expect(snap?.win.title).toBe("Budget_Q4.csv — Numbers"); expect(snap?.title).toBe("Budget_Q4.csv — Numbers");
    expect(formatBlocksForPrompt(snap!.blocks, "en")).toContain("[b1] [Visuel] Revenue chart");
    const realCtx = drawContext("real-77", "Numbers", mark);
    expect(realCtx).toContain("Budget_Q4.csv — Numbers"); expect(realCtx).toContain("Total,890,905,+15");

    const hits = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    const chrome1440: Box = { x: 230, y: 96, w: 960, h: 660 }, osm: Box = { x: 520, y: 420, w: 96, h: 86 }, wiki: Box = { x: 624, y: 420, w: 96, h: 86 };
    const p1 = markLayout("el", osm, chrome1440).pin!, p2 = markLayout("el", wiki, chrome1440).pin!;
    const pb1: Box = { x: p1.x, y: p1.y, w: PIN, h: PIN }, pb2: Box = { x: p2.x, y: p2.y, w: PIN, h: PIN };
    expect(p1.y + PIN).toBeLessThanOrEqual(osm.y - 3); expect(p2.y + PIN).toBeLessThanOrEqual(wiki.y - 3);
    expect(hits(pb1, osm) || hits(pb1, wiki) || hits(pb2, osm) || hits(pb2, wiki)).toBe(false);
  });
});
