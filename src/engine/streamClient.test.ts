import { afterEach, describe, expect, it, vi } from "vitest";
import { LOCAL_PATCHES, LOCAL_PROGRAMS } from "./scenarios";
import { checkRustHealth, streamOpenUiPatch, streamOpenUiProgram } from "./streamClient";

function programFor(id: string): { title: string; code: string } {
  const program = LOCAL_PROGRAMS[id];
  if (!program) throw new Error(`Missing local program: ${id}`);
  return program;
}

function offlineFetch(): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.reject(new Error("backend offline"))),
  );
}

function rustSse(program: string, scenarioId: string, title: string): Response {
  const encoder = new TextEncoder();
  const frames = [
    `event: meta\ndata: ${JSON.stringify({
      scenarioId,
      title,
      engine: "rust-sse",
      totalLines: program.split("\n").length,
    })}\n\n`,
    ...program.split("\n").map((line) => `event: line\ndata: ${JSON.stringify({ line })}\n\n`),
    'event: done\ndata: {"ok":true}\n\n',
  ];
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const frame of frames) controller.enqueue(encoder.encode(frame));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("streamOpenUiProgram", () => {
  it("transparently falls back to full local line streaming", async () => {
    offlineFetch();
    const chunks: string[] = [];
    const engines: string[] = [];
    const result = await streamOpenUiProgram({
      scenarioId: "savings",
      delayMs: 0,
      signal: new AbortController().signal,
      onChunk: (fullCode, linesReceived) => {
        chunks.push(fullCode);
        expect(linesReceived).toBeGreaterThan(0);
      },
      onMeta: (meta) => engines.push(meta.engine),
    });

    expect(result.metrics.engine).toBe("local-fallback");
    expect(result.code).toBe(programFor("savings").code.trimEnd());
    expect(chunks.at(-1)).toBe(result.code);
    expect(result.metrics.linesReceived).toBe(result.code.split("\n").length);
    expect(result.metrics.ttfcMs).not.toBeNull();
    expect(result.metrics.tokenSavingsPct).toBeGreaterThan(45);
    expect(result.metrics.errorCount).toBe(0);
    expect(engines).toContain("local-fallback");
  });

  it("resolves a free-form prompt to the matching flagship program", async () => {
    offlineFetch();
    const result = await streamOpenUiProgram({
      prompt: "Compare laptops under budget",
      delayMs: 0,
      signal: new AbortController().signal,
      onChunk: () => undefined,
    });

    expect(result.scenarioId).toBe("laptop");
    expect(result.title).toBe(programFor("laptop").title);
    expect(result.code).toBe(programFor("laptop").code.trimEnd());
  });

  it("rejects with AbortError when the signal is already aborted", async () => {
    offlineFetch();
    const controller = new AbortController();
    controller.abort();

    await expect(
      streamOpenUiProgram({
        scenarioId: "sprint",
        signal: controller.signal,
        onChunk: () => undefined,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("consumes the Rust SSE line protocol without losing line breaks", async () => {
    const program = 'root = Surface([header])\nheader = SurfaceHeader("Hello", "Live")';
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(rustSse(program, "savings", "Savings & Runway"))),
    );
    const chunks: string[] = [];
    const metas: Array<{ scenarioId: string; title: string }> = [];

    const result = await streamOpenUiProgram({
      prompt: "savings",
      delayMs: 0,
      signal: new AbortController().signal,
      onChunk: (fullCode) => chunks.push(fullCode),
      onMeta: (meta) => metas.push({ scenarioId: meta.scenarioId, title: meta.title }),
    });

    expect(result.metrics.engine).toBe("rust-sse");
    expect(result.code).toBe(program);
    expect(chunks.at(-1)).toBe(program);
    expect(result.metrics.linesReceived).toBe(2);
    expect(result.title).toBe("Savings & Runway");
    expect(metas.at(-1)).toEqual({ scenarioId: "savings", title: "Savings & Runway" });
  });
});

describe("streamOpenUiPatch", () => {
  it("streams the local patch and merges it into the living program", async () => {
    offlineFetch();
    const lines: string[] = [];
    const base = programFor("savings");
    const result = await streamOpenUiPatch({
      currentCode: base.code,
      patchId: "savings-stress",
      delayMs: 0,
      signal: new AbortController().signal,
      onPatchLine: (patchSoFar, engine) => {
        expect(engine).toBe("local-fallback");
        lines.push(patchSoFar);
      },
    });

    expect(result.engine).toBe("local-fallback");
    expect(result.patchCode).toBe(LOCAL_PATCHES["savings-stress"]?.trimEnd());
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.at(-1)).toBe(result.patchCode);
    expect(result.mergedCode).toContain("8.5% stress yield");
    expect(result.mergedCode).toContain("At $3,900/mo spend");
    expect(result.mergedCode).toContain("Stress-test (8.5% yield) vs 6.5% base");
    expect(result.mergedCode).not.toContain("summaryText");
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("rejects an unknown patch id before streaming", async () => {
    offlineFetch();
    await expect(
      streamOpenUiPatch({
        currentCode: programFor("savings").code,
        patchId: "missing-patch",
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow("Unknown patch");
  });

  it("consumes a Rust SSE patch and merges the streamed statements", async () => {
    const patch =
      'stressTile = MetricTile("At $3,900 monthly spend", @FormatCurrency(1), "8.5% stress yield", "warning")\nmetrics = MetricStrip([stressTile])';
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(rustSse(patch, "savings-stress", "Stress-test"))),
    );
    const lines: string[] = [];

    const result = await streamOpenUiPatch({
      currentCode: programFor("savings").code,
      patchId: "savings-stress",
      delayMs: 0,
      signal: new AbortController().signal,
      onPatchLine: (patchSoFar, engine) => {
        expect(engine).toBe("rust-sse");
        lines.push(patchSoFar);
      },
    });

    expect(result.engine).toBe("rust-sse");
    expect(result.patchCode).toBe(patch);
    expect(result.mergedCode).toContain("At $3,900 monthly spend");
    expect(result.mergedCode).toContain("8.5% stress yield");
    expect(lines.at(-1)).toBe(patch);
  });
});

describe("checkRustHealth", () => {
  it("reports true for a healthy backend", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response(null, { status: 200 }))),
    );
    await expect(checkRustHealth()).resolves.toBe(true);
  });

  it("reports false when the backend is unreachable", async () => {
    offlineFetch();
    await expect(checkRustHealth()).resolves.toBe(false);
  });

  it("reports false immediately for an aborted probe", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(checkRustHealth(controller.signal)).resolves.toBe(false);
  });
});

