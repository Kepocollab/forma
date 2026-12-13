import { Renderer } from "@openuidev/react-lang";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FormaHostContext } from "../../hostContext";
import { formaLibrary } from "../../library";

const code = [
  "root = Surface([board])",
  'board = ChecklistBoard("Séances", [row])',
  '$checked = false',
  'row = CheckItem("course", "Endurance", $checked, "25 min")',
].join("\n");

function html(lang: "fr" | "en") {
  const host = { workspaceId: "test", lang, readOnly: false, run: null, progress: null, stop() {}, regenerate() {} };
  return renderToStaticMarkup(<FormaHostContext.Provider value={host}>
    <Renderer response={code} library={formaLibrary} />
  </FormaHostContext.Provider>);
}

describe("checklist controls follow the language of the workspace host", () => {
  it("labels real add and rename controls in French without depending on the browser's language", () => {
    const output = html("fr");
    expect(output).toContain("+ Ajouter");
    expect(output).toContain('aria-label="Nom de la nouvelle tâche"');
    expect(output).toContain("Ajouter la tâche");
    expect(output).toContain('aria-label="Renommer Endurance"');
    expect(output).toContain("25 min");
  });

  it("preserves English controls even when the user writes the board title in French", () => {
    const output = html("en");
    expect(output).toContain("+ Add");
    expect(output).toContain('aria-label="New task label"');
    expect(output).toContain('aria-label="Rename Endurance"');
  });
});

