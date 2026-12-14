import { renderToStaticMarkup } from "react-dom/server";
import type { ComponentProps } from "react";
import { describe, expect, it } from "vitest";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { HomeCanvas, type HomeSourceProps } from "./HomeCanvas";

const noop = () => undefined;

const space = (id: string, title: string): SavedWorkspace => ({
  id, scenarioId: id, title, code: "", state: {}, patchCount: 0, updatedAt: 1,
});

const source = (issue?: string): HomeSourceProps => ({
  issue,
  composer: {
    lang: "fr", sources: [{
      id: "src-a", ownerWorkspaceId: "home", version: 1, kind: "text", title: "Notes",
      availability: "ready", retention: "memory", fingerprint: "fixture-a", sizeBytes: 12, addedAt: 1,
    }], excerpts: [], onAddFiles: noop, onPasteTextAsSource: noop, onOpenPasteModal: noop,
    onOpenWorkspaceMention: noop, onRemoveSource: noop, onInspectSource: noop,
    mentionOpen: false, mentionWorkspaces: [], onSelectMention: noop, onCloseMention: noop,
  },
  onPasteImageBytes: noop, onOfferPlainText: noop, onOpenMention: noop,
});

const home = (extra: Partial<ComponentProps<typeof HomeCanvas>> = {}) =>
  renderToStaticMarkup(<HomeCanvas onSubmitPrompt={noop} {...extra} />);

describe("The companion home is one quiet stage for the person's real work", () => {
  it("renders the orb on a living field with no headline wall, chips, or ready-made tools", () => {
    const html = home({ lang: "en", onCreate: noop, onCompareManual: noop });
    expect(html).toContain('data-testid="forma-home-canvas"');
    expect(html).toContain("fm-companion-stage");
    expect(html).toContain("fm-companion-center");
    expect(html).toContain('data-testid="forma-companion-orb"');
    expect(html).not.toMatch(/What are you working out\?|takes shape|Outils prêts|home-dial-chip|open-blank-tools|Voir un exemple/);
  });

  it("keeps the French companion equally silent about templates and recipes", () => {
    const html = home({ lang: "fr", onCreate: noop, onCompareManual: noop });
    expect(html).not.toMatch(/Qu’est-ce que tu cherches|prend forme|Outils prêts|Créer sans écrire|Sur cet appareil|Hors ligne/);
    expect(html).toContain('data-testid="forma-companion-orb"');
  });

  it("draws the person's real workspaces as the living field behind the orb", () => {
    const empty = home({ lang: "fr" });
    expect(empty).toContain('data-returning="false"');
    const living = home({ lang: "fr", workspaces: [space("forma-sample-today", "Ma journée"), space("forma-sample-ledger", "Dépenses du mois")] });
    expect(living).toContain('data-returning="true"');
    expect(living).toContain("Ma journée");
    expect(living).toContain("Dépenses du mois");
  });

  it("stays compatible with callers that still pass previews instead of saved workspaces", () => {
    const html = home({ lang: "en", recentWorkspaces: [{ id: "saved", title: "Mon outil" }] });
    expect(html).toContain('data-returning="true"');
  });

  it("opens the prompt surface as soon as a source is attached", () => {
    const html = home({ lang: "fr", sourceSlot: source() });
    expect(html).toContain('data-has-sources="true"');
    expect(html).not.toContain("Outils prêts");
  });

  it("keeps the quote comparison reachable without a text wall around it", () => {
    const html = renderToStaticMarkup(<HomeCanvas lang="fr" onSubmitPrompt={noop} onCompareManual={noop} openQuotesKey={1} />);
    expect(html).toContain('data-testid="forma-home-canvas"');
    expect(html).toContain("Comparer des devis");
    expect(html).toContain('data-testid="manual-quotes"');
  });

  it("surfaces a source problem on the stage instead of hiding it", () => {
    const html = home({ lang: "fr", sourceSlot: source("Le fichier est protégé") });
    expect(html).toContain('data-testid="source-issue"');
    expect(html).toContain("Le fichier est protégé");
  });

  it("never renders an offline apology: the companion just waits", () => {
    const html = home({ lang: "fr", offline: true, onUseAI: noop });
    expect(html).not.toMatch(/Hors ligne|Revenir en ligne/);
    expect(html).toContain('data-testid="forma-companion-orb"');
  });
});
