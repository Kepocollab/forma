/* Vitest Node SSR suite for the 3 "Tracé" entry points: SourceAttachMenu, AvatarSizeMenu & NativeDockPopover. */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-dom")>();
  return {
    ...actual,
    createPortal: (node: ReactNode) => node,
  };
});

import { AvatarSizeMenu } from "@/components/companion/trait/AvatarSizeMenu";
import { SourceAttachButton, SourceAttachMenuItems } from "@/components/context/SourceAttachMenu";
import { NativeDockPopover } from "@/desktop/native/nativeDockParts";

const noop = () => undefined;
const MENU_BTN_RE = /<button\b[^>]*role="menuitem"[^>]*>[\s\S]*?<\/button>/g;
const stripHtml = (markup: string): string => markup.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const readSrc = (rel: string): string => readFileSync(path.resolve(process.cwd(), rel), "utf8");

function menuButtons(html: string): string[] {
  return html.match(MENU_BTN_RE) ?? [];
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("SourceAttachMenu (+ -> Tracé / Trace)", () => {
  it("renders source-attach-lasso in 1st position (FR Mac & EN non-Mac) with shortcut, zero subtitle, zero status dot", () => {
    const frHtml = renderToStaticMarkup(
      <SourceAttachMenuItems
        lang="fr"
        isHome
        isMac
        onArmLasso={noop}
        onPickFile={noop}
        onPickCalendar={noop}
        onTrySampleBrief={noop}
      />,
    );
    const frItems = menuButtons(frHtml);
    expect(frItems.length).toBe(4);
    expect(frItems[0]).toContain('data-testid="source-attach-lasso"');
    expect(frItems[1]).toContain('data-testid="source-attach-file"');
    expect(frItems[2]).toContain('data-testid="source-attach-ics"');
    expect(frItems[3]).toContain('data-testid="source-attach-sample"');
    expect(frItems[0]).toContain('class="fs-item forma-press"');
    expect(frItems[0]).toContain("<kbd");
    expect(stripHtml(frItems[0]!)).toBe("Tracé⌘⇧L");
    expect(frHtml).not.toContain("●");
    expect(frHtml).not.toContain("⌥");
    expect(frHtml).not.toContain("<select");

    const enHtml = renderToStaticMarkup(
      <SourceAttachMenuItems
        lang="en"
        isHome={false}
        isMac={false}
        onArmLasso={noop}
        onPickFile={noop}
        onPickCalendar={noop}
      />,
    );
    const enItems = menuButtons(enHtml);
    expect(enItems.length).toBe(3);
    expect(enItems[0]).toContain('data-testid="source-attach-lasso"');
    expect(enItems[1]).toContain('data-testid="source-attach-file"');
    expect(enItems[2]).toContain('data-testid="source-attach-ics"');
    expect(stripHtml(enItems[0]!)).toBe("TraceCtrl+Shift+L");
    expect(enHtml).not.toContain("●");
    expect(enHtml).not.toContain("⌥");
  });

  it("exposes source-attach-btn and wires prompt-plus arming on click", () => {
    const btnHtml = renderToStaticMarkup(
      <SourceAttachButton
        lang="fr"
        isHome
        onAddFiles={noop}
        onOpenPasteModal={noop}
        onOpenWorkspaceMention={noop}
      />,
    );
    expect(btnHtml).toContain('data-testid="source-attach-btn"');
    const src = readSrc("src/components/context/SourceAttachMenu.tsx");
    expect(src).toContain('armLasso("prompt-plus")');
    expect(src).toContain('data-testid="source-attach-lasso"');
  });
});

describe("AvatarSizeMenu (Trait right-click -> Tracé / Trace)", () => {
  const dummyBody = {} as HTMLElement;

  it("renders avatar-lasso in FR and EN while preserving shrink and grow controls", () => {
    vi.stubGlobal("document", { documentElement: { lang: "fr" }, body: {} });
    const frHtml = renderToStaticMarkup(
      <AvatarSizeMenu
        open
        body={dummyBody}
        reach={120}
        canGrow
        canShrink={false}
        onGrow={noop}
        onShrink={noop}
        onClose={noop}
      />,
    );
    const frItems = menuButtons(frHtml);
    expect(frItems.length).toBe(3);
    expect(frItems[0]).toContain('data-testid="avatar-shrink"');
    expect(frItems[0]).toContain("disabled");
    expect(stripHtml(frItems[0]!)).toBe("Réduire");
    expect(frItems[1]).toContain('data-testid="avatar-grow"');
    expect(stripHtml(frItems[1]!)).toBe("Grossir");
    expect(frItems[2]).toContain('data-testid="avatar-lasso"');
    expect(stripHtml(frItems[2]!)).toBe("Tracé");
    expect(frHtml).toContain("calc(100vw - 16px)");
    expect(frHtml).not.toContain("●");

    vi.stubGlobal("document", { documentElement: { lang: "en" }, body: {} });
    const enHtml = renderToStaticMarkup(
      <AvatarSizeMenu
        open
        body={dummyBody}
        reach={120}
        canGrow={false}
        canShrink
        onGrow={noop}
        onShrink={noop}
        onClose={noop}
      />,
    );
    const enItems = menuButtons(enHtml);
    expect(enItems.length).toBe(3);
    expect(stripHtml(enItems[0]!)).toBe("Smaller");
    expect(stripHtml(enItems[1]!)).toBe("Bigger");
    expect(enItems[1]).toContain("disabled");
    expect(enItems[2]).toContain('data-testid="avatar-lasso"');
    expect(stripHtml(enItems[2]!)).toBe("Trace");

    const closingHtml = renderToStaticMarkup(
      <AvatarSizeMenu
        open={false}
        body={dummyBody}
        reach={120}
        canGrow
        canShrink
        onGrow={noop}
        onShrink={noop}
        onClose={noop}
      />,
    );
    expect(closingHtml).toContain('data-closing="true"');

    const src = readSrc("src/components/companion/trait/AvatarSizeMenu.tsx");
    expect(src).toContain('armLasso("trait-menu")');
    expect(src).toContain("onClose();");
  });
});

describe("NativeDockPopover (native-dock-lasso at top of list)", () => {
  const baseProps = {
    theme: "dark" as const,
    windows: [],
    terminalOpen: false,
    onChoose: noop,
    onOpenApp: noop,
    onOpenTerminal: noop,
    onOpenCreations: noop,
    onToggleTheme: noop,
    onHide: noop,
  };

  it("renders native-dock-lasso as the 1st menuitem in FR (Mac) and EN (Win) with zero subtitle or status dot", () => {
    vi.stubGlobal("navigator", { platform: "MacIntel", userAgent: "" });
    const frHtml = renderToStaticMarkup(<NativeDockPopover {...baseProps} fr />);
    const frItems = menuButtons(frHtml);
    expect(frItems.length).toBeGreaterThanOrEqual(7);
    expect(frItems[0]).toContain('data-testid="native-dock-lasso"');
    expect(stripHtml(frItems[0]!)).toBe("Tracé ⌘⇧L");
    expect(frItems[1]).toContain("Créations");
    expect(frHtml).not.toContain("●");
    expect(frHtml).not.toContain("⌥");

    vi.stubGlobal("navigator", { platform: "Win32", userAgent: "" });
    const enHtml = renderToStaticMarkup(<NativeDockPopover {...baseProps} fr={false} theme="light" closing />);
    const enItems = menuButtons(enHtml);
    expect(enItems[0]).toContain('data-testid="native-dock-lasso"');
    expect(stripHtml(enItems[0]!)).toBe("Trace Ctrl+Shift+L");
    expect(enItems[1]).toContain("Saved");
    expect(enHtml).toContain('data-closing="true"');
    expect(enHtml).toContain("inert");

    const dockSrc = readSrc("src/desktop/native/NativeDock.tsx");
    expect(dockSrc).toContain('armLasso("native-dock")');
    expect(dockSrc).toContain("closeDock()");
  });
});
