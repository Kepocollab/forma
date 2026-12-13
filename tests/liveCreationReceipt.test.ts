import { afterEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "../api/live";

const HEADER = "X-Forma-Creation-Revision";
const HOST = "https://api.openai.com";
const MODEL = "gpt-4.1-mini";
const GATEWAY_MODEL = "google/gemini-4-neon-free";
const KEY = ["sk","fixture","abcdefghijklmnopqrstuv0123456789"].join("-");
const PROMPT = "Crée une liste fictive d’essais de tissage.";
const PLAIN = { prompt: PROMPT, currentCode: null, model: null };
const DELTA = 'data: {"choices":[{"delta":{"content":"root = Surface([head])"},"finish_reason":"stop"}]}\n\n';
const SSE = DELTA + "data: [DONE]\n\n";
type Route = { revision:string; origin:string; model:string; provider:string; source:string };
let requestNumber = 0;

function configure(gateway = false) {
  vi.stubEnv("OPENAI_API_KEY", gateway ? "" : KEY);
  vi.stubEnv("THESYS_API_KEY", gateway ? KEY : "");
  for (const name of ["OPENUI_API_KEY","OPENUI_BASE_URL","OPENUI_ALLOWED_MODELS","FORMA_LIVE_MODELS"]) vi.stubEnv(name,"");
  vi.stubEnv("OPENUI_MODEL", gateway ? GATEWAY_MODEL : MODEL);
}
function fakeFetch(status = 200, type = "text/event-stream", text = SSE) {
  const fetch = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(status === 204 ? null : text, {
    status, headers: { "Content-Type": type, [HEADER]: "untrusted-upstream-must-not-be-copied" },
  }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
function raw(body:string) {
  return POST(new Request("https://forma.example.test/api/live", {
    method:"POST", headers:{"content-type":"application/json","x-forwarded-for":"198.51.100."+(++requestNumber)}, body,
  }));
}
function send(body:unknown) { return raw(JSON.stringify(body)); }
function opted(route:Route) { return {approvedCreation:{route,prompt:PROMPT},currentCode:null,model:null}; }
async function getStatus() { return await (await GET()).json() as {reviewedRoute?:Route;supportsCreationRevision?:boolean}; }
async function route() {
  const result = (await getStatus()).reviewedRoute;
  if (!result) throw new Error("existing reviewed route required");
  return result;
}

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("explicit new creation receipt (Vercel)", () => {
  it("advertises explicit capability also when nothing can be pinned", async () => {
    configure();
    expect(await getStatus()).toMatchObject({supportsCreationRevision:true});
    vi.stubEnv("OPENAI_API_KEY","");
    expect(await getStatus()).toMatchObject({supportsCreationRevision:true,available:false});
    expect((await getStatus()).reviewedRoute).toBeUndefined();
  });

  it.each([false,true])("attests one pinned normal creation; Gateway=%s", async gateway => {
    configure(gateway);
    const pinned = await route();
    const fetch = fakeFetch();
    const response = await send(opted(pinned));
    expect(response.status).toBe(200);
    expect(response.headers.get(HEADER)).toBe(pinned.revision);
    expect(response.headers.get(HEADER)).not.toContain(KEY);
    expect(response.headers.get(HEADER)).not.toContain(PROMPT);
    expect(await response.text()).toContain("event: done");
    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe((gateway ? "https://api.thesys.dev" : HOST) + "/v1/chat/completions");
    expect(init?.redirect).toBe("error");
    const sent = JSON.parse(String(init?.body)) as {model:string;provider?:unknown;reasoning_effort?:unknown;messages:Array<{role:string;content:string}>};
    expect(sent.model).toBe(gateway ? GATEWAY_MODEL : MODEL);
    expect(sent.provider).toEqual(gateway ? {allow_fallbacks:false} : undefined);
    expect(sent.reasoning_effort).toEqual(gateway ? "low" : undefined);
    expect(sent.messages.map(({role})=>role)).toEqual(["system","user"]);
    expect(sent.messages[0]?.content.startsWith("]]>openui:config")).toBe(gateway);
    expect(sent.messages.at(-1)?.content).toBe(PROMPT);
  });

  it.each([
    {currentCode:"root = Surface([])"}, {currentCode:""}, {history:[]}, {liveState:{untold:"fictif"}},
    {mode:"patch",instruction:"change"}, {patchId:"change"}, {instruction:"untold"}, {prompt:PROMPT},
    {scenarioId:"sourceId"}, {label:"MODEL-LABEL"}, {title:"CANARI"}, {model:MODEL}, {model:"  "}, {currentCode:undefined},
    {byok:{provider:"openai-compatible",apiKey:"fictional-browser"}}, {byok:null}, {model:undefined},
    {approvedVariant:{prompt:PROMPT}}, {approvedField:{value:"texte"}}, {approvedEdit:{program:"texte"}},
    {approvedCreation:{}}, {approvedCreation:null},
  ])("refuses context, mixed requests or malformed creation before contacting an upstream (%#)", async extra => {
    configure();
    const fetch = fakeFetch();
    const response = await send({...opted(await route()),...extra});
    expect(response.status).toBe(409);
    expect(response.headers.get(HEADER)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    () => vi.stubEnv("OPENUI_BASE_URL",HOST + "/v1/team"),
    () => vi.stubEnv("OPENAI_API_KEY","weak-fixture"),
    () => vi.stubEnv("OPENUI_MODEL","gpt-4.1"),
    () => vi.stubEnv("OPENAI_API_KEY",""),
  ])("returns 409 when the attested destination changes (%#)", async change => {
    configure();
    const pinned = await route();
    change();
    const fetch = fakeFetch();
    const response = await send(opted(pinned));
    expect(response.status).toBe(409);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([[429,"application/json"],[200,"application/json"],[204,"text/event-stream"]] as const)(
    "withholds the receipt for upstream failures, non-SSE or missing bodies (%#)", async (status,type) => {
      configure();
      const fetch = fakeFetch(status,type);
      const response = await send(opted(await route()));
      expect(response.headers.get(HEADER)).toBeNull();
      expect(fetch).toHaveBeenCalledOnce();
    },
  );

  it("never fabricates completion after a pinned HTTP 200 that closes early", async () => {
    configure();
    const fetch = fakeFetch(200,"text/event-stream",DELTA);
    const response = await send(opted(await route()));
    const stream = await response.text();
    expect(stream).toContain("event: error");
    expect(stream).not.toContain("event: done");
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("refuses duplicate escaped keys before any provider call", async () => {
    configure();
    const fetch = fakeFetch();
    const data = JSON.stringify(opted(await route())).replace('"currentCode":null','"currentCode":null,"currentC\\u006fde":null');
    expect((await raw(data)).status).toBe(409);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("leaves non-opted requests unchanged and never copies an upstream receipt", async () => {
    configure(true);
    const fetch = fakeFetch();
    const response = await send(PLAIN);
    expect(response.status).toBe(200);
    expect(response.headers.get(HEADER)).toBeNull();
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).not.toHaveProperty("provider");
  });
});

