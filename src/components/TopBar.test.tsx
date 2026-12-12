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

  it("keeps all secondary actions behind a single button at rest", () => {
    const full = renderTopBar({ canCompare: true, onOpenCompare: () => undefined, onExport: () => undefined, canReset: true });
    expect(full).toContain('data-testid="space-more"');
    expect(full).toContain('aria-expanded="false"');
    expect(full).not.toContain('data-testid="forma-connection-settings"');
    for (const copy of ["Compare", "Reset workspace", "&lt;/&gt;", "Export", "Plan B"]) {
      expect(full).not.toContain(copy);
      expect(renderTopBar({ showHome: true })).not.toContain(copy);
    }
  });

  it("uses a single branded return button and no persistent tabs", () => {
    const markup = renderTopBar({ onLogoClick: () => undefined });
    expect(markup).toContain('data-testid="space-home"');
    expect(markup).not.toContain('role="tablist"');
    expect(markup.match(/<header/g)).toHaveLength(1);
  });
});
