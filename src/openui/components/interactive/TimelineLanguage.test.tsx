import { Renderer } from "@openuidev/react-lang";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FormaHostContext } from "../../hostContext";
import { formaLibrary } from "../../library";
import { TimelineAddForm } from "./TimelineEditor";
import { TimelineBrush } from "./TimelineBrush";
import { timelineScale } from "./timelineScale";

const program = [
  "root = Surface([board])",
  'board = TimelineBoard("Frise fictive", $phase, [row])',
  '$phase = "All"',
  '$done = false',
  'row = TimelineItem("kiln", "Production", "Fire the kiln", "Week 1", $done)',
].join("\n");

function host(lang: "fr" | "en") {
  return { workspaceId: "timeline-test", lang, readOnly: false, run: null, progress: null, stop() {}, regenerate() {} };
}
function board(lang: "fr" | "en") {
  return renderToStaticMarkup(<FormaHostContext.Provider value={host(lang)}>
    <Renderer response={program} library={formaLibrary} />
  </FormaHostContext.Provider>);
}

describe("the timeline speaks the host language without translating the user's milestones", () => {
  it("uses French add, completion, and rename names and retains the authored content", () => {
    const output = board("fr");
    expect(output).toContain("Ajouter un jalon");
    expect(output).toContain('aria-label="Renommer Fire the kiln"');
    expect(output).toContain("0 sur 0 terminés");
    expect(output).toContain("Fire the kiln");
    expect(output).toContain("Week 1");
    expect(output).not.toContain('aria-label="Filter by phase"');
    expect(output).not.toContain("min-h-[168px]");
  });

  it("keeps an English interface in a board whose title was written in French", () => {
    const output = board("en");
    expect(output).toContain("Frise fictive");
    expect(output).toContain("Add milestone");
    expect(output).toContain('aria-label="Rename Fire the kiln"');
  });

  it("uses French labels for all editor controls and has no injected English value", () => {
    const output = renderToStaticMarkup(<FormaHostContext.Provider value={host("fr")}>
      <TimelineAddForm phases={[]} onAdd={() => true} onClose={() => undefined} />
    </FormaHostContext.Provider>);
    expect(output).toContain('aria-label="Ajouter un jalon"');
    expect(output).toContain('aria-label="Nom du jalon"');
    expect(output).toContain('aria-label="Phase du jalon"');
    expect(output).toContain('aria-label="Période du jalon"');
    expect(output).toContain("Annuler");
    expect(output).not.toContain('value="Custom"');
  });

  it("localizes the axis controls independently of supplied English ordinal windows", () => {
    const model = timelineScale([{ id:"a", window:"Week 1" }, { id:"b", window:"Week 2" }])!;
    const output = renderToStaticMarkup(<FormaHostContext.Provider value={host("fr")}>
      <TimelineBrush model={model} period={2} onChange={() => undefined} />
    </FormaHostContext.Provider>);
    expect(output).toContain('aria-valuetext="Semaine 2"');
    expect(output).toContain('aria-label="Filtrer les jalons par période"');
    expect(output).toContain('aria-label="Toutes les périodes"');
  });
});
