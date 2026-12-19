import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Renderer, createLibrary, defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { buildLiveStatus, POST } from "../../api/live";
import { parseErrorPayload } from "@/engine/liveShared";
import { extractOutilArgs } from "@/engine/outilsArgsExtract";
import { routeOutilPrompt } from "@/engine/outilsIntent";
import { FormaHostContext, type FormaHost } from "@/openui/hostContext";
import { ShoppingList } from "@/openui/components/outils/maison/ShoppingList";
import { WeeklyEnvelopes } from "@/openui/components/outils/argent/WeeklyEnvelopes";
import { resetOutilBudgetForTests } from "@/openui/components/outils/cadre/outilBudgetStore";
import { setOutilClock } from "@/openui/components/outils/cadre/outilKit";
import { getTraitOutfit, resetTraitOutfit } from "@/components/companion/trait/accessories/traitOutfitStore";
import { executeDesktopPrompt, type CompanionRunnerEnv } from "./companionRunner";
import { classifyDesktopPrompt, offlineFallbackDesktopIntent } from "./companionSpeech";
import { buildLocalFallback } from "./desktopOpenUiHelpers";
import { resolveDesktopToolContext } from "./desktopTools";
import { createInitialFs } from "./explorerFs";
import { formatLiveErrorFallback, LIVE_ERROR_EVENT } from "./liveErrorNotice";

const EagerSurface = defineComponent({
  name: "Surface",
  description: "SSR test surface",
  props: z.object({ children: z.array(z.union([ShoppingList.ref, WeeklyEnvelopes.ref])) }),
  component: ({ props, renderNode }) => createElement("div", null, renderNode(props.children)),
});
const eagerLib = createLibrary({ id: "prod-fix-test", root: "Surface", components: [EagerSurface, ShoppingList, WeeklyEnvelopes] });

function renderSsr(code: string, lang: "fr" | "en", prompt?: string): string {
  const host: FormaHost = {
    workspaceId: "test-prod-fix", lang, currency: "EUR", prompt, readOnly: false,
    run: null, progress: null, stop: () => undefined, regenerate: () => undefined,
  };
  return renderToStaticMarkup(createElement(FormaHostContext.Provider, { value: host }, createElement(Renderer, { response: code, library: eagerLib })));
}

function sseFrames(frames: string[]): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(ctrl) { for (const f of frames) ctrl.enqueue(enc.encode(f)); ctrl.close(); },
  });
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

const PROMO_BLOCKED_SSE = 'event: error\ndata: {"error":{"type":"promotion_blocked","code":"429","message":"You\'ve used today\'s free-model requests."}}\n\n';
const BUDGET_CSV = "Category,Planned,Actual,Delta\nHosting,120,118,-2\nDesign,480,520,+40\nTypography,90,90,0\nTools,140,135,-5\nMisc,60,42,-18\nTotal,890,905,+15";