describe("A published site keeps Instant input on device", () => {
  it("does not post the question to the origin before or after a positive server probe", async () => {
    vi.stubGlobal("location", { hostname: "app.example.org", protocol: "https:" });
    const fetchMock = vi.fn(async () => new Response("OK", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await checkRustHealth();
    fetchMock.mockClear();
    const res = await streamOpenUiProgram({ prompt: "Compare Nova vs Atlas", signal: new AbortController().signal,
      delayMs: 0, onChunk: () => undefined });
    expect(res.code).toContain("EvidenceGrid");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("On this device keeps bundled refinement input local", () => {
  it("never posts the workspace OpenUI to /api/patch, including when backend health is known", async () => {
    vi.stubGlobal("location", { hostname: "localhost", protocol: "http:" });
    const network = vi.fn(async () => new Response("OK", { status: 200 }));
    vi.stubGlobal("fetch", network);
    await expect(checkRustHealth()).resolves.toBe(true);
    network.mockClear();
    const result = await streamOpenUiPatch({ currentCode: programFor("savings").code,
      patchId: "savings-stress", onDeviceOnly: true, mode: "instant", delayMs: 0,
      signal: new AbortController().signal });
    expect(result.engine).toBe("local-fallback");
    expect(result.patchCode).toContain("MetricTile");
    expect(network).not.toHaveBeenCalled();
  });
});
