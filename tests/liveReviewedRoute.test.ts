import { afterEach, describe, expect, it, vi } from "vitest";
import { buildLiveStatus, GET, POST } from "../api/live";

const KEY_A = "sk-" + "fixture-a-84203a562fe78456c73018b232ae6d40";
const KEY_B = "sk-" + "fixture-b-3ac915e057a8b58d91924ad26d7f758f";
const MODEL = "gpt-4.1-mini";
const FIXTURE = { value: "6 ml « indigo »", instruction: "Écris l’unité « mL », sans changer la dose." };
const BODY = { currentCode: null, model: null };
const LEGACY_PROMPT = JSON.stringify(FIXTURE);
const RESULT = 'root = Surface([result])\nresult = SurfaceHeader("6 mL « indigo »")';
const HOST = "https://api.openai.com";
let requestNumber = 0;

type ReviewedRoute = { origin: string; provider: string; model: string; source: string; revision: string };
type Status = { reviewedRoute?: ReviewedRoute; supportsApprovedField?: boolean };
type FetchImpl = (url: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

// A baseline substitute keeps rejection tests exercising the real handler
// before status advertises any reviewed route.
const baseline: ReviewedRoute = { origin: HOST, provider: "openai-compatible", model: MODEL, source: "env", revision: "synthetic-revision-before-implementation" };

function completeSse(options: { finished?: boolean; finishReason?: string } = {}): Response {
  const delta = { content: RESULT };
  const frame = "data: " + JSON.stringify({ choices: [{ delta, finish_reason: options.finishReason ?? "stop" }] }) + "\n\n";
  return new Response(frame + (options.finished === false ? "" : "data: [DONE]\n\n"), {
    headers: { "content-type": "text/event-stream" },
  });
}

function fakeFetch(handler: FetchImpl = async () => completeSse()) {
  const fetch = vi.fn(handler);
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function configureVercelFixture(key = KEY_A) {
  vi.stubEnv("OPENAI_API_KEY", key);
  vi.stubEnv("OPENUI_API_KEY", "");
  vi.stubEnv("THESYS_API_KEY", "");
  vi.stubEnv("OPENUI_MODEL", MODEL);
  vi.stubEnv("OPENUI_BASE_URL", "");
  vi.stubEnv("FORMA_LIVE_MODELS", "");
  vi.stubEnv("OPENUI_ALLOWED_MODELS", "");
}

async function routeForTest(): Promise<ReviewedRoute> {
  return ((await (await GET()).json()) as Status).reviewedRoute ?? baseline;
}

function send(body: Record<string, unknown>): Promise<Response> {
  return POST(new Request("https://forma.example.test/api/live", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100." + (++requestNumber) },
    body: JSON.stringify(body),
  }));
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("reviewed field requests through the Vercel proxy", () => {
  it("status adds only the safe public route, without publishing the credential", async () => {
    configureVercelFixture();
    const object = (await (await GET()).json()) as Status;
    expect(object.supportsApprovedField).toBe(true);
    expect(object.reviewedRoute).toMatchObject({
      origin: HOST, provider: "openai-compatible", model: MODEL, source: "env",
    });
    expect(Object.keys(object.reviewedRoute ?? {}).sort()).toEqual(["model", "origin", "provider", "revision", "source"]);
    expect(object.reviewedRoute?.revision).toEqual(expect.any(String));
    expect(object.reviewedRoute?.revision?.length ?? 0).toBeGreaterThanOrEqual(20);
    expect(JSON.stringify(object)).not.toContain(KEY_A);
    expect((await (await GET()).json() as Status).reviewedRoute).toEqual(object.reviewedRoute);
  });

  it.each([
    "https://tenant-id.example.test/team/private",
    "http://127.0.0.1:4321/private",
    "https://api.openai.com/v1/team/private",
    "https://user:secret@api.openai.com/v1",
    "https://api.openai.com/v1?key=private",
  ])("does not publish an unreviewable endpoint (%#), without removing ordinary live", endpoint => {
    const raw = buildLiveStatus({ OPENAI_API_KEY: KEY_A, OPENUI_BASE_URL: endpoint }) as Status & { available: boolean };
    expect(raw.available).toBe(true);
    expect(raw.reviewedRoute).toBeUndefined();
    expect(JSON.stringify(raw)).not.toContain("private");
    expect(JSON.stringify(raw)).not.toContain("tenant-id");
  });

  it("does not publish a credential-derived route token for a weak configured secret", () => {
    const raw = buildLiveStatus({ OPENAI_API_KEY: "guessable" }) as Status & { available: boolean };
    expect(raw.available).toBe(true);
    expect(raw.reviewedRoute).toBeUndefined();
  });

  it.each([
    ["credential", () => vi.stubEnv("OPENAI_API_KEY", KEY_B)],
    ["model", () => vi.stubEnv("OPENUI_MODEL", "gpt-4.1")],
    ["route path on same origin", () => vi.stubEnv("OPENUI_BASE_URL", HOST + "/v1/another-tenant")],
    ["provider", () => vi.stubEnv("THESYS_API_KEY", KEY_B)],
  ])("rejects an obsolete approval after the %s changes before any upstream call", async (_, rotate) => {
    configureVercelFixture();
    const approvedField = { route: await routeForTest(), ...FIXTURE };
    rotate();
    const fetch = fakeFetch();
    const res = await send({ ...BODY, approvedField });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { type: "reviewed_route_changed" } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    { currentCode: "UNAPPROVED_CODE" },
    { liveState: { another: "UNAPPROVED_STATE" } },
    { history: [{ role: "user", content: "UNAPPROVED_HISTORY" }] },
    { mode: "patch" },
    { model: "gpt-4.1" },
    { byok: { apiKey: KEY_B, provider: "openai-compatible", baseUrl: HOST + "/v1", model: MODEL } },
    { prompt: JSON.stringify({ ...FIXTURE, context: "UNAPPROVED_CONTEXT" }) },
    { prompt: "Rewrite this field then consider UNAPPROVED_CONTEXT\n" + LEGACY_PROMPT },
    { prompt: JSON.stringify({ ...FIXTURE, value: "a".repeat(481) }) },
  ])("rejects nonconsented fields or alternate credentials (%#) without transmission", async extra => {
    configureVercelFixture();
    const fetch = fakeFetch();
    const res = await send({ ...BODY, approvedField: { route: await routeForTest(), ...FIXTURE }, ...extra });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { type: "reviewed_request_invalid" } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refuses a valid legacy approval at the root without sending or treating it as ordinary live", async () => {
    configureVercelFixture();
    const fetch = fakeFetch();
    const response = await send({ ...BODY, reviewedRoute: await routeForTest(), prompt: LEGACY_PROMPT });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { type: "reviewed_request_invalid" } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    { context: "UNAPPROVED_NEIGHBOUR" },
    { value: "a".repeat(481) },
    { instruction: "\0" },
    { route: null },
  ])("rejects invalid or extra information inside the approved field (%#)", async extra => {
    configureVercelFixture();
    const fetch = fakeFetch();
    const response = await send({ ...BODY, approvedField: { route: await routeForTest(), ...FIXTURE, ...extra } });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { type: "reviewed_request_invalid" } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not confuse the approved field with an approved variant", async () => {
    configureVercelFixture();
    const fetch = fakeFetch();
    const route = await routeForTest();
    const response = await send({
      ...BODY, approvedField: { route, ...FIXTURE },
      approvedVariant: { route, prompt: "Une autre demande fictive" },
    });
    expect(response.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("uses the exact public endpoint and model, and sends only the two approved strings", async () => {
    configureVercelFixture();
    const fetch = fakeFetch();
    const response = await send({ ...BODY, approvedField: { route: await routeForTest(), ...FIXTURE } });
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('event: done\ndata: {"ok":true}');
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(HOST + "/v1/chat/completions");
    expect(init?.redirect).toBe("error");
    const upstream = JSON.parse(String(init?.body)) as { model: string; messages: Array<{ role: string; content: string }> };
    expect(upstream.model).toBe(MODEL);
    expect(upstream.messages.map(item => item.role)).toEqual(["system", "user"]);
    expect(upstream.messages[0]?.content).toContain("SurfaceHeader");
    expect(upstream.messages[0]?.content).not.toMatch(/ProjectPlan|autofix|Book a table|AssignmentBoard|6 ml/i);
    expect(JSON.parse(upstream.messages[1]?.content ?? "")).toEqual(FIXTURE);
  });

  it("completes cleanly on valid field EOF and errors on empty EOF", async () => {
    configureVercelFixture();
    const fetch = fakeFetch(async () => completeSse({ finished: false }));
    const raw = await (await send({ ...BODY, approvedField: { route: await routeForTest(), ...FIXTURE } })).text();
    expect(raw).toContain('event: done\ndata: {"ok":true}');
    expect(fetch).toHaveBeenCalledTimes(1);
    const emptyFetch = fakeFetch(async () => new Response('data: {"choices":[{"delta":{"content":""}}]}\n\n', {
      headers: { "content-type": "text/event-stream" },
    }));
    const emptyRaw = await (await send({ ...BODY, approvedField: { route: await routeForTest(), ...FIXTURE } })).text();
    expect(emptyRaw).toContain("event: error");
    expect(emptyRaw).not.toContain("event: done");
    expect(emptyFetch).toHaveBeenCalledTimes(1);
  });

  it("does not finish successfully after the provider flags length or a content filter", async () => {
    configureVercelFixture();
    const fetch = fakeFetch(async () => completeSse({ finishReason: "length" }));
    const raw = await (await send({ ...BODY, approvedField: { route: await routeForTest(), ...FIXTURE } })).text();
    expect(raw).toContain("event: error");
    expect(raw).not.toContain("event: done");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    LEGACY_PROMPT,
    "Rewrite exactly one selected plain-text field.\n" + LEGACY_PROMPT,
  ])("does not downgrade a field prompt lacking an approved route into an ordinary generation (%#)", async prompt => {
    configureVercelFixture();
    const fetch = fakeFetch();
    const response = await send({ prompt });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { type: "reviewed_request_invalid" } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps an ordinary live prompt available without a reviewed route", async () => {
    configureVercelFixture();
    const fetch = fakeFetch();
    const response = await send({ prompt: "A fictional ordinary app.", currentCode: null, model: null });
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("event: done");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
