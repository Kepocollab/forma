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
  renderToStaticMarkup(<HomeCanvas {...extra} />);

describe("The companion home is one quiet stage for the person's real work", () => {
  it("shows the hero headline, subheadline, visible prompt input, and 3 starter chips", () => {
    const html = home({ lang: "en" });
    expect(html).toContain('data-testid="forma-home-canvas"');
    expect(html).toContain("fm-companion-stage");
    expect(html).toContain("fm-companion-center");
    expect(html).toContain('data-testid="forma-companion-orb"');
    expect(html).toContain('data-testid="forma-home-hero"');
    expect(html).toContain("Ask once, get a live micro-app you can click and keep — not a wall of chat text.");
    expect(html).toContain('data-testid="forma-home-input"');
    expect(html).toContain('data-persistent="true"');
    expect(html).toContain('data-testid="forma-starter-chips"');
    expect(html).toContain("Split a $78.10 dinner between 4 friends with editable names");
    expect(html).toContain("Daily focus &amp; habit dashboard for this week");
    expect(html).toContain("Plan my 3 priorities for tomorrow with time blocks");
    expect(html).not.toMatch(/Outils prêts|home-dial-chip|open-blank-tools|Voir un exemple/);
  });

  it("keeps the French home clean with localized hero and zero template clutter", () => {
    const html = home({ lang: "fr" });
    expect(html).not.toMatch(/Outils prêts|Créer sans écrire|Sur cet appareil|Hors ligne/);
    expect(html).toContain('data-testid="forma-companion-orb"');
    expect(html).toContain('data-testid="forma-home-hero"');
    expect(html).toContain('data-testid="forma-home-input"');
  });

  it("draws the person's real workspaces as the living field behind the orb", () => {
    const empty = home({ lang: "fr" });
    expect(empty).toContain('data-returning="false"');
    expect(empty).not.toContain("fm-bg-title");
    const living = home({ lang: "fr", workspaces: [space("forma-sample-today", "Ma journée"), space("forma-sample-ledger", "Dépenses du mois")] });
    expect(living).toContain('data-returning="true"');
    expect(living).toContain("fm-bg-field");
    expect(living).toContain("fm-bg-tile");
    expect(living).not.toContain("fm-bg-title");
  });

  it("opens the prompt surface as soon as a source is attached", () => {
    const html = home({ lang: "fr", sourceSlot: source() });
    expect(html).toContain('data-has-sources="true"');
    expect(html).not.toContain("Outils prêts");
  });

  it("surfaces a source problem on the stage instead of hiding it", () => {
    const html = home({ lang: "fr", sourceSlot: source("Le fichier est protégé") });
    expect(html).toContain('data-testid="source-issue"');
    expect(html).toContain("Le fichier est protégé");
  });

  it("never renders an offline apology: the companion just waits", () => {
    const html = home({ lang: "fr", offline: true });
    expect(html).not.toMatch(/Hors ligne|Revenir en ligne/);
    expect(html).toContain('data-testid="forma-companion-orb"');
  });
});
