import { afterEach, describe, expect, it, vi } from "vitest";
import { clearLiveKey, configureLiveKey } from "./liveClient";
import { suggestFieldText } from "./fieldSuggestion";

import { toLiveStatus } from "./liveShared";
type SuggestionInput = Parameters<typeof suggestFieldText>[0];
const route = { origin:"https://api.thesys.dev", provider:"openui-gateway", model:"test-local", source:"env", revision:"0192abcd0192abcd0192abcd0192abcd" } as const;
const status = { available:true, provider:route.provider, model:route.model, models:[route.model], source:route.source };

const value = "6 ml d’indigo";
const instruction = "Corrige uniquement le texte choisi, sans changer la quantité.";
const inputs = (change: Partial<SuggestionInput> = {}): SuggestionInput => ({
  route, value, instruction, signal: new AbortController().signal, ...change,
});
const program = (text: string): string => "root = Surface([result])\nresult = SurfaceHeader(" + JSON.stringify(text) + ")";
const delta = (text: string) => "event: delta\ndata: " + JSON.stringify({ delta: text }) + "\n\n";
const DONE = 'event: done\ndata: {"ok":true}\n\n';
const META = 'event: meta\ndata: {"engine":"live-gateway"}\n\n';
const FENCE = String.fromCharCode(96).repeat(3);

type FetchImpl = (url: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

function stubFetch(handler: FetchImpl) {
  const fetch = vi.fn(handler);
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function respond(frames: string[]) {
  const encoded = new TextEncoder();
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      for (const frame of frames) controller.enqueue(encoded.encode(frame));
      controller.close();
    },
  }), { headers: { "Content-Type": "text/event-stream" } });
}

function respondWith(code: string) {
  return stubFetch(async () => respond([META, delta(code), DONE]));
}

afterEach(async () => {
  stubFetch(async () => new Response(null, { status: 503 }));
  await clearLiveKey();
  vi.unstubAllGlobals();
});

