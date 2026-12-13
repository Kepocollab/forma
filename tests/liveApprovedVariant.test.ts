import { afterEach, describe, expect, it, vi } from "vitest";
import { buildLiveStatus, GET, POST } from "../api/live";

const KEY_A = "sk-" + "fixture-a-a2695c58dea14ef703f522d24a7495d1";
const KEY_B = "sk-" + "fixture-b-9142a057968ebcfc2837e8435dcd9935";
const OPENUI = "https://api.thesys.dev";
const MODEL = "google/gemini-4-neon-free";
const PROMPT = "  Variante fictive : reformule la fiche d’inventaire.\n\n| Indigo | 6 mL |\n";
const BODY = { currentCode: null, model: null };
type Route = { origin: string; provider: string; model: string; source: string; revision: string };
type FieldStatus = { available: boolean; reviewedRoute?: Route; supportsApprovedVariant?: boolean };
let requestNumber=0;

function fakeGateway() {
  vi.stubEnv("THESYS_API_KEY", KEY_A);
  vi.stubEnv("OPENAI_API_KEY", "");
  vi.stubEnv("OPENUI_API_KEY", "");
  vi.stubEnv("OPENUI_MODEL", MODEL);
  vi.stubEnv("OPENUI_BASE_URL", "");
  vi.stubEnv("FORMA_LIVE_MODELS", "");
  vi.stubEnv("OPENUI_ALLOWED_MODELS", "");
}

function fakeFetch(options: { completed?: boolean } = {}) {
  const modelFrame = 'data: {"choices":[{"delta":{"content":"root = Surface([head])\\nhead = SurfaceHeader(\\"Inventaire fictif\\")"},"finish_reason":"stop"}]}\n\n';
  const fetch = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(
    modelFrame + (options.completed === false ? "" : "data: [DONE]\n\n"),
    { headers: { "Content-Type": "text/event-stream" } },
  ));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

async function route(): Promise<Route> {
  const status = await (await GET()).json() as FieldStatus;
  if (!status.reviewedRoute) throw new Error("Missing fixture: the existing reviewed route must already be available");
  return status.reviewedRoute;
}

function send(body: Record<string, unknown>): Promise<Response> {
  return POST(new Request("https://forma.example.test/api/live", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113." + (++requestNumber) },
    body: JSON.stringify(body),
  }));
}

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("a verified variant creates new OpenUI without replaying private context", () => {
  it("distinguishes protocol capability from an available provider route", async () => {
    fakeGateway();
    const configured = await (await GET()).json() as FieldStatus;
    expect(configured.supportsApprovedVariant).toBe(true);
    expect(configured.reviewedRoute).toMatchObject({ origin: OPENUI, model: MODEL, source: "env" });
    const unavailable = buildLiveStatus({}) as FieldStatus;
    expect(unavailable.supportsApprovedVariant).toBe(true);
    expect(unavailable.available).toBe(false);
    expect(unavailable.reviewedRoute).toBeUndefined();
  });

  it("uses the exact approved excerpt for a normal, complete OpenUI program without Gateway AutoFix", async () => {
    fakeGateway();
    const fetch = fakeFetch();
    const response = await send({ ...BODY, approvedVariant: { route: await route(), prompt: PROMPT } });
    expect(response.status).toBe(200);
    const stream = await response.text();
    expect(stream).toContain("event: done");
    expect(stream).toContain("Inventaire fictif");
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, request] = fetch.mock.calls[0]!;
    expect(url).toBe(OPENUI + "/v1/chat/completions");
    expect(request?.redirect).toBe("error");
    const outgoing = JSON.parse(String(request?.body)) as {
      model: string; provider?: unknown; messages: Array<{ role: string; content: string }>;
    };
    expect(outgoing.model).toBe(MODEL);
    expect(outgoing.provider).toEqual({ allow_fallbacks: false });
    expect(outgoing.messages.map(message => message.role)).toEqual(["system", "user"]);
    expect(outgoing.messages[0]?.content).toContain("ReviewDeck");
    expect(outgoing.messages[0]?.content).not.toContain("]]>openui:config\n");
    expect(outgoing.messages[1]?.content).toBe(PROMPT);
  });

  it.each([
    () => vi.stubEnv("THESYS_API_KEY", KEY_B),
    () => vi.stubEnv("OPENUI_MODEL", "openai/gpt-4.1-mini"),
    () => vi.stubEnv("OPENUI_BASE_URL", OPENUI + "/v1/changed"),
    () => vi.stubEnv("THESYS_API_KEY", ""),
  ])("refuses a route that changed since the selection was reviewed (%#)", async rotate => {
    fakeGateway();
    const approvedVariant = { route: await route(), prompt: PROMPT };
    rotate();
    const fetch = fakeFetch();
    const response = await send({ ...BODY, approvedVariant });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { type: "reviewed_route_changed" } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    { currentCode: "NON_APPROUVE_CODE" },
    { liveState: { other: "NON_APPROUVE_ETAT" } },
    { history: [{ role: "user", content: "NON_APPROUVE_HISTOIRE" }] },
    { byok: { apiKey: KEY_B, provider: "openui-gateway", model: MODEL } },
    { mode: "patch" },
    { model: MODEL },
    { sourceExcerpt: { path: "FICHIER_NON_APPROUVE" } },
    { approvedVariant: { route: null } },
    { prompt: "   " },
    { prompt: "x".repeat(16001) },
  ])("rejects hidden context, an alternate credential, or malformed approval (%#)", async extra => {
    fakeGateway();
    const fetch = fakeFetch();
    const response = await send({ ...BODY, approvedVariant: { route: await route(), prompt: PROMPT }, ...extra });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { type: "approved_variant_invalid" } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(["   ", "x".repeat(16001)])("rejects an empty or oversized nested excerpt (%#)", async prompt => {
    fakeGateway();
    const fetch = fakeFetch();
    const response = await send({ ...BODY, approvedVariant: { route: await route(), prompt } });
    expect(response.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rejects a hybrid field-plus-variant request and cannot downgrade to either branch", async () => {
    fakeGateway();
    const approved = await route();
    const fetch = fakeFetch();
    const response = await send({
      prompt: JSON.stringify({ value: "fiche", instruction: "reformuler" }), currentCode: null, model: null,
      reviewedRoute: approved, approvedVariant: { route: approved, prompt: PROMPT },
    });
    expect(response.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not make an incomplete approved variant look finished", async () => {
    fakeGateway();
    const fetch = fakeFetch({ completed:false });
    const response = await send({ ...BODY, approvedVariant: { route: await route(), prompt: PROMPT } });
    const stream = await response.text();
    expect(stream).toContain("event: error");
    expect(stream).not.toContain("event: done");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("does not touch ordinary use of the Gateway", async () => {
    fakeGateway();
    const fetch = fakeFetch();
    const response = await send({ ...BODY, prompt: PROMPT });
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("event: done");
    const call = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body)) as { provider?: unknown; messages: Array<{content:string}> };
    expect(call.provider).toBeUndefined();
    expect(call.messages[0]?.content).toContain("]]>openui:config\n");
  });
});

