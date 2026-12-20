import { describe, expect, it } from "vitest";
import { isNotebookIntent } from "./notebookIntent";
import { parseFormaProgram } from "./openuiParser";
import { extractOutilArgs } from "./outilsArgsExtract";
import { buildOutilProgram } from "./outilsCatalog";
import { routeOutilPrompt } from "./outilsIntent";
import { ALL_WORKSPACE_IDS, isWorkspacePrompt, routeWorkspacePrompt } from "./workspaceIntent";

const ALL_WS = [...ALL_WORKSPACE_IDS] as const;

describe("workspaceIntent vs personal finance & budgets (FR + EN)", () => {
  it("never hijacks budget, spending, or bare personal-finance prompts into Gmail", () => {
    for (const prompt of [
      "fais mon budget : loyer 900€, mutuelle 60€, salaire 2500€",
      "suivre mes dépenses du mois",
      "loyer 900€, mutuelle 60€, salaire 2500€",
      "électricité 90€, impôts 180€, banque 40€, bail 12 mois",
      "mes factures : électricité 90€, mutuelle 60€",
      "monthly budget: rent $900, insurance $60, salary $2500",
      "track my monthly spending and expenses",
      "my rent, salary, bank fees and tax expenses",
    ]) {
      expect(routeWorkspacePrompt(prompt, { connectedPlugins: ALL_WS }), prompt).toEqual({ kind: "none" });
      expect(isWorkspacePrompt(prompt), prompt).toBe(false);
    }
  });

  it("still routes explicit mail/Gmail finance queries and Drive budget lookups (FR + EN)", () => {
    const frMail = routeWorkspacePrompt("cherche ma facture d'électricité dans mes mails", { connectedPlugins: ALL_WS });
    expect(frMail.kind).toBe("workspace");
    if (frMail.kind === "workspace") {
      expect(frMail.toolIds).toEqual(["gmail"]);
      expect(frMail.code).toContain('GmailStack("archive", "electricite"');
    }
    const frReceived = routeWorkspacePrompt("facture de loyer reçue par mail", { connectedPlugins: ALL_WS });
    expect(frReceived.kind === "workspace" && frReceived.toolIds[0] === "gmail").toBe(true);

    const enMail = routeWorkspacePrompt("find my rent email in Gmail", { connectedPlugins: ALL_WS });
    expect(enMail.kind).toBe("workspace");
    if (enMail.kind === "workspace") {
      expect(enMail.toolIds).toEqual(["gmail"]);
      expect(enMail.code).toContain('"en"');
    }
    const enInbox = routeWorkspacePrompt("check my emails about electricity bills in inbox", { connectedPlugins: ALL_WS });
    expect(enInbox.kind === "workspace" && enInbox.toolIds[0] === "gmail").toBe(true);

    const frDrive = routeWorkspacePrompt("j'ai mis où mon budget ?", { connectedPlugins: ALL_WS });
    expect(frDrive.kind === "workspace" && frDrive.toolIds[0] === "drive").toBe(true);
    const enDrive = routeWorkspacePrompt("where is my budget?", { connectedPlugins: ALL_WS });
    expect(enDrive.kind === "workspace" && enDrive.toolIds[0] === "drive").toBe(true);
  });
});

describe("outilsIntent domain disambiguation (FR + EN)", () => {
  it("arrosage: rejects software/tech crash prompts and accepts botanical prompts", () => {
    for (const negative of [
      "mon script python plante", "le build vite plante", "mon app plante", "le serveur plante",
      "ça plante", "my python script crashes on startup", "build a power plant monitor",
    ]) {
      const r = routeOutilPrompt(negative);
      expect(r.kind === "tool" && r.toolIds.includes("arrosage"), negative).toBe(false);
    }
    for (const positive of [
      "arrosage plantes", "mes plantes d'intérieur", "arroser mon basilic",
      "water my plants", "my indoor plants schedule", "plant watering reminder for monstera",
    ]) {
      const r = routeOutilPrompt(positive);
      expect(r.kind, positive).toBe("tool");
      if (r.kind === "tool") expect(r.toolIds, positive).toEqual(["arrosage"]);
    }
  });

  it("menu: rejects UI/navigation menus and accepts meal/weekly menu prompts", () => {
    for (const negative of [
      "menu de navigation", "menu contextuel", "menu CSS pour mon site", "menu UI de l'app",
      "navigation menu", "dropdown menu", "burger menu", "responsive sidebar menu in Tailwind",
    ]) {
      const r = routeOutilPrompt(negative);
      expect(r.kind === "tool" && r.toolIds.includes("menu"), negative).toBe(false);
    }
    for (const positive of [
      "menu de la semaine", "planning des repas de la semaine", "menu du soir",
      "weekly menu", "weekly meal plan", "dinner menu for this week",
    ]) {
      const r = routeOutilPrompt(positive);
      expect(r.kind, positive).toBe("tool");
      if (r.kind === "tool") expect(r.toolIds, positive).toEqual(["menu"]);
    }
  });

  it("prets: rejects bank/mortgage loans and readiness phrases, accepts lent items between friends", () => {
    for (const negative of [
      "prêt immobilier 250k", "prêt bancaire", "prêt auto", "prêt étudiant", "prêt pour la démo",
      "je suis prêt", "mortgage loan calculator", "student loan repayment plan", "car loan 25k over 5 years",
    ]) {
      const r = routeOutilPrompt(negative);
      expect(r.kind === "tool" && r.toolIds.includes("prets"), negative).toBe(false);
    }
    for (const positive of [
      "prêté un livre à Paul", "objets prêtés", "Suivre mes prêts et emprunts",
      "who borrowed my drill", "I lent my book to Maya", "borrowed items tracker",
    ]) {
      const r = routeOutilPrompt(positive);
      expect(r.kind, positive).toBe("tool");
      if (r.kind === "tool") expect(r.toolIds, positive).toEqual(["prets"]);
    }
  });

  it("routine: rejects skincare/sport/CI/evening routines and accepts morning routines", () => {
    for (const negative of [
      "routine skincare", "routine sport", "routine CI", "routine du soir",
      "skincare routine", "workout routine", "evening routine", "skincare morning routine",
    ]) {
      const r = routeOutilPrompt(negative);
      expect(r.kind === "tool" && r.toolIds.includes("routine"), negative).toBe(false);
    }
    for (const positive of [
      "routine du matin", "routine matinale départ 08:15", "réveil à 7h",
      "morning routine", "morning routine leaving at 08:00", "wake up time 07:30",
    ]) {
      const r = routeOutilPrompt(positive);
      expect(r.kind, positive).toBe("tool");
      if (r.kind === "tool") expect(r.toolIds, positive).toEqual(["routine"]);
    }
  });
});

