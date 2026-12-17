import { createParser, parseExpression, split, tokenize } from "@openuidev/lang-core";
import { describe, expect, it } from "vitest";
import { formaLibrary } from "@/openui/library";
import {
  ALL_WORKSPACE_IDS, WORKSPACE_META, buildMultiWorkspaceProgram, buildWorkspaceProgram,
  isWorkspacePrompt, openWorkspaceToolsInCode, routeWorkspacePrompt, type WorkspaceToolId,
} from "./workspaceIntent";

type Lang = "fr" | "en";
type Filter = "inbox" | "unread" | "archive" | "trash" | "spam" | "all";
const ALL = [...ALL_WORKSPACE_IDS] as const;

function routed(prompt: string, connected: readonly string[] = ALL) {
  const result = routeWorkspacePrompt(prompt, { connectedPlugins: connected });
  expect(result.kind, prompt).toBe("workspace");
  if (result.kind !== "workspace") throw new Error(`expected workspace for ${prompt}`);
  return result;
}

function expectSingle(prompt: string, toolId: WorkspaceToolId, call: string) {
  const result = routed(prompt);
  const meta = WORKSPACE_META[toolId];
  expect(result.toolIds, prompt).toEqual([toolId]);
  expect(result.title, prompt).toBe(meta.label);
  expect(result.reply, prompt).not.toContain("\n");
  expect(result.code, prompt).toBe([`root = Surface([${meta.stmtId}])`, `${meta.stateVar} = ""`, `${meta.stmtId} = ${call}`].join("\n"));
}

const GMAIL_CASES: ReadonlyArray<readonly [string, Filter, string, Lang?]> = [
  ["qu'est-ce qui se passe aujourd'hui au niveau des mails", "unread", ""],
  ["j'ai des mails ?", "inbox", ""],
  ["qui m'a écrit ?", "inbox", ""],
  ["des nouvelles dans ma boîte ?", "unread", ""],
  ["ai-je des factures à payer ?", "inbox", "facture"],
  ["mail d'Atelier Lumen", "inbox", "lumen"],
  ["mon vol pour Lisbonne", "inbox", "vol"],
  ["mes spams", "spam", ""],
  ["corbeille", "trash", ""],
  ["check my unread emails", "unread", "", "en"],
  ["mes meils", "inbox", ""],
  ["mes archives", "archive", ""],
  ["j'ai reçu quelque chose", "inbox", ""],
  ["quoi de neuf dans ma boîte mail ?", "inbox", ""],
  ["y a quoi dans ma boîte ?", "inbox", ""],
  ["avenant au bail", "inbox", "bail"],
  ["hausse de loyer", "inbox", "loyer"],
  ["remboursement mutuelle Alto", "inbox", "mutuelle"],
  ["alerte banque", "inbox", "banque"],
  ["mail de Sofia", "inbox", "sofia"],
  ["bulletin de salaire dans mes archives", "archive", "salaire"],
  ["ma commande de lampe", "inbox", "lampe"],
  ["échéancier d'électricité", "archive", "electricite"],
  ["colis bloqué", "spam", "colis"],
  ["coloc courses facture", "inbox", "facture"],
  ["tous mes mails", "all", ""],
  ["any new emails?", "unread", "", "en"],
];

const DRIVE_CASES: ReadonlyArray<readonly [string, string, boolean, Lang?]> = [
  ["où est mon CV ?", "cv", true],
  ["mes docs récents", "", false],
  ["j'ai mis où mon budget ?", "budget", true],
  ["mes fichiers sur le cloud", "", false],
  ["ouvre Google Drive", "", false],
  ["mon portfolio", "portfolio", true],
  ["checklist déménagement", "demenagement", true],
  ["where is my spreadsheet?", "", false, "en"],
  ["retrouve mes factures", "factures", true],
  ["montre-moi mon CV", "cv", true],
  ["j'ai un PDF à relire", "", false],
  ["my recent docs", "", false, "en"],
  ["mes études de cas", "etudes de cas", true],
  ["ouvre mon Google Docs", "", false],
  ["j'ai un tableur à finir", "", false],
  ["où sont mes factures ?", "factures", true],
  ["retrouve les notes de budget", "budget", true],
  ["show me my files", "", false, "en"],
];

