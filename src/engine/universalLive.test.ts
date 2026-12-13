import { createParser } from "@openuidev/lang-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formaLibrary } from "@/openui/library";
import { cityChoiceExample, incidentExample, runwayExample, trainingExample } from "@/openui/promptExamples";
import { clearLiveKey, streamLiveOpenUi } from "./liveClient";
import { buildRepairPrompt } from "./liveRepair";
import { streamOpenUiPatch } from "./patchClient";
import { decodeShareHash, encodeSharePayload } from "./shareLink";

type FetchImpl = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
const parser = createParser(formaLibrary.toJSONSchema(), formaLibrary.root);
function sseResponse(frames: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({ start(c) { for (const f of frames) c.enqueue(encoder.encode(f)); c.close(); } });
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}
function deltaFrame(delta: string): string { return `event: delta\ndata: ${JSON.stringify({ delta })}\n\n`; }
function stubFetch(impl: FetchImpl) { const mock = vi.fn(impl); vi.stubGlobal("fetch", mock); return mock; }
function expectClean(code: string): void {
  const r = parser.parse(code);
  expect(r.meta.errors).toEqual([]); expect(r.meta.unresolved).toEqual([]); expect(r.meta.orphaned).toEqual([]);
}
beforeEach(async () => { stubFetch(() => Promise.reject(new Error("offline"))); await clearLiveKey(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("universal live patching", () => {
  it("routes an unknown PatchSurface id to Live mode patch, merges and validates clean", async () => {
    const patchLines = ["$t5 = false", 'plan = TimelineBoard("10-week plan", $phase, [t1, t2, t3, t4, t5])', 't5 = TimelineItem("tempo2", "Build", "Threshold session with warm-up", "Wednesday", $t5, "Added live")'];
    const fetchMock = stubFetch(() => Promise.resolve(sseResponse([deltaFrame(`${patchLines[0]}\n`), deltaFrame(`${patchLines.slice(1).join("\n")}\n`), 'event: done\ndata: {"ok":true}\n\n'])));
    const patched = await streamOpenUiPatch({ currentCode: trainingExample, patchId: "add-train-option", label: "Add threshold session", mode: "live", signal: new AbortController().signal });
    expect(patched.engine).toBe("live-gateway"); expect(patched.mergedCode).toContain("tempo2"); expectClean(patched.mergedCode);
    expect(fetchMock).toHaveBeenCalledTimes(1); expect(String(fetchMock.mock.calls[0]?.[0])).toBe("/api/live");
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as Record<string, unknown>;
    expect(body.mode).toBe("patch"); expect(body.patchId).toBe("add-train-option"); expect(body.label).toBe("Add threshold session");
  });

  it("does not contact even a configured gateway without explicit live mode", async () => {
    const fetchMock = stubFetch(() => Promise.reject(new Error("No traffic allowed")));
    const options = { currentCode: runwayExample, patchId: "refine-in-place", mode: "instant" as const,
      liveAvailable: true, signal: new AbortController().signal };
    const updated = await streamOpenUiPatch({ ...options, instruction: "Relabel all amounts in euros without converting" });
    expect(updated.mergedCode).toContain("€");
    await expect(streamOpenUiPatch({ ...options, instruction: "Unrecognized request" })).rejects.toThrow("Connect a Live API key");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refines currency locally in Instant mode without any live key", async () => {
    const patched = await streamOpenUiPatch({ currentCode: runwayExample, patchId: "switch-to-euros", instruction: "Relabel all amounts in euros without converting", mode: "instant", signal: new AbortController().signal });
    expect(patched.engine).toBe("local-fallback"); expect(patched.mergedCode).toContain("€"); expect(patched.mergedCode).not.toContain('"$"'); expectClean(patched.mergedCode);
  });

  it("never commits invalid OpenUI from Instant refine (createParser-verified)", async () => {
    const orphaned = ['root = Surface([head])', 'head = SurfaceHeader("Runway", "Plan")', 'orphan = MetricTile("Cash", @FormatCurrency(1))', "$rate = 5"].join("\n");
    expect(parser.parse(orphaned).meta.orphaned).toContain("orphan");
    await expect(streamOpenUiPatch({ currentCode: orphaned, patchId: "tune-rate", instruction: "Set $rate to 42", mode: "instant", signal: new AbortController().signal })).rejects.toThrow("Connect a Live API key");
  });

  it("buildRepairPrompt in patch mode asks for delta statements with surface context", () => {
    const prompt = buildRepairPrompt("Add a train option", "broken = Bogus(", ["syntax: broken"], { mode: "patch", currentSurface: trainingExample });
    expect(prompt).toContain("ONLY the 2-6 corrected delta statements"); expect(prompt).toContain("Current surface:"); expect(prompt).toContain("root = Surface");
    expect(prompt).not.toContain("complete corrected program only");
    expect(buildRepairPrompt("x", "y", ["e"])).toContain("complete corrected program only");
  });

  it("silently repairs a fenced, smart-quoted, broken Live response on one retry", async () => {
    const valid = ["root = Surface([head, metrics])", 'head = SurfaceHeader("Runway", "Plan")', 'metrics = MetricStrip([MetricTile("Cash", @FormatCurrency(1200))])'].join("\n");
    let call = 0;
    const fetchMock = stubFetch(() => {
      call += 1;
      if (call === 1) return Promise.resolve(sseResponse([deltaFrame("```openui\nroot = Surface([head, metrics]);\nhead = SurfaceHeader(“Runway”, “Plan”);\n"), deltaFrame('metrics = MetricStrip([MetricTile("Cash")]);\n```'), 'event: done\ndata: {"ok":true}\n\n']));
      return Promise.resolve(sseResponse([deltaFrame(`${valid.split("\n").slice(0, 2).join("\n")}\n`), deltaFrame(`${valid.split("\n")[2] ?? ""}\n`), 'event: done\ndata: {"ok":true}\n\n']));
    });
    const chunks: string[] = [];
    const result = await streamLiveOpenUi({ prompt: "Build my runway surface", signal: new AbortController().signal, onChunk: (code) => chunks.push(code) });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as { prompt: string };
    expect(secondBody.prompt).toContain("Parser errors"); expect(result.code).toBe(valid); expect(chunks.at(-1)).toBe(valid); expectClean(result.code);
  });
});

describe("serverless share links", () => {
  it("round-trips a deflate-raw payload and bakes $state in", async () => {
    const token = await encodeSharePayload({ title: "Half-marathon plan", scenarioId: "training", code: trainingExample, state: { $weeklyKm: 40 } });
    expect(token.startsWith("d.")).toBe(true);
    const decoded = await decodeShareHash(`#forma=${token}`);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) { expect(decoded.title).toBe("Half-marathon plan"); expect(decoded.scenarioId).toBe("training"); expect(decoded.code).toContain("$weeklyKm = 40"); expectClean(decoded.code); }
  });
  it("falls back to raw u. encoding without CompressionStream and accepts bare tokens", async () => {
    vi.stubGlobal("CompressionStream", undefined);
    const token = await encodeSharePayload({ title: "City choice", scenarioId: "city", code: cityChoiceExample });
    expect(token.startsWith("u.")).toBe(true);
    vi.unstubAllGlobals();
    const decoded = await decodeShareHash(token);
    expect(decoded.ok).toBe(true); if (decoded.ok) expect(decoded.code).toBe(cityChoiceExample);
  });
  it("rejects tampered payloads and invalid OpenUI", async () => {
    expect((await decodeShareHash("#forma=not-a-real-token!!")).ok).toBe(false);
    expect((await decodeShareHash("#forma=")).ok).toBe(false);
    const bogus = await encodeSharePayload({ title: "Broken", scenarioId: "x", code: 'root = Surface([head])\nhead = BogusWidget("x")' });
    expect((await decodeShareHash(`#forma=${bogus}`)).ok).toBe(false);
  });
  it("rejects oversized share tokens before decoding", async () => {
    expect(await decodeShareHash(`#forma=d.${"A".repeat(24_001)}`)).toEqual({ ok: false, error: "Share link is too large." });
  });
  it("rejects a deflate bomb that decompresses beyond 16 KB", async () => {
    const payload = JSON.stringify({ v: 1, t: "Bomb", s: "live", c: `root = Surface([head])\nhead = SurfaceHeader("T", "P")\n${" ".repeat(20_000)}` });
    const compressed = new Uint8Array(await new Response(new Blob([new TextEncoder().encode(payload)]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
    let binary = ""; for (let i = 0; i < compressed.length; i += 0x8000) binary += String.fromCharCode(...compressed.subarray(i, i + 0x8000));
    const token = `d.${btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
    expect(token.length).toBeLessThan(24_000);
    expect(await decodeShareHash(`#forma=${token}`)).toEqual({ ok: false, error: "Share link is too large." });
  });
});

const freelancePricing = `$rate = 145
$hours = 26
$retainer = true
root = Surface([head, metrics, controls, next])
head = SurfaceHeader("Freelance pricing", "Consulting", "Copy rates", @CopySummary("Freelance rates", "Hold the rate."))
metrics = MetricStrip([mWeek, mRet])
mWeek = MetricTile("Weekly billable", @FormatCurrency($rate * $hours), $hours + " h booked", "positive")
mRet = MetricTile("Retainer", $retainer == true ? "Active" : "Off", "Monthly anchor", "signal")
controls = ControlPanel("Tune the rate", [slRate, slHours, guard])
slRate = SliderControl("rate", "Hourly rate", $rate, 80, 260, 5, "$", "/ h")
slHours = SliderControl("hours", "Billable hours", $hours, 8, 40, 1, null, " h")
guard = ChecklistBoard("Guardrails", [r1])
r1 = CheckItem("retainer", "Keep one anchor retainer", $retainer, "monthly")
next = ActionStrip([aCopy, aPatch])
aCopy = ActionButton("Copy rate card", "primary", @CopySummary("Rate card", "Weekly billable " + @FormatCurrency($rate * $hours) + "."))
aPatch = ActionButton("Add a day-rate tier", "secondary", @PatchSurface("add-rate-tier", "Add a day-rate tier"))`;

const evLeaseBuy = `$payment = 540
$mode = "Lease"
$months = 48
root = Surface([head, metrics, controls, next])
head = SurfaceHeader("EV lease vs buy", "48 months", "Copy comparison", @CopySummary("EV comparison", "Lease keeps the exit flexible."))
metrics = MetricStrip([mPay, mTotal, mMode])
mPay = MetricTile("Monthly payment", @FormatCurrency($payment), "All-in estimate", "neutral")
mTotal = MetricTile($months + "-month cost", @FormatCurrency($payment * $months), "Before fuel savings", "signal")
mMode = MetricTile("Structure", $mode, "Lease keeps flexibility", "positive")
controls = ControlPanel("Compare structures", [slPay, modeBar, slMonths])
slPay = SliderControl("payment", "Monthly payment", $payment, 320, 900, 10, "$", "/ mo")
modeBar = ChoiceBar("mode", "Structure", $mode, ["Lease", "Buy", "Finance"])
slMonths = SliderControl("months", "Horizon", $months, 24, 84, 12, null, " months")
next = ActionStrip([aCopy, aPatch])
aCopy = ActionButton("Copy EV comparison", "primary", @CopySummary("EV comparison", $mode + " at " + @FormatCurrency($payment) + " per month."))
aPatch = ActionButton("Stress-test residuals", "secondary", @PatchSurface("stress-test-residuals", "Stress-test residuals"))`;

const sabbaticalRunway = `$cash = 64000
$spend = 2900
$agreed = false
root = Surface([head, spark, metrics, controls, next])
head = SurfaceHeader("Sabbatical runway", "12 months off", "Copy plan", @CopySummary("Sabbatical plan", "Cover the leave first."))
spark = SparkBar("Months covered vs target", @Round($cash / $spend, 1), 18, "18-month sabbatical target")
metrics = MetricStrip([mCash, mMonths])
mCash = MetricTile("Savings", @FormatCurrency($cash), "Across savings accounts", "neutral")
mMonths = MetricTile("Runway", @Round($cash / $spend, 1) + " mo", "Target is 18 months", "positive")
controls = ControlPanel("Plan the leave", [slCash, slSpend, guard])
slCash = SliderControl("cash", "Savings", $cash, 20000, 140000, 1000, "$", null)
slSpend = SliderControl("spend", "Monthly spend", $spend, 1500, 5200, 100, "$", "/ mo")
guard = ChecklistBoard("Before you go", [l1])
l1 = CheckItem("agree", "Agree the return date in writing", $agreed, "HR")
next = ActionStrip([aCopy, aPatch])
aCopy = ActionButton("Copy sabbatical plan", "primary", @CopySummary("Sabbatical plan", @Round($cash / $spend, 1) + " months covered."))
aPatch = ActionButton("Extend the leave", "secondary", @PatchSurface("extend-sabbatical", "Extend the leave"))`;

const startupOffer = `$pick = "alpha"
$wCash = 50
$wEquity = 25
$wRole = 25
root = Surface([head, board, next])
head = SurfaceHeader("Startup offer comparison", "3 offers", "Copy ranking", @CopySummary("Offer ranking", "Atlas leads on cash and fit."))
board = WeightedMatrix("Offers ranked live", $pick, [cCash, cEquity, cRole], [oAlpha, oBeta, oGamma])
cCash = MatrixCriterion("cash", "Cash salary", $wCash)
cEquity = MatrixCriterion("equity", "Equity upside", $wEquity)
cRole = MatrixCriterion("role", "Role fit", $wRole)
oAlpha = MatrixCandidate("alpha", "Atlas (Series B)", @FormatCurrency(185000), [88, 62, 80], "Stable team, clear staff path", "Equity is paper until exit", "Safe", @Set($pick, "alpha"))
oBeta = MatrixCandidate("beta", "Beacon (seed)", @FormatCurrency(150000), [64, 95, 92], "Founding-adjacent scope", "Runway under a year", "Bold", @Set($pick, "beta"))
oGamma = MatrixCandidate("gamma", "Gamma (public)", @FormatCurrency(210000), [96, 30, 55], "Highest cash, slower scope", "Narrow role, less learning", "Cash", @Set($pick, "gamma"))
next = ActionStrip([aCopy, aPatch])
aCopy = ActionButton("Copy offer ranking", "primary", @CopySummary("Offer ranking", "Atlas balances cash, equity and fit."))
aPatch = ActionButton("Add another offer", "secondary", @PatchSurface("add-offer-option", "Add another offer"))`;

const conferenceTravel = `$days = 4
$budget = 2600
$pFlight = 24
$pHotel = 46
$pFood = 30
root = Surface([head, metrics, controls, split, next])
head = SurfaceHeader("Conference travel budget", "4 days", "Copy budget", @CopySummary("Conference budget", "Flights first, then the hotel."))
metrics = MetricStrip([mBudget, mDay])
mBudget = MetricTile("Total budget", @FormatCurrency($budget), "Flights, hotel, food", "neutral")
mDay = MetricTile("Per day", @FormatCurrency(@Round($budget / $days, 0)), $days + " conference days", "signal")
controls = ControlPanel("Tune the trip", [slBudget, slDays])
slBudget = SliderControl("budget", "Total budget", $budget, 1200, 6000, 100, "$", null)
slDays = SliderControl("days", "Conference days", $days, 2, 7, 1, null, " days")
split = BudgetSplit("Budget split", $budget, " total", [bFlight, bHotel, bFood], "$")
bFlight = BudgetSlice("flights", "Flights", $pFlight, 25, "signal")
bHotel = BudgetSlice("hotel", "Hotel", $pHotel, 45, "neutral")
bFood = BudgetSlice("food", "Food and transit", $pFood, 30, "positive")
next = ActionStrip([aCopy, aPatch])
aCopy = ActionButton("Copy travel budget", "primary", @CopySummary("Conference budget", "Total " + @FormatCurrency($budget) + "."))
aPatch = ActionButton("Cut hotel cost", "secondary", @PatchSurface("cut-hotel-cost", "Cut hotel cost"))`;

const studyHours = `$subject = "Statistics"
$h1 = 35
$h2 = 25
$h3 = 20
$h4 = 20
$done1 = true
$done2 = false
root = Surface([head, split, subjectSel, checks, next])
head = SurfaceHeader("Weekly study plan", "14 h", "Copy plan", @CopySummary("Study plan", "Statistics drills lead the week."))
split = BudgetSplit("Where 14 study hours go", 14, " h", [sStats, sAlgo, sRead, sRest], null)
sStats = BudgetSlice("stats", "Statistics drills", $h1, 35, "signal")
sAlgo = BudgetSlice("algo", "Algorithms practice", $h2, 25, "neutral")
sRead = BudgetSlice("read", "Reading and notes", $h3, 20, "positive")
sRest = BudgetSlice("rest", "Review and rest", $h4, 20, "warning")
subjectSel = SelectControl("subject", "Focus subject", $subject, ["Statistics", "Algorithms", "Databases", "Languages"])
checks = ChecklistBoard("This week", [c1, c2])
c1 = CheckItem("drills", "Finish two statistics drill sets", $done1, "done")
c2 = CheckItem("mock", "Sit one timed mock paper", $done2, "due Sat")
next = ActionStrip([aCopy, aPatch])
aCopy = ActionButton("Copy study plan", "primary", @CopySummary("Study plan", "Focus subject " + $subject + "."))
aPatch = ActionButton("Add a study session", "secondary", @PatchSurface("add-study-session", "Add a study session"))`;

const saasLaunch = `$channel = "Waitlist email"
$phase = "All"
$a1 = true
$a2 = false
$a3 = false
$t1 = false
$t2 = false
$t3 = false
root = Surface([head, metrics, planCheck, timeline, channelSel, next])
head = SurfaceHeader("SaaS launch checklist", "Launch week", "Copy launch plan", @CopySummary("Launch plan", "Email the waitlist first."))
metrics = MetricStrip([mWait, mChan])
mWait = MetricTile("Waitlist", "1,200 signups", "Growing daily", "neutral")
mChan = MetricTile("Lead channel", $channel, "First announcement", "positive")
planCheck = ChecklistBoard("Launch tasks", [a1, a2, a3])
a1 = CheckItem("dryrun", "Dry-run the onboarding flow", $a1, "done")
a2 = CheckItem("pricing", "Publish the pricing page", $a2, "due Wed")
a3 = CheckItem("support", "Staff the launch-day inbox", $a3, "due Fri")
timeline = TimelineBoard("Launch runway", $phase, [t1, t2, t3])
t1 = TimelineItem("dry", "Prep", "Internal dry run with the whole team", "Week 1", $t1, "Fix the top three rough edges")
t2 = TimelineItem("ship", "Launch", "Public launch post goes live", "Launch day", $t2, "Email first, community second")
t3 = TimelineItem("retro", "Follow-up", "Read day-one feedback and ship fixes", "Week after", $t3, "One fix shipped per day")
channelSel = SelectControl("channel", "Launch channel", $channel, ["Waitlist email", "Product Hunt", "Community post", "Partner newsletter"])
next = ActionStrip([aCopy, aPatch])
aCopy = ActionButton("Copy launch plan", "primary", @CopySummary("Launch plan", "Lead channel " + $channel + "."))
aPatch = ActionButton("Add a launch task", "secondary", @PatchSurface("add-launch-task", "Add a launch task"))`;

describe("out-of-catalog multi-domain programs", () => {
  it("parses all 11 finance and non-finance programs with zero errors", () => {
    const cases: ReadonlyArray<[string, string]> = [
      ["runway (finance)", runwayExample], ["freelance pricing (finance)", freelancePricing], ["EV lease vs buy (finance)", evLeaseBuy],
      ["sabbatical runway (finance)", sabbaticalRunway], ["startup offer comparison (finance)", startupOffer], ["conference travel budget (finance)", conferenceTravel],
      ["half-marathon training (non-finance)", trainingExample], ["city relocation matrix (non-finance)", cityChoiceExample],
      ["incident triage checklist (non-finance)", incidentExample], ["weekly study hours (non-finance)", studyHours], ["SaaS launch checklist (non-finance)", saasLaunch],
    ];
    for (const [name, code] of cases) {
      const r = parser.parse(code);
      expect(r.meta.errors, name).toEqual([]); expect(r.meta.unresolved, name).toEqual([]); expect(r.meta.orphaned, name).toEqual([]);
    }
    for (const code of [trainingExample, cityChoiceExample, incidentExample, studyHours, saasLaunch]) {
      expect(code).not.toContain("@FormatCurrency"); expect(code).not.toContain('"$"');
    }
  });
});
