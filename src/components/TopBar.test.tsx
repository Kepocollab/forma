import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TopBar, type TopBarProps } from "@/components/TopBar";
import { KbdHint } from "@/components/studio/KbdHint";
import { ReplayIntroButton } from "@/components/studio/ReplayIntroButton";
import { WorkspaceMenu } from "@/components/studio/WorkspaceMenu";

const baseProps: TopBarProps = {
  theme: "light",
  onToggleTheme: () => undefined,
  isStreaming: false,
  mode: "live",
  liveAvailable: false,
  onOpenConnectLive: () => undefined,
};

function renderTopBar(overrides: Partial<TopBarProps> = {}): string {
  return renderToStaticMarkup(<TopBar {...baseProps} {...overrides} />);
}

describe("TopBar chrome purity (LOT 27)", () => {
  const states = [
    { theme: "light", liveAvailable: true },
    { theme: "light", liveAvailable: false },
    { theme: "dark", liveAvailable: true },
    { theme: "dark", liveAvailable: false },
  ] as const;

  for (const state of states) {
    it(`shows no AI chrome or status dots (${state.theme}, liveAvailable=${state.liveAvailable})`, () => {
      const markup = renderTopBar({ theme: state.theme, liveAvailable: state.liveAvailable });
      expect(markup).not.toContain("AI · Live");
      expect(markup).not.toContain("Demo · Connect AI");
      expect(markup).not.toContain("h-1.5 w-1.5");
      expect(markup).not.toContain("h-2 w-2");
    });
  }

  it("keeps all secondary actions behind a single button at rest", () => {
    const full = renderTopBar({ onOpenConnectLive: () => undefined });
    expect(full).toContain('data-testid="space-more"');
    expect(full).toContain('aria-expanded="false"');
    expect(full).not.toContain('data-testid="forma-connection-settings"');
    for (const copy of ["Compare", "Reset workspace", "&lt;/&gt;", "Export", "Plan B"]) {
      expect(full).not.toContain(copy);
    }
  });

  it("renders ReplayIntroButton with the matched circular header control class", () => {
    const markup = renderToStaticMarkup(<ReplayIntroButton lang="en" />);
    expect(markup).toContain('data-testid="replay-intro"');
    expect(markup).toContain("fs-replay-btn");
  });

  it("uses a single branded return button and no persistent tabs", () => {
    const markup = renderTopBar({ onLogoClick: () => undefined });
    expect(markup).toContain('data-testid="space-home"');
    expect(markup).not.toContain('role="tablist"');
    expect(markup.match(/<header/g)).toHaveLength(1);
  });

  it("keeps WorkspaceMenu settings focused without offline toggle or bottom status line", () => {
    const liveStatus: NonNullable<TopBarProps["liveStatus"]> = {
      available: true,
      source: "browser",
      models: ["google/gemini-4-hydrogen-free"],
      provider: "openui-gateway",
      model: "google/gemini-4-hydrogen-free",
    };
    for (const lang of ["en", "fr"] as const) {
      const html = renderToStaticMarkup(
        <WorkspaceMenu header={{ ...baseProps, lang, onLanguage: () => undefined, liveStatus, onSelectModel: () => undefined }} page="main" go={() => undefined} close={() => undefined} />,
      );
      expect(html).toContain('data-testid="toggle-theme"');
      expect(html).toContain('data-testid="toggle-language"');
      expect(html).toContain('data-testid="forma-connection-settings"');
      expect(html).toContain('data-testid="space-model-select"');
      expect(html).not.toContain('data-testid="restore-backup"');
      expect(html).not.toContain('data-testid="forma-offline-setting"');
      expect(html).not.toContain('data-testid="connection-scope"');
      expect(html).not.toMatch(/Work offline|Travailler hors ligne|Resume with AI|Reprendre avec l’IA|Saved locally|Enregistré localement/);
    }
  });
});

describe("KbdHint keycaps", () => {
  function withPlatform(platform: string): string {
    const original = globalThis.navigator;
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { platform, userAgent: "" } });
    try {
      return renderToStaticMarkup(<KbdHint shortcut={{ mod: true, key: "K" }} />);
    } finally {
      Object.defineProperty(globalThis, "navigator", { configurable: true, value: original });
    }
  }

  it("renders ⌘ on Apple and Ctrl elsewhere, always decorative", () => {
    const mac = withPlatform("MacIntel");
    expect(mac).toContain("⌘K");
    expect(mac).toContain('aria-hidden="true"');
    const win = withPlatform("Win32");
    expect(win).toContain("Ctrl+K");
    expect(win).not.toContain("⌘");
  });

  it("renders literal labels with the calm keycap contract", () => {
    const markup = renderToStaticMarkup(<KbdHint label="/" />);
    expect(markup).toContain(">/</kbd>");
    expect(markup).toContain("forma-kbd");
    expect(markup).toContain("hidden sm:inline-flex");
    expect(markup).toContain("[@media(pointer:coarse)]:hidden");
  });
});
