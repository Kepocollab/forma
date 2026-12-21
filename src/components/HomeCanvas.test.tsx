import { renderToStaticMarkup } from "react-dom/server";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SavedWorkspace } from "@/engine/workspaceStore";
import { useRovingHighlight } from "@/hooks/useRovingHighlight";
import { BillPeopleBar } from "@/openui/components/outils/argent/BillSplitControls";
import { RealDesktopButton } from "./studio/DesktopModeButton";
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
  it("shows the hero headline, visible prompt input, and 3 starter chips", () => {
    const html = home({ lang: "en" });
    expect(html).toContain('data-testid="forma-home-canvas"');
    expect(html).toContain("fm-companion-stage");
    expect(html).toContain("fm-companion-center");
    expect(html).toContain('data-testid="forma-companion-orb"');
    expect(html).toContain('data-testid="forma-home-hero"');
    expect(html).toContain("We said no text.");
    expect(html).not.toContain("fm-home-subhead");
    expect(html).toContain('data-testid="forma-home-input"');
    expect(html).toContain('data-persistent="true"');
    expect(html).toContain('data-testid="forma-starter-chips"');
    expect(html).toContain("Try Trace");
    expect(html).toContain("Link Trait");
    expect(html).toContain("Write me a notebook");
    expect(html).not.toMatch(/Outils prêts|home-dial-chip|open-blank-tools|Voir un exemple/);
  });

  it("keeps the French home clean with localized hero and 3 quick starter chips", () => {
    const html = home({ lang: "fr" });
    expect(html).not.toMatch(/Outils prêts|Créer sans écrire|Sur cet appareil|Hors ligne/);
    expect(html).toContain('data-testid="forma-companion-orb"');
    expect(html).toContain('data-testid="forma-home-hero"');
    expect(html).toContain("On avait dit pas de texte.");
    expect(html).not.toContain("fm-home-subhead");
    expect(html).toContain('data-testid="forma-home-input"');
    expect(html).toContain("Tester Tracé");
    expect(html).toContain("Lier Trait");
    expect(html).toContain("Écris-moi un carnet");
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

  it("keeps the prompt surface armed while desktop is active and settled on return", () => {
    const hidden = home({ lang: "en", desktopActive: true });
    expect(hidden).toContain('data-desktop-active="true"');
    expect(hidden).toContain('data-open="true"');
    expect(hidden).toContain('data-phase="open"');
    expect(hidden).toContain('data-testid="forma-home-input"');
    const returned = home({ lang: "en", desktopActive: false });
    expect(returned).toContain('data-desktop-active="false"');
    expect(returned).toContain('data-open="true"');
    expect(returned).toContain('data-phase="open"');
    expect(returned).toContain('data-testid="forma-home-input"');
  });
});

function BillPeopleFixture() {
  const roving = useRovingHighlight(".rc-person");
  return (
    <BillPeopleBar
      people={["Alex", "Jordan", "Sam", "Maya"]}
      share={[19.53, 19.53, 19.52, 19.52]}
      payer={1}
      fr={false}
      currency="USD"
      readOnly={false}
      roving={roving}
      isSelected={() => false}
      onSelectPayer={noop}
      onRenamePerson={noop}
      onAddPerson={noop}
      onRemovePerson={noop}
    />
  );
}

describe("Studio polish regressions", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("matches the English real-desktop label to Mac or Windows and never renders Test on PC", () => {
    vi.stubGlobal("navigator", { platform: "MacIntel", userAgent: "Mozilla/5.0 (Macintosh)" });
    const macHtml = renderToStaticMarkup(<RealDesktopButton lang="en" />);
    expect(macHtml).toContain('data-os="mac"');
    expect(macHtml).toContain(">Test on Mac<");
    expect(macHtml).not.toContain("Test on PC");
    const frHtml = renderToStaticMarkup(<RealDesktopButton lang="fr" />);
    expect(frHtml).toContain(">Tester en réel<");

    vi.stubGlobal("navigator", { platform: "Win32", userAgent: "Mozilla/5.0 (Windows NT 10.0)" });
    const winHtml = renderToStaticMarkup(<RealDesktopButton lang="en" />);
    expect(winHtml).toContain('data-os="windows"');
    expect(winHtml).toContain(">Test on Windows<");
    expect(winHtml).not.toContain("Test on PC");
  });

  it("separates each BillPeopleBar participant input from its remove button inside rc-person-head", () => {
    const html = renderToStaticMarkup(<BillPeopleFixture />);
    expect(html).toContain('data-count="4"');
    expect(html).toMatch(/<div class="rc-person-head"><span class="rc-person-name-wrap">[\s\S]*?value="Jordan"[\s\S]*?<\/span><button[^>]*class="outil-row-x rc-person-x"[^>]*>×<\/button><\/div><button[^>]*class="rc-person-pay"[^>]*><b class="num"/);
  });
});