const savedEnv = { ...process.env };
afterEach(() => {
  process.env = { ...savedEnv };
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

beforeEach(() => {
  resetTraitOutfit();
  resetOutilBudgetForTests();
  setOutilClock(new Date(2026, 11, 19, 12, 0, 0, 0), true);
});

describe("1. Live AI backend: OpenCode DeepSeek V4.1 Flash high-only & SSE error surfacing", () => {
  it("prioritizes OPENCODE_API_KEY + OPENCODE_BASE_URL over THESYS_API_KEY and locks strictly to deepseek-v4.1-flash (high)", async () => {
    const env = { OPENCODE_API_KEY: "test-oc-key", OPENCODE_BASE_URL: "https://api.opencode.ai/v1", THESYS_API_KEY: "test-th-key" };
    const status = buildLiveStatus(env);
    expect(status.available).toBe(true);
    expect(status.provider).toBe("openai-compatible");
    expect(status.model).toBe("deepseek-v4.1-flash");
    expect(status.models).toEqual(["deepseek-v4.1-flash"]);
    expect(status.reviewedRoute).toBeUndefined();
    expect(JSON.stringify(status)).not.toContain("opencode.ai");

    process.env.OPENCODE_API_KEY = "test-oc-key";
    process.env.OPENCODE_BASE_URL = "https://api.opencode.ai/v1";
    process.env.THESYS_API_KEY = "test-th-key";

    for (const forbidden of ["deepseek-v4.1-flash-fast", "deepseek-v4.1-flash-ultra-fast"]) {
      const bad = await POST(new Request("https://example.test/api/live", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "Hello", model: forbidden }),
      }));
      expect(bad.status, forbidden).toBe(400);
    }

    const fetchMock = vi.fn(async () => sseFrames([
      `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: "thinking" } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { content: "root = Surface([])\n" } }] })}\n\n`,
      "data: [DONE]\n\n",
    ]));
    vi.stubGlobal("fetch", fetchMock);

    const ok = await POST(new Request("https://example.test/api/live", {
      method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.7" },
      body: JSON.stringify({ prompt: "Build a dashboard" }),
    }));
    expect(ok.status).toBe(200);
    const bodyText = await ok.text();
    expect(bodyText).toContain("event: ping");
    expect(bodyText).toContain("root = Surface([])");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.opencode.ai/v1/chat/completions");
    const headers = init.headers as Record<string, string>;
    expect(headers["x-opencode-session"]).toMatch(/^ses_forma_[0-9a-f]{16}$/);
    const sent = JSON.parse(String(init.body)) as { model: string; reasoning_effort?: string };
    expect(sent.model).toBe("deepseek-v4.1-flash");
    expect(sent.reasoning_effort).toBe("high");
  });

  it("extracts promotion_blocked / 429 from SSE event: error and surfaces a clear error card + toast without silent fallback", async () => {
    const parsed = parseErrorPayload('{"error":{"type":"promotion_blocked","code":"429","message":"Daily limit"}}');
    expect(parsed).toEqual({ type: "promotion_blocked", message: "Daily limit", status: 429 });
    const fbCard = formatLiveErrorFallback(parsed, "en");
    expect(fbCard).toContain("OutilFallback(");
    expect(fbCard).toContain("AI quota reached (429)");

    const fetchMock = vi.fn(async () => sseFrames([PROMO_BLOCKED_SSE]));
    vi.stubGlobal("fetch", fetchMock);
    const fakeWindow = new EventTarget();
    vi.stubGlobal("window", fakeWindow);
    const events: string[] = [];
    const onToast = (e: Event) => { events.push((e as CustomEvent<{ message: string }>).detail.message); };
    fakeWindow.addEventListener(LIVE_ERROR_EVENT, onToast);
    try {
      const openCalls: Array<{ prompt: string; liveError?: { type: string; status?: number } }> = [];
      const cannotCalls: string[] = [];
      const env: CompanionRunnerEnv = {
        lang: "en",
        isCurrent: () => true,
        after: (_ms, fn) => fn(),
        setBase: () => {},
        fireCue: () => {},
        pulseActor: () => {},
        showCannot: (txt) => { cannotCalls.push(txt); },
        setAbort: () => {},
        ops: {
          onOpenChromeSearch: () => {},
          onOpenExplorer: () => {},
          onRunOpenUiPrompt: (prompt, _ctx, _mode, _tool, _att, liveError) => { openCalls.push({ prompt, liveError }); },
        },
      };
      executeDesktopPrompt("Create a budget dashboard for my launch", "", env);
      await vi.waitFor(() => expect(openCalls).toHaveLength(1));
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(openCalls[0]?.liveError).toMatchObject({ type: "promotion_blocked", status: 429 });
      expect(events.some((m) => /429|quota/i.test(m))).toBe(true);
      expect(cannotCalls).toEqual([]);
    } finally {
      fakeWindow.removeEventListener(LIVE_ERROR_EVENT, onToast);
    }
  });
});

describe("2A. Shopping list instant router ('Shopping list: milk, eggs, bread, coffee')", () => {
  it("never triggers tool-coffee accessory, opens ShoppingList immediately, and renders English aisles with zero DIVERS", () => {
    const prompt = "Shopping list: milk, eggs, bread, coffee";
    expect(classifyDesktopPrompt(prompt, "en").kind).toBe("chat");
    expect(classifyDesktopPrompt(prompt, "fr").kind).toBe("chat");
    expect(offlineFallbackDesktopIntent(prompt, "en")).toEqual({ kind: "tool", toolId: "courses" });

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const openCalls: Array<{ prompt: string; mode?: string; targetToolId?: string }> = [];
    const env: CompanionRunnerEnv = {
      lang: "fr",
      isCurrent: () => true,
      after: (_ms, fn) => fn(),
      setBase: () => {},
      fireCue: () => {},
      pulseActor: () => {},
      showCannot: () => {},
      setAbort: () => {},
      ops: {
        onOpenChromeSearch: () => {},
        onOpenExplorer: () => {},
        onRunOpenUiPrompt: (p, _ctx, mode, targetToolId) => { openCalls.push({ prompt: p, mode, targetToolId }); },
      },
    };
    executeDesktopPrompt(prompt, "", env);
    expect(getTraitOutfit().hand).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(openCalls).toEqual([{ prompt, mode: "auto", targetToolId: "courses" }]);

    // Even when UI lang is "fr", English shopping prompt renders in English with zero "DIVERS".
    const code = buildLocalFallback(prompt, "courses", "auto", "fr", [], "");
    expect(code).toContain('ShoppingList("Groceries", ["milk","eggs","bread","coffee"], $stCourses, "en")');
    const html = renderSsr(code, "fr", prompt);
    expect(html).toContain("Fresh");
    expect(html).toContain("Bakery");
    expect(html).toContain("Pantry");
    expect(html).toContain("Milk");
    expect(html).toContain("Eggs");
    expect(html).toContain("Bread");
    expect(html).toContain("Coffee");
    expect(html).not.toMatch(/divers/i);
  });
});