const CALENDAR_CASES: ReadonlyArray<readonly [string, string, Lang?]> = [
  ["qu'est-ce que j'ai aujourd'hui ?", "2026-12-15"],
  ["j'ai quoi demain ?", "2026-12-16"],
  ["est-ce que je suis libre cet aprèm ?", "2026-12-15"],
  ["c'est quand mon entretien ?", "2026-12-16"],
  ["am I free tomorrow?", "2026-12-16", "en"],
  ["mon planning", "2026-12-15"],
  ["Google Calendar", "2026-12-15"],
  ["mon agenda jeudi", "2026-12-17"],
  ["mes réunions vendredi", "2026-12-18"],
  ["qu'est-ce que j'ai cette semaine ?", "2026-12-15"],
  ["qu'est-ce qui est prévu demain ?", "2026-12-16"],
  ["qu'est-ce qui m'attend aujourd'hui ?", "2026-12-15"],
  ["suis-je libre vendredi ?", "2026-12-18"],
  ["j'ai des créneaux mercredi ?", "2026-12-16"],
  ["mes dispos ?", "2026-12-15"],
  ["what's on my schedule", "2026-12-15", "en"],
  ["any meetings tomorrow", "2026-12-16", "en"],
  ["c'est quand mon déjeuner ?", "2026-12-17"],
  ["qu'est-ce que j'ai samedi ?", "2026-12-19"],
  ["qu'est-ce que j'ai ce week-end ?", "2026-12-19"],
  ["mes rendez-vous", "2026-12-15"],
];

describe("Gmail intent coverage", () => {
  it.each(GMAIL_CASES)("routes %s", (...args) => {
    const [prompt, filter, query, lang] = args as [string, Filter, string, Lang?];
    const codeLang = lang ?? "fr";
    expectSingle(prompt, "gmail", `GmailStack(${JSON.stringify(filter)}, ${JSON.stringify(query)}, $stGmail, ${JSON.stringify(codeLang)})`);
  });
});

describe("Google Drive intent coverage", () => {
  it.each(DRIVE_CASES)("routes %s", (...args) => {
    const [prompt, query, focusFirst, lang] = args as [string, string, boolean, Lang?];
    const codeLang = lang ?? "fr";
    expectSingle(prompt, "drive", `DriveTray(${JSON.stringify(query)}, ${focusFirst}, $stDrive, ${JSON.stringify(codeLang)})`);
  });
});

describe("Google Calendar intent coverage", () => {
  it.each(CALENDAR_CASES)("routes %s", (...args) => {
    const [prompt, day, lang] = args as [string, string, Lang?];
    const codeLang = lang ?? "fr";
    expectSingle(prompt, "calendar", `CalendarPlanner(${JSON.stringify(day)}, $stCalendar, ${JSON.stringify(codeLang)})`);
  });
});

describe("multi-tool briefings", () => {
  it("draws Gmail + Calendar for briefing prompts", () => {
    for (const prompt of ["fais le point sur ma journée", "briefing du matin", "mon briefing", "résume ma journée"]) {
      const result = routed(prompt);
      expect(result.toolIds, prompt).toEqual(["gmail", "calendar"]);
      expect(result.title, prompt).toBe("Gmail · Google Calendar");
      expect(result.code, prompt).toContain("root = Surface([wGmail, wCalendar])");
      expect(result.code, prompt).toContain('wGmail = GmailStack("inbox", "", $stGmail, "fr")');
      expect(result.code, prompt).toContain('wCalendar = CalendarPlanner("2026-12-15", $stCalendar, "fr")');
      expect(result.code, prompt).toContain('$stGmail = ""');
      expect(result.code, prompt).toContain('$stCalendar = ""');
    }
  });

  it("preserves mentioned order and adds Drive for all-workspace prompts", () => {
    expect(routed("mes mails et mon agenda").toolIds).toEqual(["gmail", "calendar"]);
    expect(routed("mon agenda et mes mails").toolIds).toEqual(["calendar", "gmail"]);
    expect(routed("mes mails et mon drive").toolIds).toEqual(["gmail", "drive"]);
    const all = routed("tout mon Google Workspace");
    expect(all.toolIds).toEqual(["gmail", "drive", "calendar"]);
    expect(all.code).toContain("root = Surface([wGmail, wDrive, wCalendar])");
    expect(all.code).toContain('$stDrive = ""');
    expect(routed("Google Workspace").toolIds).toEqual(["gmail", "drive", "calendar"]);
  });

  it("draws only connected tools when the workspace is partially linked", () => {
    const partial = routed("tout mon Google Workspace", ["gmail", "calendar"]);
    expect(partial.toolIds).toEqual(["gmail", "calendar"]);
    expect(partial.code).not.toContain("DriveTray(");
    expect(partial.code).not.toContain("$stDrive");
    expect(routed("fais le point sur ma journée", ["gmail"]).code).toContain("GmailStack(");
    const calendarOnly = routed("mes mails et mon planning", ["calendar"]);
    expect(calendarOnly.toolIds).toEqual(["calendar"]);
    expect(calendarOnly.code).not.toContain("GmailStack(");
  });

  it("applies each tool's prompt arguments inside multi-tool builds", () => {
    const result = routed("mes spams, où est mon CV et qu'est-ce que j'ai demain ?");
    expect(result.toolIds).toEqual(["gmail", "drive", "calendar"]);
    expect(result.code).toContain('wGmail = GmailStack("spam", "", $stGmail, "fr")');
    expect(result.code).toContain('wDrive = DriveTray("cv", true, $stDrive, "fr")');
    expect(result.code).toContain('wCalendar = CalendarPlanner("2026-12-16", $stCalendar, "fr")');
  });
});

