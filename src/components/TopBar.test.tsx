import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TopBar, type TopBarProps } from "@/components/TopBar";

const baseProps: TopBarProps = {
  theme: "light",
  onToggleTheme: () => undefined,
  inspectorOpen: false,
  onToggleInspector: () => undefined,
  isStreaming: false,
  onReset: () => undefined,
  canReset: false,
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

  it("exposes live status only via the connection-settings button", () => {
    const live = renderTopBar({ mode: "live", liveAvailable: true });
    expect(live).toContain('data-testid="forma-connection-settings"');
    expect(live).toContain('data-live-status="live"');
    expect(live).toContain('aria-label="Connection settings"');

    const offline = renderTopBar({ mode: "live", liveAvailable: false });
    expect(offline).toContain('data-testid="forma-connection-settings"');
    expect(offline).toContain('data-live-status="offline"');
  });

  it("hides Compare, Export, Reset and the inspector toggle on Home", () => {
    const shared: Partial<TopBarProps> = {
      canCompare: true,
      onOpenCompare: () => undefined,
      onExport: () => undefined,
      canReset: true,
    };

    const full = renderTopBar(shared);
    expect(full).toContain("Compare");
    expect(full).toContain("Reset workspace");
    expect(full).toContain("&lt;/&gt;");

    const home = renderTopBar({ ...shared, showHome: true });
    expect(home).not.toContain("Compare");
    expect(home).not.toContain("Export");
    expect(home).not.toContain("Reset workspace");
    expect(home).not.toContain("&lt;/&gt;");
    expect(home).toContain('data-testid="forma-connection-settings"');
  });
});