describe("2B. Monthly budget envelopes: prompt amounts, exact month division, zero parasite ShoppingList", () => {
  it("routes only to enveloppes (never spawns a parasite ShoppingList) and extracts amount-first envelopes", () => {
    const prompt = "Monthly budget envelopes: 500€ groceries, 200€ dining out, 150€ transport";
    const routed = routeOutilPrompt(prompt, { lang: "en" });
    expect(routed.kind).toBe("tool");
    if (routed.kind !== "tool") return;
    expect(routed.toolIds).toEqual(["enveloppes"]);
    expect(routed.code).not.toContain("ShoppingList(");
    expect(routed.code).toContain('["Groceries:500:500","Dining out:200:200","Transport:150:150"]');
    expect(routed.code).toContain(', "month")');

    // Explicit multi-tool ask still opens both
    const both = routeOutilPrompt("Enveloppes de la semaine et liste de courses", { lang: "fr" });
    expect(both.kind).toBe("tool");
    if (both.kind === "tool") expect(both.toolIds).toEqual(["enveloppes", "courses"]);

    // Inline amounts prevent simulated Budget_Q4.csv from hijacking the prompt
    const deskFiles = createInitialFs("en");
    expect(resolveDesktopToolContext(prompt, deskFiles, "en")).toBeNull();
    expect(resolveDesktopToolContext("Analyse Budget_Q4.csv", deskFiles, "en")?.matchedNames).toContain("Budget_Q4.csv");
  });

  it("prioritizes prompt amounts over CSV context and skips Total rows so €905/13 yields €69 (never €139)", () => {
    const prompt = "Monthly budget envelopes: 500€ groceries, 200€ dining out, 150€ transport";
    const promptArgs = extractOutilArgs("enveloppes", prompt, BUDGET_CSV, "en");
    expect(promptArgs).toEqual({ period: "month", envelopes: ["Groceries:500:500", "Dining out:200:200", "Transport:150:150"] });

    // 850 / 13 = 65.38 -> €65
    const promptCode = buildLocalFallback(prompt, "enveloppes", "auto", "en", [], "");
    const promptHtml = renderSsr(promptCode, "en", prompt);
    expect(promptHtml).toContain("13 days left");
    expect(promptHtml).toContain("Groceries");
    expect(promptHtml).toContain("Dining out");
    expect(promptHtml).toContain("Transport");
    expect(promptHtml).not.toContain("139");

    // Explicit CSV with Planned/Actual header computes left = max(0, planned - actual) and skips Total rows
    const csvArgs = extractOutilArgs("enveloppes", "Monthly budget envelopes from Budget_Q4.csv", BUDGET_CSV, "en");
    expect(csvArgs.envelopes).toEqual(["Hosting:120:2", "Design:480:0", "Typography:90:0", "Tools:140:5", "Misc:60:18"]);
    const csvCode = buildLocalFallback("Monthly budget envelopes from Budget_Q4.csv", "enveloppes", "auto", "en", [], "", BUDGET_CSV);
    const csvHtml = renderSsr(csvCode, "en", "Monthly budget envelopes from Budget_Q4.csv");
    expect(csvHtml).toContain("13 days left");
    expect(csvHtml).not.toContain("Total");
    expect(csvHtml).not.toContain("139");
    expect(csvHtml).toContain('data-count="5"');

    // CSV with Planned/Left header preserves column 3 directly as remaining balance
    const leftCsv = "Category,Planned,Left\nGroceries,400,260\nTransport,150,90\nTotal,550,350";
    const leftArgs = extractOutilArgs("enveloppes", "Monthly budget envelopes from left.csv", leftCsv, "en");
    expect(leftArgs.envelopes).toEqual(["Groceries:400:260", "Transport:150:90"]);
  });
});
