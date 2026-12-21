import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Renderer, createLibrary, defineComponent } from "@openuidev/react-lang";
import { z } from "zod";
import { BillSplit } from "@/openui/components/outils/argent";
import { HabitGrid } from "@/openui/components/outils/vivant";
import { FormaHostContext } from "@/openui/hostContext";
import { routeOutilPrompt } from "@/engine/outilsIntent";
import { buildNotebookProgram, isNotebookIntent } from "@/engine/notebookIntent";
import { parseFormaProgram } from "@/engine/openuiParser";

const TestSurface = defineComponent({
  name: "Surface",
  description: "Test surface",
  props: z.object({ children: z.array(z.any()) }),
  component: ({ props, renderNode }) => <div>{renderNode(props.children)}</div>,
});

const directLib = createLibrary({
  root: "Surface",
  components: [TestSurface, BillSplit, HabitGrid],
});

describe("Hackathon starter prompt routing and English/currency output", () => {
  it("routes starter #1 to BillSplit with $78.10, 4 editable friends, and USD formatting", () => {
    const prompt = "Split a $78.10 dinner between 4 friends with editable names";
    const routed = routeOutilPrompt(prompt, { lang: "en" });
    expect(routed.kind).toBe("tool");
    if (routed.kind !== "tool") return;
    expect(routed.toolIds).toEqual(["addition"]);
    expect(routed.code).toContain("BillSplit(");
    expect(routed.code).toContain("78.10");
    expect(routed.code).toContain('"You","Alex","Sam","Maya"');
    const html = renderToStaticMarkup(
      <FormaHostContext.Provider value={{ workspaceId: "test", lang: "en", currency: "USD", readOnly: false, run: null, progress: null, stop: () => undefined, regenerate: () => undefined }}>
        <Renderer response={routed.code} library={directLib} publishObservability={false} onAction={() => undefined} />
      </FormaHostContext.Provider>,
    );
    expect(html).toContain("$78.10");
    expect(html).not.toContain("€");
    expect(html).toContain('class="rc-person-in"');
    expect(html).not.toContain("Jordan");
  });

  it("routes starter #2 to HabitGrid with M T W T F S S and English habits", () => {
    const prompt = "Daily focus & habit dashboard for this week";
    const routed = routeOutilPrompt(prompt, { lang: "en" });
    expect(routed.kind).toBe("tool");
    if (routed.kind !== "tool") return;
    expect(routed.toolIds).toEqual(["habitudes"]);
    const html = renderToStaticMarkup(
      <Renderer response={routed.code} library={directLib} publishObservability={false} onAction={() => undefined} />,
    );
    expect(html).toContain("Deep focus 90 min");
    expect(html).toContain(">M</span>");
    expect(html).toContain(">T</span>");
    expect(html).toContain(">W</span>");
    expect(html).toContain(">F</span>");
    expect(html).toContain(">S</span>");
    expect(html).not.toContain("Marcher 20 min");
  });

  it("routes starter #3 to an English NotebookBoard with 3 time-blocked priorities", () => {
    const prompt = "Plan my 3 priorities for tomorrow with time blocks";
    expect(isNotebookIntent(prompt)).toBe(true);
    const built = buildNotebookProgram(prompt, "en");
    const parsed = parseFormaProgram(built.code);
    expect(parsed.meta.errors).toHaveLength(0);
    expect(built.code).toContain("Tomorrow's plan");
    expect(built.code).toContain("09:00");
    expect(built.code).toContain("11:30");
    expect(built.code).toContain("15:00");
  });

  it("routes the home notebook starter in EN and FR to a valid NotebookBoard", () => {
    for (const [prompt, lang, title] of [
      ["Write me a notebook", "en", "Studio notebook"],
      ["Écris-moi un carnet", "fr", "Carnet d’atelier"],
    ] as const) {
      expect(isNotebookIntent(prompt)).toBe(true);
      const built = buildNotebookProgram(prompt, lang);
      const parsed = parseFormaProgram(built.code);
      expect(parsed.meta.errors).toHaveLength(0);
      expect(built.code).toContain(`NotebookBoard(${JSON.stringify(title)}`);
    }
  });
});