describe("outilsArgsExtract accuracy & OpenUI schema compliance (FR + EN)", () => {
  it("enveloppes: preserves 100% of categories including the first item when budget starts the prompt", () => {
    expect(extractOutilArgs("enveloppes", "budget mensuel : loyer 850€, électricité 90€, courses 300€", undefined, "fr"))
      .toEqual({ period: "month", envelopes: ["Loyer:850:850", "Électricité:90:90", "Courses:300:300"] });
    expect(extractOutilArgs("enveloppes", "budget mensuel : vacances 850€, sorties 90€, courses 300€", undefined, "fr"))
      .toEqual({ period: "month", envelopes: ["Vacances:850:850", "Sorties:90:90", "Courses:300:300"] });
    expect(extractOutilArgs("enveloppes", "monthly budget: rent $850, utilities $90, groceries $300", undefined, "en"))
      .toEqual({ period: "month", envelopes: ["Rent:850:850", "Utilities:90:90", "Groceries:300:300"] });
    expect(extractOutilArgs("enveloppes", "Budget: food $400, transit $120", undefined, "en"))
      .toEqual({ envelopes: ["Food:400:400", "Transit:120:120"] });
  });

  it("addition: extracts 0..25% tips and split counts for US and FR prompts with 0-error OpenUI", () => {
    const us = extractOutilArgs("addition", "Split $120 dinner 4 ways 15% tip", undefined, "en");
    expect(us).toEqual({ place: "Dinner", people: ["You", "Alex", "Sam", "Maya"], tip: 15, items: ["Dinner:120.00:1,1,1,1"] });
    expect(parseFormaProgram(buildOutilProgram("addition", "en", us)).meta.errors).toEqual([]);

    const fr = extractOutilArgs("addition", "partage 84€ entre 4 amis avec 15% de pourboire", undefined, "fr");
    expect(fr).toEqual({ place: "Addition", people: ["Toi", "Alex", "Sam", "Maya"], tip: 15, items: ["Addition:84.00:1,1,1,1"] });
    expect(parseFormaProgram(buildOutilProgram("addition", "fr", fr)).meta.errors).toEqual([]);

    for (const [prompt, expected] of [
      ["Split $60 lunch 0% tip", 0], ["Split $60 lunch 5% tip", 5], ["Split $60 lunch 12% tip", 12],
      ["Split $60 lunch 18% tip", 18], ["Split $60 lunch 20% tip", 20], ["Split $60 lunch 30% tip", 25],
    ] as const) {
      expect(extractOutilArgs("addition", prompt, undefined, "en").tip, prompt).toBe(expected);
    }
  });

  it("minuteur: parses hours, compound durations, seconds, and 1m30 clamped to KitchenTimer [1, 60] bounds", () => {
    const cases: ReadonlyArray<readonly [string, number]> = [
      ["minuteur 1h30", 60], ["minuteur 1 h 30", 60], ["timer 1h15", 60], ["timer 2h", 60], ["minuteur 0h45", 45],
      ["minuteur 90 secondes", 2], ["timer 90s", 2], ["timer 45 sec", 1], ["minuteur 1m30", 2], ["set a 1m30 timer for tea", 2],
    ];
    for (const [prompt, expectedMin] of cases) {
      const args = extractOutilArgs("minuteur", prompt, undefined, "en");
      expect(args.minutes, prompt).toBe(expectedMin);
      expect(parseFormaProgram(buildOutilProgram("minuteur", "en", args)).meta.errors, prompt).toEqual([]);
    }
    expect(extractOutilArgs("minuteur", "set a 1m30 timer for tea", undefined, "en").title).toBe("Tea");
  });

  it("notebookIntent: honors explicit MacBook/currency notebooks and leaves checklists unhijacked", () => {
    expect(isNotebookIntent("carnet de notes sur mon MacBook M3")).toBe(true);
    expect(isNotebookIntent("notebook about MacBook prices €1500")).toBe(true);
    expect(isNotebookIntent("fais une checklist")).toBe(false);
    expect(isNotebookIntent("make a checklist")).toBe(false);
  });
});