describe("disconnected plugins", () => {
  it("returns OutilPluginPrompt when none of the detected tools are linked", () => {
    const gmail = routeWorkspacePrompt("mes mails");
    expect(gmail.kind).toBe("plugin");
    if (gmail.kind !== "plugin") return;
    expect(gmail).toMatchObject({ plugin: "Gmail", toolId: "gmail", title: "Gmail", reply: "Connecte Gmail pour utiliser ces données ici." });
    expect(gmail.code).toBe('root = Surface([pluginCard])\npluginCard = OutilPluginPrompt("Gmail", "Connecte Gmail pour utiliser ces données ici.", "fr")');
    expect(routeWorkspacePrompt("où est mon CV ?")).toMatchObject({ kind: "plugin", toolId: "drive", plugin: "Google Drive", title: "Google Drive" });
    expect(routeWorkspacePrompt("mon agenda jeudi")).toMatchObject({ kind: "plugin", toolId: "calendar", plugin: "Google Calendar", title: "Google Calendar" });
    expect(routeWorkspacePrompt("fais le point sur ma journée")).toMatchObject({ kind: "plugin", toolId: "gmail", plugin: "Gmail" });
  });

  it("speaks English and accepts label-form connected plugins", () => {
    const en = routeWorkspacePrompt("check my unread emails");
    expect(en.kind).toBe("plugin");
    if (en.kind !== "plugin") return;
    expect(en.reply).toBe("Connect Gmail to use that data here.");
    expect(en.code).toContain('OutilPluginPrompt("Gmail", "Connect Gmail to use that data here.", "en")');
    const labelled = routeWorkspacePrompt("ouvre Google Drive", { connectedPlugins: ["Google Drive"] });
    expect(labelled.kind).toBe("workspace");
    if (labelled.kind === "workspace") expect(labelled.code).toContain('DriveTray("", false, $stDrive, "fr")');
    const forced = routeWorkspacePrompt("mes mails", { lang: "en", connectedPlugins: ["gmail"] });
    expect(forced.kind === "workspace" && forced.code.includes('"en"')).toBe(true);
  });
});

describe("non-regression guardrails", () => {
  it.each([
    "envoie un mail à Alex",
    "send an email to Léa",
    "supprime mes mails",
    "delete my files",
    "fais un virement de 200 €",
    "menu de la semaine",
    "routine du matin",
    "minuteur 5 min",
    "enveloppes budget de la semaine",
    "quand partir",
    "liste de courses",
    "planning des repas",
    "mon planning de projet",
    "calendrier d'arrosage",
  ])("never hijacks %s", (prompt) => {
    expect(routeWorkspacePrompt(prompt, { connectedPlugins: ALL })).toEqual({ kind: "none" });
    expect(isWorkspacePrompt(prompt)).toBe(false);
  });

  it("detects workspace intent regardless of connection", () => {
    for (const prompt of ["mes mails", "où est mon CV ?", "mon agenda", "fais le point sur ma journée", "tout mon Google Workspace", "check my unread emails"]) {
      expect(isWorkspacePrompt(prompt), prompt).toBe(true);
    }
  });
});

