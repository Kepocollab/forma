import { Renderer } from "@openuidev/react-lang";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseFormaProgram } from "@/engine/openuiParser";
import { resolveLocalScenario } from "@/engine/scenarios";
import { FormaHostContext } from "@/openui/hostContext";
import { formaLibrary } from "@/openui/library";

const code = resolveLocalScenario({ prompt: "Compare Nova vs Atlas for video editing" }).code;
const options = ["Nova", "Atlas"];
const time = { label: "Export time", unit: "min", goal: "min", limit: "", values: ["6", "5"] };
const money = { label: "Price", unit: "€", goal: "min", limit: "", values: ["20", "25"] };

function copy(rows: typeof time[], priority: number | null = null, names = options, lang = "en") {
  return formaLibrary.functions?.EvidenceSummary?.fn({
    names, purpose: "video editing", lang, evidence: JSON.stringify({ names: options, rows, priority }),
  });
}

describe("EvidenceGrid in the real OpenUI renderer", () => {
  it("streams a valid comparison with one blank field per option and no score", () => {
    const { meta, stateDeclarations } = parseFormaProgram(code);
    expect(meta).toMatchObject({ errors: [], unresolved: [], orphaned: [], incomplete: false });
    expect(stateDeclarations.$evidence).toBe("");
    const html = renderToStaticMarkup(<Renderer response={code} library={formaLibrary} />);
    expect(html).toContain('aria-label="Nova · Export time"');
    expect(html).toContain('aria-label="Atlas · Export time"');
    expect(html).toContain('data-evidence-status="missing"');
    expect(html).not.toContain("/100");
  });

  it("keeps all measures read-only in a locked or side-by-side surface", () => {
    const host = { workspaceId: "test", run: null, progress: null, stop() {}, regenerate() {}, readOnly: true };
    const html = renderToStaticMarkup(
      <FormaHostContext.Provider value={host}>
        <Renderer response={code} library={formaLibrary} />
      </FormaHostContext.Provider>,
    );
    expect(html).toMatch(/<fieldset[^>]*disabled/);
  });

  it("asks the relevant question in the language of the original request", () => {
    const french = resolveLocalScenario({ prompt: "Peux-tu comparer Jade avec Lune pour mes vidéos ?" }).code;
    const html = renderToStaticMarkup(<Renderer response={french} library={formaLibrary}/>);
    expect(html).toContain('aria-label="Jade · Temps d’export"');
    expect(html).toContain('aria-label="Lune · Temps d’export"');
    expect(html).toContain("mes vidéos");
  });
});

describe("Copied decision", () => {
  it("changes with the measured values, including zero and decimal commas", () => {
    expect(copy([time])).toMatch(/^Atlas\b.*1 min.*Nova/);
    expect(copy([{ ...time, values: ["0", "0,25"] }])).toMatch(/^Nova\b.*0\.25 min.*Atlas/);
    expect(copy([{ ...time, values: ["5", "6"] }], null, options, "fr")).toMatch(/^Nova\b.*1 min.*Atlas/);
  });

  it("retains the right option's values when a live edit reverses their order", () => {
    expect(copy([time], null, ["Atlas", "Nova"])).toMatch(/^Atlas\b.*1 min.*Nova/);
    expect(copy([time], null, ["Orion", "Nova"])).toMatch(/missing.*Orion/i);
  });

  it("uses the request locale for grouped amounts without losing fractional gaps", () => {
    expect(copy([{ ...money, values: ["1,500.35", "1,500"] }])).toMatch(/^Atlas\b.*0\.35 €.*Nova/);
    expect(copy([{ ...money, values: ["1 500,35", "1\u202f500"] }], null, options, "fr")).toMatch(/^Atlas\b.*0,35 €.*Nova/);
    expect(copy([{ ...money, values: ["1.500,35", "1.500,34"] }], null, options, "fr")).toMatch(/^Atlas\b.*0,01 €.*Nova/);
  });

  it("compares gains and losses on a signed scale and handles a zero floor", () => {
    const net = { ...money, label: "Net", values: ["-25.30", "5.15"], goal: "max" };
    expect(copy([net])).toMatch(/^Atlas\b.*30\.45 €.*Nova/);
    expect(copy([{ ...net, limit: "0" }])).toMatch(/^Atlas\b.*only option/i);
    expect(copy([{ ...net, limit: "-10", values: ["-25.30", "−20"] }])).toMatch(/no option/i);
  });

  it("never breaks ties by position or gives an incomplete board a winner", () => {
    expect(copy([{ ...time, values: ["5", "5"] }])).toMatch(/^Tie\b.*Atlas.*Nova/);
    expect(copy([{ ...time, values: ["", "0"] }])).toMatch(/missing.*Nova/i);
    expect(copy([{ ...time, values: ["2x", "5"] }])).toMatch(/number.*Nova/i);
    expect(copy([{ ...time, values: ["-2", "5"] }])).toMatch(/number.*Nova/i);
    expect(copy([{ ...time, limit: "4x" }])).toMatch(/number/i);
  });

  it("applies hard limits first, ignoring unknown cells of excluded options", () => {
    expect(copy([{ ...time, limit: "4" }])).toMatch(/no option/i);
    expect(copy([{ ...time, limit: "5" }, { ...money, values: ["", "8"] }], 1)).toMatch(/^Atlas\b/);
    expect(copy([{ ...time, goal: "max", limit: "6" }])).toMatch(/^Nova\b/);
  });

  it("requires a user priority before resolving a real trade-off", () => {
    expect(copy([time, money])).toMatch(/^Trade-off/);
    expect(copy([time, money], 0)).toMatch(/^Atlas\b/);
    expect(copy([time, money], 1)).toMatch(/^Nova\b/);
    expect(copy([time, { ...money, goal: "max" }])).toMatch(/^Atlas\b/);
  });

  it("only requests missing inputs that can still change a prioritized decision", () => {
    const costPending = { ...money, values: ["", "25"] };
    expect(copy([time, costPending], 0)).toMatch(/^Atlas\b/);
    expect(copy([time, { ...costPending, limit: "20" }], 0)).toMatch(/missing.*Nova/i);
    expect(copy([time, costPending], 1)).toMatch(/missing.*Nova/i);
  });

  it("asks for the comparable measurement before choosing a leader", () => {
    const starter = formaLibrary.functions?.EvidenceSummary?.fn({
      names: options, purpose: "video editing", lang: "en", evidence: "",
    });
    expect(starter).toMatch(/how long.*export/i);
    expect(starter).not.toMatch(/leads|winner|\b[0-9]+\b|— —/i);
  });

  it("keeps the option, measurement and bound together in a concise copied comparison", () => {
    const text = copy([{ ...time, limit: "5" }, money], 1);
    expect(text).toMatch(/Export time.*≤ 5 min.*Nova 6 min.*Outside limit.*Atlas 5 min/);
    expect(text).toMatch(/Price.*Priority.*Nova 20 €.*Atlas 25 €/);
  });
});
