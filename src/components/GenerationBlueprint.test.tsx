import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GenerationBlueprint } from "./GenerationBlueprint";
import { CommandDock } from "./CommandDock";
import { dockIntent } from "./dock/dockIntent";

describe("The request, not a fictional dashboard", () => {
  it("shows a real milestone only, in the chosen language, without claiming progress by time", () => {
    const markup = (count: number) => renderToStaticMarkup(<GenerationBlueprint phase="Designing workspace…"
      lang="fr" prompt="Organise   <mon atelier>" linesReceived={count} isStreaming />);
    const waiting = markup(0);
    expect(waiting).toContain('role="status"');
    expect(waiting).toContain('data-stage="waiting"');
    expect(waiting).toContain("Organise   &lt;mon atelier&gt;");
    expect(waiting).not.toMatch(/<svg|role="slider"|progressbar|fs-make-material|Structuring controls|Designing workspace/);
    const first = markup(1);
    expect(first).toContain('data-stage="received"');
    expect(first).not.toContain("statement");
    expect(first).toContain("Premiers éléments reçus");
    expect(first).toBe(markup(4));
  });
  it("does not repeat private excerpts during a repair", () => {
    const markup = renderToStaticMarkup(<GenerationBlueprint phase="Checking and repairing the tool…"
      lang="fr" prompt={"Devis local\nExtrait privé"} hasFirstChunk isStreaming />);
    expect(markup).toContain('data-stage="repairing"');
    expect(markup).toContain("Vérification et correction");
    expect(markup).not.toContain("Extrait privé");
  });
  it("does not imply a successful generation when idle", () => {
    expect(renderToStaticMarkup(<GenerationBlueprint phase="" isStreaming={false} />)).toBe("");
  });
  it("keeps only the header mark and an accessible immediate stop button during generation", () => {
    const renderDock = (streaming: boolean, failed = false) => renderToStaticMarkup(
      <CommandDock workspaceId="test-dock" isStreaming={streaming} failed={failed} lang="fr" onSubmitPrompt={() => "stream"}
        onStop={() => {}} canRefine intent={dockIntent("a = ReviewDeck(...)", "fr", "live")} />);
    const idle = renderDock(false);
    expect(idle).toContain("Ajuster");
    expect(idle).not.toContain("forma-capsule-prism");
    expect(idle).not.toContain("lucide-sparkles");
    expect(renderDock(true)).toContain('aria-label="Arrêter"');
    expect(renderDock(false, true)).not.toContain("Prêt");
  });
});

describe("Contextual command", () => {
  it("prioritises assignments over a generic AI instruction", () => {
    expect(dockIntent("a = AssignmentBoard([])", "fr", "live")).toEqual({
      label: "Modifier la répartition",
      hint: "Quel champ veux-tu ajouter ?",
    });
    expect(dockIntent("a = AssignmentBoard([])", "en", "instant").label).toBe("Edit assignments");
  });
});