describe("single reviewed value: transport", () => {
  it("posts only the confirmed string and instruction to the existing proxy", async () => {
    const fetch = respondWith(program("6 mL d’indigo"));
    const approved = inputs({ value: '  6 ml — « Indigo » 💠 ', instruction: 'Écris « mL ».\n"Préserve le nom".' });
    const largerObject = {
      ...approved, currentCode: "HIDDEN_CODE", liveState: { other: "HIDDEN_STATE" },
      fieldName: "HIDDEN_COLUMN", history: [{ content: "HIDDEN_HISTORY" }], file: "HIDDEN_FILE",
    };
    await expect(suggestFieldText(largerObject)).resolves.toBe("6 mL d’indigo");
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, request] = fetch.mock.calls[0]!;
    expect(url).toBe("/api/live");
    expect(request?.method).toBe("POST");
    const body = JSON.parse(String(request?.body));
    expect(body).toEqual({currentCode:null,model:null,approvedField:{route,value:approved.value,instruction:approved.instruction}});
    expect(body).not.toHaveProperty("prompt");
    expect(String(request?.body)).not.toContain("HIDDEN_");
  });

  it("treats map/chart phrases as text and not requests for a new surface", async () => {
    const fetch = respondWith(program("La carte de Paris et le graphique"));
    await expect(suggestFieldText(inputs({
      value: "Fais une carte de Paris et un graphique",
      instruction: "Reformule ce texte, pas d’interface à construire.",
    }))).resolves.toBe("La carte de Paris et le graphique");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("does not replace a failed proxy with direct browser-provider transmission", async () => {
    vi.stubGlobal("location", new URL("https://workspace.example"));
    await configureLiveKey({
      apiKey: "synthetic-browser-only", provider: "openai-compatible",
      baseUrl: "https://never-contact.example/v1", model: "test-model",
    });
    const fetch = stubFetch(async () => new Response(null, { status: 404 }));
    await expect(suggestFieldText(inputs())).rejects.toMatchObject({ info:{type:"reviewed_route_changed"} });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("contacts only the approved same-origin proxy even on a missing route",async()=>{
    const fetch=stubFetch(async()=>new Response(null,{ status:404 }));
    await expect(suggestFieldText(inputs())).rejects.toBeDefined();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/api/live"]);
  });

  it("binds a review to a validated, unchanged server route",()=>{
    const received={...route};
    const normal=toLiveStatus({...status,reviewedRoute:received});
    received.model="changed" as typeof received.model;
    expect(normal?.reviewedRoute).toEqual(route);
    expect(normal?.reviewedRoute).not.toBe(received);
    expect(Object.isFrozen(normal?.reviewedRoute)).toBe(true);
    for(const invalid of [{available:false},{source:"browser"},{source:undefined},{provider:"openai-compatible"},{model:"unapproved"}]) {
      expect(toLiveStatus({...status,reviewedRoute:route,...invalid})?.reviewedRoute).toBeUndefined();
    }
    const compatible = {...route,origin:"https://api.openai.com",provider:"openai-compatible",source:"session"};
    expect(toLiveStatus({...status,provider:compatible.provider,source:compatible.source,reviewedRoute:compatible})?.reviewedRoute).toEqual(compatible);
  });

  it.each([undefined,null,{}, {...route,origin:"https://api.thesys.dev.example"}, {...route,origin:"https://api.openai.com"},
    {...route,source:"browser"}, {...route,model:" "}, {...route,model:"abc\u202edomain"}, {...route,model:"X".repeat(129)},
    {...route,revision:"new"}, {...route,extra:"PRIVATE_CONTEXT"}])("never sends text to an unverifiable destination %#",async bad=>{
    const fetch=respondWith(program("unapproved"));
    expect(toLiveStatus({...status,reviewedRoute:bad})?.reviewedRoute).toBeUndefined();
    await expect(suggestFieldText(inputs({route:bad as typeof route}))).rejects.toMatchObject({info:{type:"reviewed_route_changed"}});
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not allow a redirect to retransmit the approved excerpts to a new destination", async () => {
    const fetch = stubFetch(async (_url, request) => {
      // Fetch only accepts the simulated redirected response when allowed to follow redirects.
      if (request?.redirect === "error") throw new TypeError("Redirect blocked");
      return respond([delta(program("suggestion from a destination nobody approved")), DONE]);
    });
    await expect(suggestFieldText(inputs())).rejects.toMatchObject({ info: { type: "network_error" } });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("cancels an enormous partial SSE line before a newline, EOF, or idle timeout", async () => {
    const encoder = new TextEncoder();
    let dispose = () => {};
    let closedByReader = false;
    const oversized = new ReadableStream<Uint8Array>({
      start(controller) {
        dispose = () => controller.close();
        controller.enqueue(encoder.encode("event: delta\n" + "data: " + "x".repeat(128 * 1024)));
      },
      cancel() { closedByReader = true; },
    });
    stubFetch(async () => new Response(oversized, { headers: { "Content-Type": "text/event-stream" } }));
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const incomplete = new Promise(resolve => { timer = setTimeout(() => resolve("still-reading"), 100); });
      const result = suggestFieldText(inputs()).then(() => "accepted", () => "rejected");
      await expect(Promise.race([result, incomplete])).resolves.toBe("rejected");
      expect(closedByReader).toBe(true);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      if (!closedByReader) dispose();
    }
  });

  it("rejects a stream over 192 KiB even when individual SSE frames and result are small", async () => {
    // SSE may legally carry padding in comments; that still counts against the raw transport budget.
    const paddedFrame = ":" + "é".repeat(400) + "\n\n";
    const fetch = stubFetch(async () => respond([
      META, ...Array.from({ length: 270 }, () => paddedFrame),
      delta(program("6 mL")), DONE,
    ]));
    await expect(suggestFieldText(inputs())).rejects.toBeDefined();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("does not retry, repair or implement a fallback after a quota error", async () => {
    const fetch = stubFetch(async () => Response.json({ error: { type: "limit_exceeded", message: "Fictional quota" } }, { status: 429 }));
    await expect(suggestFieldText(inputs())).rejects.toMatchObject({ info: { type: "limit_exceeded" } });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("sends no request after revocation", async () => {
    const fetch = respondWith(program("non autorisé"));
    const controller = new AbortController();
    controller.abort();
    await expect(suggestFieldText(inputs({ signal: controller.signal }))).rejects.toMatchObject({ name: "AbortError" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("distinguishes an empty completed stream from a broken stream", async () => {
    const fetch = stubFetch(async () => respond([META,delta("  "),DONE]));
    await expect(suggestFieldText(inputs())).rejects.toMatchObject({info:{type:"empty_stream"}});
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("does not return a complete-looking value from a severed response", async () => {
    const fetch = stubFetch(async () => respond([META, delta(program("6 mL"))]));
    await expect(suggestFieldText(inputs())).rejects.toBeDefined();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("cannot hide a previously streamed statement by replacing the raw response with a full frame", async () => {
    const fetch = stubFetch(async () => respond([
      delta("Une explication non demandée.\n"),
      "event: delta\ndata: " + JSON.stringify({ full: program("6 mL") }) + "\n\n", DONE,
    ]));
    await expect(suggestFieldText(inputs())).rejects.toBeDefined();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    { value: "" }, { value: "a".repeat(481) }, { value: "\uD800" },
    { instruction: "   " }, { instruction: "a".repeat(1601) },
  ])("won't transmit unreviewable inputs %#", async (change) => {
    const fetch = respondWith(program("ne doit pas être demandé"));
    await expect(suggestFieldText(inputs(change))).rejects.toBeDefined();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("single reviewed value: acceptance", () => {
  it("preserves Unicode, quotes, and backslashes across chunks", async () => {
    const expected = '  Le cafe\u0301 « bleu » — “深藍” "💠" \\ essai d’indigo  ';
    const raw = program(expected);
    const separator = raw.indexOf("«");
    const fetch = stubFetch(async () => respond([META, delta(raw.slice(0, separator)), delta(raw.slice(separator)), DONE]));
    await expect(suggestFieldText(inputs())).resolves.toBe(expected);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("accepts only the outer official wrapper from a Gateway completion", async () => {
    const text = "6 mL « indigo »";
    respondWith(["]]>openui:content?thesys=true&libraryVersion=forma-slow-burn", FENCE + "openui-lang",
      program(text), FENCE, "]]>openui:end"].join("\n"));
    await expect(suggestFieldText(inputs())).resolves.toBe(text);
  });

  it.each([
    ["missing string", "root = Surface([result])\nresult = SurfaceHeader(21)"],
    ["empty string", program("   ")],
    ["no change", program(value)],
    ["prose ahead of envelope", "Voilà ma proposition :\n" + program("6 mL")],
    ["unrequested prose after envelope", program("6 mL") + "\nVérifie si c’est bien ça."],
    ["fence hides subsequent prose", FENCE + "openui-lang\n" + program("6 mL") + "\n" + FENCE + "\nNe rien appliquer."],
    ["second statement replaces the value", program("6 mL") + '\nresult = SurfaceHeader("7 mL")'],
    ["orphan left out of root", program("6 mL") + '\nprivateNote = SurfaceHeader("extra")'],
    ["additional invisible data in the title component", 'root = Surface([result])\nresult = SurfaceHeader("6 mL", "unused")'],
    ["action", 'root = Surface([result])\nresult = SurfaceHeader("6 mL", null, "Continue", @PatchSurface("id", "else"))'],
    ["binding instead of a literal", 'root = Surface([result])\nresult = SurfaceHeader($other)\n$other = "7 mL"'],
    ["expression instead of a literal", 'root = Surface([result])\nresult = SurfaceHeader("6" + " mL")'],
    ["invalid JSON escape", 'root = Surface([result])\nresult = SurfaceHeader("6\\x20mL")'],
    ["control character encoded as JSON", program("6\0mL")],
    ["unpaired Unicode surrogate", program("\uD800ml")],
    ["overlong suggested text", program("é".repeat(481))],
    ["overlong raw frame", " ".repeat(9000) + program("6 mL")],
  ])("rejects %s, once and without mutation", async (_, code) => {
    const fetch = respondWith(code);
    await expect(suggestFieldText(inputs())).rejects.toBeDefined();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

