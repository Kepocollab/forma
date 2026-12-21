import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Renderer } from "@openuidev/react-lang";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as postGitHub } from "../../api/github";
import { GET as getGoogle, POST as postGoogle } from "../../api/google";
import { DELETE as deleteMonid, GET as getMonid, POST as postMonid } from "../../api/monid";
import { clipLines, MAX_CODE_CHARS } from "../../server/liveAttachments";
import { clampAvatarMenuY, HANDLE_CLEAR as AV_HANDLE_CLEAR } from "@/components/companion/trait/AvatarSizeMenu";
import { fetchCompanionRawWithStatus, fetchCompanionReply } from "@/desktop/companionStream";
import { computeCompanionSlotPos, HANDLE_CLEAR, resolveDockedCompanionSpot } from "@/desktop/desktopLayout";
import { classifyLiveError } from "@/desktop/liveErrorNotice";
import { isCompactMetricFigure, metricStripGridClass } from "@/openui/components/blocks/MetricBlocks";
import { columnTemplate, tableMinWidth } from "@/openui/components/interactive/dataTableHelpers";
import { formaLibrary } from "@/openui/library";
import { fetchWithTimeout } from "./transport";

const savedEnv = { ...process.env };

afterEach(() => {
  process.env = { ...savedEnv };
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Part 1 — Narrow-card MetricStrip, DataTable, and Lasso surface CSS", () => {
  it("raises MetricStrip breakpoints so 4-tile strips stay 2x2 in 496px Lasso cards and keeps figures/labels unbroken", () => {
    expect(metricStripGridClass(3)).toContain("@[420px]:grid-cols-3");
    expect(metricStripGridClass(5)).toContain("@[440px]:grid-cols-3");
    expect(metricStripGridClass(5)).toContain("@[440px]:[&>*:last-child]:col-span-2");
    expect(metricStripGridClass(6)).toContain("@[440px]:grid-cols-3");
    expect(metricStripGridClass(4)).toContain("@[540px]:grid-cols-4");
    expect(metricStripGridClass(4)).not.toContain("@[460px]:grid-cols-4");

    const code = [
      "root = Surface([kpis, tbl])",
      "kpis = MetricStrip([m0, m1, m2, m3])",
      'm0 = MetricTile("Planned", "$890")',
      'm1 = MetricTile("Actual", "$905")',
      'm2 = MetricTile("Delta", "+$15", "+1.7%", "warning")',
      'm3 = MetricTile("Categories", "5")',
      'tbl = DataTable("Budget Q4", ["Category", "Planned", "Actual", "Delta"], [r0, r1])',
      'r0 = TableRow("r0", ["Hosting", "$120", "$118", "-$2"])',
      'r1 = TableRow("r1", ["Design", "$480", "$520", "+$40"])',
    ].join("\n");
    const html = renderToStaticMarkup(createElement(Renderer, { response: code, library: formaLibrary }));
    expect(html).toContain("@[540px]:grid-cols-4");
    expect(html).toContain("text-[15px]");
    expect(html).toContain("@[360px]:text-[17px]");
    expect(html).toContain("@[480px]:text-[19px]");
    expect(html).toContain("px-3 py-2.5 @[380px]:px-3.5 @[380px]:py-3");
    expect(html).toContain('data-numeric="true"');
    expect(html).toContain("inline-block whitespace-nowrap");
    expect(html).toContain("w-0 opacity-0 scale-75");
    expect(html).not.toContain("min-w-[20rem]");
    expect(html).toContain("min-width:374px");
    for (const fig of ["$890", "+$15", "1.2k €", "15 €/mo", "3.5 GB", "4.8 / 5", "18 °C", "$120–$180", "USD 890", "+1.7%"]) {
      expect(isCompactMetricFigure(fig), fig).toBe(true);
    }
    expect(isCompactMetricFigure("Atelier Horizon Architecture & Conseil")).toBe(false);
  });

  it("sets non-crushing DataTable column templates and matching horizontal scroll min-widths", () => {
    expect(columnTemplate(1)).toBe("minmax(0, 1fr)");
    expect(columnTemplate(2)).toBe("minmax(120px, 1fr) minmax(92px, 1.25fr)");
    expect(columnTemplate(4)).toBe("minmax(116px, 1.55fr) repeat(3, minmax(86px, 1fr))");
    expect(tableMinWidth(1)).toBeUndefined();
    expect(tableMinWidth(2)).toBe(212);
    expect(tableMinWidth(3)).toBe(288);
    expect(tableMinWidth(4)).toBe(374);
  });

  it("uses tapered 2px hairline and container-aware narrow badge hiding in lasso stylesheets", () => {
    const lassoCss = readFileSync(new URL("../styles/lasso.css", import.meta.url), "utf8");
    const surfCss = readFileSync(new URL("../styles/lassoSurface.css", import.meta.url), "utf8");
    expect(lassoCss).toContain("container-type: inline-size;");
    expect(lassoCss).toContain("height: 2px; opacity: 0.72;");
    expect(lassoCss).toContain("linear-gradient(90deg, transparent 0%, var(--lasso-ink, var(--ink-steel)) 14%");
    expect(surfCss).toContain("@container (max-width: 360px)");
    expect(surfCss).toMatch(/@container\s*\(max-width:\s*360px\)[\s\S]*\.lasso-surface-badge\s*\{\s*display:\s*none;\s*\}/);
  });
});

