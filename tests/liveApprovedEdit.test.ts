import { afterEach, describe, expect, it, vi } from "vitest";
import { buildLiveStatus, GET, POST } from "../api/live";

const SYNTHETIC_KEY = ["sk", "fixture", "abcdefghijklmnopqrstuv0123456789"].join("-");
const ROTATED_KEY = ["sk", "fixture", "123456789abcdefghijklmnopqrstxyz"].join("-");
const HOST = "https://api.thesys.dev";
const MODEL = "google/gemini-4-neon-free";
const INSTRUCTION = "  Reformule uniquement le titre « Indigos ». Ne change pas les mesures.\n";
const PROGRAM = '  root = Surface([head,grid])\nhead = SurfaceHeader("Indigos")\ngrid = ChecklistBoard("Atelier", [row])\nrow = CheckItem("wool", "6 mL", $done)\n$done = false\n';
const DELTA = 'head = SurfaceHeader("Nuancier d’indigos")';
type Route = { origin: string; provider: string; model: string; source: string; revision: string };
type Status = { reviewedRoute?: Route; supportsApprovedEdit?: boolean; available: boolean };
type FetchImpl = (url: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
let requestNumber = 0;

function fixture() {
  vi.stubEnv("THESYS_API_KEY", SYNTHETIC_KEY);
  for (const key of ["OPENAI_API_KEY", "OPENUI_API_KEY", "OPENUI_BASE_URL", "FORMA_LIVE_MODELS", "OPENUI_ALLOWED_MODELS"]) vi.stubEnv(key, "");
  vi.stubEnv("OPENUI_MODEL", MODEL);
}
function stream(completed = true, chunks = "") {
  const data = "data: " + JSON.stringify({ choices: [{ delta: { content: DELTA }, finish_reason: "stop" }] }) + "\n\n";
  return new Response(chunks + data + (completed ? "data: [DONE]\n\n" : ""), { headers: { "Content-Type": "text/event-stream" } });
}
function mockFetch(implementation: FetchImpl = async () => stream()) {
  const fetch = vi.fn(implementation);
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
async function route(): Promise<Route> {
  const resolved = ((await (await GET()).json()) as Status).reviewedRoute;
  if (!resolved) throw new Error("existing reviewed route needed");
  return resolved;
}
function sendRaw(body: string) {
  return POST(new Request("https://forma.example.test/api/live", {
    method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2." + (++requestNumber) },
    body,
  }));
}
function send(body: unknown) { return sendRaw(JSON.stringify(body)); }
const outgoingOf = (init?: RequestInit) => JSON.parse(String(init?.body)) as {
  model: string; provider?: unknown; messages: Array<{ role: string; content: string }>;
};
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("approved edits at the Vercel proxy", () => {
  it("advertises the contract even before a provider route is configured", async () => {
    fixture();
    const active = await (await GET()).json() as Status;
    expect(active).toMatchObject({ supportsApprovedEdit: true, available: true });
    expect(active.reviewedRoute).toMatchObject({ origin: HOST, model: MODEL, source: "env" });
    expect(buildLiveStatus({})).toMatchObject({ supportsApprovedEdit: true, available: false });
    expect(buildLiveStatus({}).reviewedRoute).toBeUndefined();
  });

  it.each([{}, { currentCode: null }, { model: null }, { currentCode: null, model: null }])(
    "sends only the exact agreed reference and instruction, once (%#)", async extras => {
      fixture();
      const fetch = mockFetch();
      const response = await send({ ...extras, approvedEdit: { route: await route(), instruction: INSTRUCTION, program: PROGRAM } });
      expect(response.status).toBe(200);
      const received = await response.text();
      expect(received).toContain("event: done");
      expect(received).toContain("Nuancier d’indigos");
      expect(received).not.toContain("Reformule uniquement");
      expect(fetch).toHaveBeenCalledOnce();
      const [url, init] = fetch.mock.calls[0]!;
      expect(url).toBe(HOST + "/v1/chat/completions");
      expect(init?.redirect).toBe("error");
      const outgoing = outgoingOf(init);
      expect(outgoing.model).toBe(MODEL);
      expect(outgoing.provider).toBeUndefined();
      expect(outgoing.messages.map(({ role }) => role)).toEqual(["system", "assistant", "user"]);
      expect(outgoing.messages[0]?.content).toContain("WeightedMatrix");
      expect(outgoing.messages[0]?.content).toContain("PATCH MODE");
      expect(outgoing.messages[0]?.content).toContain("]]>openui:config\n");
      expect(outgoing.messages[1]?.content).toBe(PROGRAM);
      expect(outgoing.messages[2]?.content).toBe(INSTRUCTION);
    },
  );

  it.each([
    ["état", { liveState: { value: "CANARI-ETAT" } }],
    ["titre", { title: "CANARI-TITRE" }],
    ["historique", { history: [] }],
    ["patch id", { patchId: "id" }],
    ["prompt racine", { prompt: "CANARI-PROMPT" }],
    ["mode ordinaire", { mode: "patch" }],
    ["clé navigateur", { byok: { apiKey: "fixture-browser", provider: "openui-gateway" } }],
    ["modèle override", { model: MODEL }],
    ["ancien programme", { currentCode: PROGRAM }],
    ["champ mêlé", { approvedField: { value: "faux" } }],
    ["variante mêlée", { approvedVariant: { prompt: "faux" } }],
    ["route racine", { reviewedRoute: {} }],
  ])("refuses %s without an upstream request", async (_, extras) => {
    fixture();
    const fetch = mockFetch();
    const response = await send({ approvedEdit: { route: await route(), instruction: INSTRUCTION, program: PROGRAM }, ...extras });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { type: "approved_edit_invalid" } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    { instruction:" \n\t " }, { program:" \n" }, { instruction:"x".repeat(4001) }, { program:"x".repeat(8001) },
    { program:8000 }, { program:"a\u0000b" }, { instruction:"a\u0008b" }, { instruction:"\u200B" },
    { route:null }, { history:[] },
  ])("validates the exact nested fields before contacting a provider (%#)", async extras => {
    fixture();
    const fetch = mockFetch();
    const response = await send({ approvedEdit: { route: await route(), instruction: INSTRUCTION, program: PROGRAM, ...extras } });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { type: "approved_edit_invalid" } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["clé", () => vi.stubEnv("THESYS_API_KEY", ROTATED_KEY)],
    ["modèle", () => vi.stubEnv("OPENUI_MODEL", "gpt-4.1-mini")],
    ["hôte/chemin", () => vi.stubEnv("OPENUI_BASE_URL", HOST + "/v1/other")],
    ["service absent", () => vi.stubEnv("THESYS_API_KEY", "")],
  ])("returns 409 when the approved route changed (%s)", async (_, rotate) => {
    fixture();
    const approvedEdit = { route: await route(), instruction: INSTRUCTION, program: PROGRAM };
    rotate();
    const fetch = mockFetch();
    const response = await send({ approvedEdit });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { type: "reviewed_route_changed" } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(["incomplete", "oversize"])("handles bounded completion and oversize rejection (%s)", async kind => {
    fixture();
    const fetch = mockFetch(async () => kind === "incomplete" ? stream(false) : stream(true, ":" + "a".repeat(1024 * 1024) + "\n\n"));
    const response = await send({ approvedEdit: { route: await route(), instruction: INSTRUCTION, program: PROGRAM } });
    expect(response.status).toBe(200);
    const received = await response.text();
    if (kind === "incomplete") {
      expect(received).toContain('event: done\ndata: {"ok":true}');
    } else {
      expect(received).toContain("event: error");
      expect(received).not.toContain("event: done");
    }
    expect(fetch).toHaveBeenCalledOnce();
  });
  it("rejects duplicate JSON keys at any level, including decoded key escapes", async () => {
    fixture();
    const fetch = mockFetch();
    const reviewed = JSON.stringify(await route());
    const valid = JSON.stringify({ route: JSON.parse(reviewed), instruction: INSTRUCTION, program: PROGRAM });
    for (const raw of [
      '{"approvedEdit":' + valid + ',"approvedEdit":' + valid + "}",
      '{"approvedEdit":' + valid + ',"model":null,"m\\u006fdel":null}',
      '{"approvedEdit":' + valid.slice(0, -1) + ',"instructi\\u006fn":"CANARI-DUPLIQUE"}}',
      '{"approvedEdit":{"route":' + reviewed.slice(0, -1) + ',"\\u006frigin":"' + HOST + '"},"instruction":"corrige","program":"code"}}',
    ]) {
      const response = await sendRaw(raw);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { type: "approved_edit_invalid" } });
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not mistake quoted strings or escaped first keys for extra request fields", async () => {
    fixture();
    const fetch = mockFetch();
    const program = 'x = SurfaceHeader("code: \\"approvedEdit\\": { \\"program\\": \\"exemple\\" }")';
    const instruction = 'Réécris les guillemets, pas le mot \\u0061.';
    const raw = JSON.stringify({ approvedEdit: { route: await route(), instruction, program } })
      .replace('{"approvedEdit":', '{"\\u0061pprovedEdit":');
    const response = await sendRaw(raw);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("event: done");
    expect(outgoingOf(fetch.mock.calls[0]?.[1]).messages.at(-2)?.content).toBe(program);
    expect(outgoingOf(fetch.mock.calls[0]?.[1]).messages.at(-1)?.content).toBe(instruction);
  });
});
