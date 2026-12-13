import { afterEach, describe, expect, it, vi } from "vitest";
import { streamLiveOpenUi } from "./liveClient";

afterEach(() => { vi.unstubAllGlobals(); });

describe("one approval is one explicit transmission", () => {
  it("neither attaches hidden state nor resends an approved selection after a malformed response", async () => {
    const code = 'root = Surface([head, panel])\nhead = SurfaceHeader("Secret", "Plan")\npanel = ControlPanel("Tune", [sl])\nsl = SliderControl("burn")';
    const body = "event: delta\ndata: " + JSON.stringify({ delta: code + "\n" }) + '\n\nevent: done\ndata: {"ok":true}\n\n';
    const fetchMock = vi.fn((_url: RequestInfo | URL, _init?: RequestInit) =>
      Promise.resolve(new Response(body, { headers: { "Content-Type": "text/event-stream" } })));
    vi.stubGlobal("fetch", fetchMock);
    const repair = vi.fn();
    await expect(streamLiveOpenUi({
      prompt: "Uniquement cette phrase", reviewedSelection: true, approvedVariant:{ origin:"https://api.thesys.dev", provider:"openui-gateway", model:"test-local", source:"env", revision:"0192abcd0192abcd0192abcd0192abcd" },
      currentCode: 'root = Surface([past])\npast = TextBlock("Never transmit")',
      signal: new AbortController().signal, onChunk: vi.fn(), onRepair: repair,
    })).rejects.toMatchObject({ info: { type: "parse_error" } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(repair).not.toHaveBeenCalled();
    const sent = String(fetchMock.mock.calls[0]?.[1]?.body);
    expect(sent).toContain("Uniquement cette phrase");
    expect(sent).not.toMatch(/Never transmit|Secret/);
  });
});