describe("Part 2 — Native .ns-handle bottom-right clearance", () => {
  it("reserves HANDLE_CLEAR = 74 on bottom-right for Trait, Ask bar, and AvatarSizeMenu in native overlay", () => {
    expect(HANDLE_CLEAR).toBe(74);
    expect(AV_HANDLE_CLEAR).toBe(74);
    vi.stubGlobal("document", { documentElement: { dataset: { shell: "native" } } });
    const vp = { w: 1440, h: 900 };
    const spot = resolveDockedCompanionSpot(vp, [], null, 30);
    expect(spot.x + 30 <= vp.w - 74 || spot.y + 30 <= vp.h - 74).toBe(true);
    const bar = computeCompanionSlotPos({ x: 1380, y: 840 }, vp, 380, 46, 36, false);
    const top = bar.above ? bar.y - 46 : bar.y;
    const right = bar.x + bar.width / 2;
    expect(right <= vp.w - 74 || top + 46 <= vp.h - 74).toBe(true);
    expect(clampAvatarMenuY(840, 1200, 286, 48, 1440, 900, 844, true)).toBe(900 - 74 - 48);
    expect(clampAvatarMenuY(840, 1200, 286, 48, 1440, 900, 844, false)).toBe(840);
  });
});

describe("Part 3 — Monid per-visitor cookie isolation & 38s polling deadline", () => {
  it("isolates per-visitor Monid keys in HttpOnly SameSite=Lax cookies with conditional Secure", async () => {
    delete process.env.MONID_API_KEY;
    const setRes = await postMonid(new Request("https://forma.vercel.app/api/monid/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apiKey: "fixture-monid-visitor-a" }),
    }));
    expect(setRes.status).toBe(200);
    expect(await setRes.json()).toMatchObject({ ok: true, configured: true, hasEnvKey: false });
    const setCookie = setRes.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("forma_monid_key=");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Secure");

    const cookiePair = setCookie.split(";")[0] ?? "";
    const visitorA = await getMonid(new Request("https://forma.vercel.app/api/monid/status", { headers: { Cookie: cookiePair } }));
    expect(await visitorA.json()).toMatchObject({ configured: true });
    const visitorB = await getMonid(new Request("https://forma.vercel.app/api/monid/status"));
    expect(await visitorB.json()).toMatchObject({ configured: false });

    // Localhost HTTP omits Secure so local dev cookies persist
    const localRes = await postMonid(new Request("http://127.0.0.1:5178/api/monid/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apiKey: "fixture-monid-local-key" }),
    }));
    expect(localRes.headers.get("set-cookie") ?? "").not.toContain("Secure");

    // DELETE /config disables only Visitor A without affecting Visitor B's env key
    process.env.MONID_API_KEY = "fixture-server-env-key";
    const delRes = await deleteMonid(new Request("https://forma.vercel.app/api/monid/config", { method: "DELETE" }));
    const disabledCookie = (delRes.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    expect(await delRes.json()).toMatchObject({ configured: false, hasEnvKey: true });
    const bAfterDel = await getMonid(new Request("https://forma.vercel.app/api/monid/status"));
    expect(await bAfterDel.json()).toMatchObject({ configured: true, hasEnvKey: true });
    const aAfterDel = await getMonid(new Request("https://forma.vercel.app/api/monid/status", { headers: { Cookie: disabledCookie } }));
    expect(await aAfterDel.json()).toMatchObject({ configured: false, hasEnvKey: true });

    // BYOK visitor must never read or populate the shared env cache or consume env daily quota
    let upCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
      upCalls += 1;
      const auth = (init?.headers as Record<string, string>)?.Authorization ?? "";
      return new Response(JSON.stringify({ ok: true, owner: auth.includes("visitor-a") ? "byok" : "env" }), { status: 200 });
    }));
    const body = JSON.stringify({ query: "shared-cache-isolation-probe" });
    const byokRun = await postMonid(new Request("https://forma.vercel.app/api/monid/discover", {
      method: "POST", headers: { "Content-Type": "application/json", Cookie: cookiePair }, body,
    }));
    expect(await byokRun.json()).toMatchObject({ owner: "byok", cached: false });
    const envRun = await postMonid(new Request("https://forma.vercel.app/api/monid/discover", {
      method: "POST", headers: { "Content-Type": "application/json" }, body,
    }));
    expect(await envRun.json()).toMatchObject({ owner: "env", cached: false });
    const byokSecond = await postMonid(new Request("https://forma.vercel.app/api/monid/discover", {
      method: "POST", headers: { "Content-Type": "application/json", Cookie: cookiePair }, body,
    }));
    expect(await byokSecond.json()).toMatchObject({ owner: "byok", cached: false });
    expect(upCalls).toBe(3);
  });

  it("stops Monid 202 polling before the 38s wall-clock deadline and returns 202 cleanly", async () => {
    vi.useFakeTimers();
    process.env.MONID_API_KEY = "fixture-monid-poll-key";
    let polls = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST") {
        vi.advanceTimersByTime(35_000);
        return new Response(JSON.stringify({ runId: "run_deadline_1", status: "RUNNING" }), { status: 202 });
      }
      polls += 1;
      vi.advanceTimersByTime(2_500);
      return new Response(JSON.stringify({ runId: "run_deadline_1", status: "RUNNING" }), { status: 200 });
    }));
    const pending = postMonid(new Request("https://forma.vercel.app/api/monid/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "price_check", query: "deadline-probe" }),
    }));
    await vi.runAllTimersAsync();
    const res = await pending;
    expect(res.status).toBe(202);
    expect(polls).toBeLessThanOrEqual(1);
  });
});