describe("program builders and metadata", () => {
  it("exposes exact metadata for the three workspace tools", () => {
    expect(ALL_WORKSPACE_IDS).toEqual(["gmail", "drive", "calendar"]);
    expect(WORKSPACE_META.gmail).toEqual({ id: "gmail", component: "GmailStack", label: "Gmail", stmtId: "wGmail", stateVar: "$stGmail" });
    expect(WORKSPACE_META.drive).toEqual({ id: "drive", component: "DriveTray", label: "Google Drive", stmtId: "wDrive", stateVar: "$stDrive" });
    expect(WORKSPACE_META.calendar).toEqual({ id: "calendar", component: "CalendarPlanner", label: "Google Calendar", stmtId: "wCalendar", stateVar: "$stCalendar" });
  });

  it("builds valid single programs with defaults, FR/EN and safe arg fallbacks", () => {
    expect(buildWorkspaceProgram("gmail")).toBe([
      "root = Surface([wGmail])",
      '$stGmail = ""',
      'wGmail = GmailStack("inbox", "", $stGmail, "fr")',
    ].join("\n"));
    expect(buildWorkspaceProgram("gmail", "en", { filter: "unread", query: "facture" })).toContain('GmailStack("unread", "facture", $stGmail, "en")');
    expect(buildWorkspaceProgram("gmail", "fr", { filter: "nope" })).toContain('GmailStack("inbox", "", $stGmail, "fr")');
    expect(buildWorkspaceProgram("drive", "fr", { query: "cv" })).toContain('DriveTray("cv", true, $stDrive, "fr")');
    expect(buildWorkspaceProgram("drive", "fr", { query: "cv", focusFirst: false })).toContain('DriveTray("cv", false, $stDrive, "fr")');
    expect(buildWorkspaceProgram("calendar", "en", { day: "2026-12-18" })).toContain('CalendarPlanner("2026-12-18", $stCalendar, "en")');
    expect(buildWorkspaceProgram("calendar", "fr", { day: "2030-01-01" })).toContain('CalendarPlanner("2026-12-15", $stCalendar, "fr")');
  });

  it("dedupes multi-tool ids, handles empty input and lists open tools", () => {
    const code = buildMultiWorkspaceProgram(["gmail", "gmail", "drive"], "en");
    expect(code).toContain("root = Surface([wGmail, wDrive])");
    expect(code.match(/\$stGmail = ""/g)).toHaveLength(1);
    expect(openWorkspaceToolsInCode(code)).toEqual(["gmail", "drive"]);
    const all = buildMultiWorkspaceProgram(["gmail", "drive", "calendar"], "fr", "mes spams, mon CV, demain");
    expect(all).toContain('wCalendar = CalendarPlanner("2026-12-16", $stCalendar, "fr")');
    expect(openWorkspaceToolsInCode(all)).toEqual(["gmail", "drive", "calendar"]);
    expect(openWorkspaceToolsInCode("root = Surface([])")).toEqual([]);
    expect(buildMultiWorkspaceProgram([], "fr")).toContain("root = Surface([fallbackCard])");
  });
});

describe("OpenUI Lang validity", () => {
  it("emits root-first syntactically valid programs and parses once components are registered", () => {
    const programs = [
      buildWorkspaceProgram("gmail", "fr", { filter: "unread", query: "facture" }),
      buildWorkspaceProgram("drive", "en", { query: "cv", focusFirst: true }),
      buildWorkspaceProgram("calendar", "fr", { day: "2026-12-17" }),
      buildMultiWorkspaceProgram(["gmail", "drive", "calendar"], "fr", "mes spams, mon CV, demain"),
      routed("fais le point sur ma journée").code,
    ];
    const schema = formaLibrary.toJSONSchema();
    const parser = createParser(schema, "Surface");
    const components = Object.keys(formaLibrary.components);
    const registered = ["GmailStack", "DriveTray", "CalendarPlanner"].every((name) => components.includes(name));
    for (const code of programs) {
      const statements = split(tokenize(code));
      expect(statements[0]?.id, code).toBe("root");
      for (const statement of statements) expect(parseExpression(statement.tokens), code).toBeTruthy();
      expect(code, code).toMatch(/^\$st(?:Gmail|Drive|Calendar) = ""$/m);
      if (registered) {
        const parsed = parser.parse(code);
        expect(parsed.meta.errors, code).toEqual([]);
        expect(parsed.meta.unresolved, code).toEqual([]);
        expect(parsed.meta.orphaned, code).toEqual([]);
        expect(parsed.root?.typeName, code).toBe("Surface");
      }
    }
  });
});