describe("Part 3 — clipLines, Google/GitHub hardening, transport abort binding, companion timeout", () => {
  it("clips code cleanly on newline boundaries at MAX_CODE_CHARS = 16_000", () => {
    expect(MAX_CODE_CHARS).toBe(16_000);
    expect(clipLines("a = 1\nb = 2\nc = 3", 10)).toBe("a = 1");
    expect(clipLines("a = 1\nb = 2\nc = 3", 11)).toBe("a = 1\nb = 2");
    expect(clipLines("singlelinewithoutbreaks", 6)).toBe("single");
  });

  it("derives Google redirect_uri and callback postMessage origin strictly from req.url and attaches AbortSignal on GitHub OAuth", async () => {
    process.env.FORMA_GOOGLE_CLIENT_ID = "fixture-google-cid";
    const startRes = await postGoogle(new Request("https://forma-tau-ten.vercel.app/api/google/auth/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ origin: "https://evil.example" }),
    }));
    const startJson = await startRes.json() as { authUrl: string };
    expect(startJson.authUrl).toContain(encodeURIComponent("https://forma-tau-ten.vercel.app/api/google/auth/callback"));
    expect(startJson.authUrl).not.toContain("evil.example");

    const cbRes = await getGoogle(new Request("https://forma-tau-ten.vercel.app/api/google/auth/callback?error=access_denied"));
    const cbHtml = await cbRes.text();
    expect(cbHtml).toContain('"https:\\/\\/forma-tau-ten.vercel.app"');
    expect(cbHtml).not.toContain(',"*"');

    // Tampered redirect_uri in pending cookie must be rejected before calling Google token endpoint
    const tampered = Buffer.from(JSON.stringify({ s: "st1", v: "ver1", r: "https://evil.example/cb", sv: ["gmail"], t: Math.floor(Date.now() / 1000) }), "utf8").toString("base64url");
    const badCb = await getGoogle(new Request("https://forma-tau-ten.vercel.app/api/google/auth/callback?code=c1&state=st1", {
      headers: { Cookie: `forma_g_pending=${tampered}` },
    }));
    expect(await badCb.text()).toContain("invalid_state");

    process.env.FORMA_GITHUB_CLIENT_ID = "fixture-gh-cid";
    let capturedSignal: AbortSignal | null | undefined;
    vi.stubGlobal("fetch", vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      capturedSignal = init?.signal;
      return new Response(JSON.stringify({ device_code: "dev1", user_code: "ABCD-1234", interval: 5 }), { status: 200 });
    }));
    const ghRes = await postGitHub(new Request("https://forma-tau-ten.vercel.app/api/github/oauth/start", { method: "POST" }));
    expect(ghRes.status).toBe(200);
    expect(capturedSignal).toBeInstanceOf(AbortSignal);
  });

  it("keeps caller AbortSignal bound to fetch after headers resolve while clearing the header timeout", async () => {
    vi.useFakeTimers();
    let fetchSignal: AbortSignal | null | undefined;
    vi.stubGlobal("fetch", vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      fetchSignal = init?.signal;
      return new Response("ok", { status: 200 });
    }));
    const caller = new AbortController();
    const res = await fetchWithTimeout("https://example.test/api/live", { method: "POST" }, caller.signal, 50);
    expect(res.status).toBe(200);
    expect(fetchSignal?.aborted).toBe(false);
    // Header timer cleared: advancing past timeoutMs must NOT abort the active SSE stream
    vi.advanceTimersByTime(500);
    expect(fetchSignal?.aborted).toBe(false);
    // Caller abort during SSE body streaming MUST propagate immediately
    caller.abort();
    expect(fetchSignal?.aborted).toBe(true);
  });

  it("returns non-retryable timeout error after 45s in companionStream without double retry", async () => {
    vi.useFakeTimers();
    let calls = 0;
    vi.stubGlobal("fetch", vi.fn((_url: RequestInfo | URL, init?: RequestInit) => {
      calls += 1;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      });
    }));
    const rawPromise = fetchCompanionRawWithStatus("Hello", "STRICT: test", undefined, false);
    await vi.advanceTimersByTimeAsync(45_000);
    const raw = await rawPromise;
    expect(raw.nonRetryable).toBe(true);
    expect(raw.error).toMatchObject({ type: "timeout", status: 504 });
    expect(classifyLiveError(raw.error)).toBe("provider");
    expect(classifyLiveError({ type: "timeout", message: "The live gateway did not respond in time." })).toBe("provider");
    expect(calls).toBe(1);

    // In-stream SSE upstream_timeout on HTTP 200 must also normalize to non-retryable 504 timeout & classify as provider error
    vi.useRealTimers();
    const enc = new TextEncoder();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      start(ctrl) {
        ctrl.enqueue(enc.encode('event: error\ndata: {"error":{"type":"upstream_timeout","message":"Upstream provider timed out."}}\n\n'));
        ctrl.close();
      },
    }), { status: 200, headers: { "Content-Type": "text/event-stream" } })));
    const sseTimeout = await fetchCompanionRawWithStatus("Hello", "STRICT: test", undefined, false);
    expect(sseTimeout).toMatchObject({ nonRetryable: true, status: 504, error: { type: "timeout", status: 504 } });
    expect(classifyLiveError(sseTimeout.error)).toBe("provider");

    vi.useFakeTimers();
    calls = 0;
    vi.stubGlobal("fetch", vi.fn((_url: RequestInfo | URL, init?: RequestInit) => {
      calls += 1;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      });
    }));
    const replyPromise = fetchCompanionReply("Hello", "en");
    await vi.advanceTimersByTimeAsync(46_000);
    const reply = await replyPromise;
    expect(reply).toContain("[CANNOT]");
    expect(calls).toBe(1);
  });
});
