import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TopBar, type TopBarProps } from "@/components/TopBar";
import { GmailIcon, GoogleCalendarIcon, GoogleDriveIcon } from "./GoogleBrandIcons";
import { GoogleWorkspaceMenu } from "./GoogleWorkspaceMenu";

const baseTopBar: TopBarProps = {
  theme: "light",
  onToggleTheme: () => undefined,
  inspectorOpen: false,
  onToggleInspector: () => undefined,
  isStreaming: false,
  onReset: () => undefined,
  canReset: false,
  mode: "live",
  liveAvailable: true,
};

describe("GoogleBrandIcons", () => {
  it("renders crisp Drive, Gmail, and Calendar 31 SVGs with official brand palettes", () => {
    const drive = renderToStaticMarkup(<GoogleDriveIcon />);
    expect(drive).toContain('aria-hidden="true"');
    for (const hex of ["#0066DA", "#00AC47", "#FFBA00", "#EA4335"]) {
      expect(drive).toContain(hex);
    }

    const gmail = renderToStaticMarkup(<GmailIcon />);
    expect(gmail).toContain('aria-hidden="true"');
    for (const hex of ["#4285F4", "#EA4335", "#FBBC04", "#34A853"]) {
      expect(gmail).toContain(hex);
    }

    const calendar = renderToStaticMarkup(<GoogleCalendarIcon />);
    expect(calendar).toContain('aria-hidden="true"');
    for (const hex of ["#4285F4", "#EA4335", "#FBBC04", "#34A853"]) {
      expect(calendar).toContain(hex);
    }
  });
});

describe("GoogleWorkspaceMenu", () => {
  it("renders the closed pill with the 3-icon cluster and ChevronDown without caret or hidden file inputs", () => {
    const html = renderToStaticMarkup(<GoogleWorkspaceMenu lang="en" />);
    expect(html).toContain('data-testid="google-workspace-trigger"');
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-label="Google Workspace"');
    expect(html).toContain("gw-icon-drive");
    expect(html).toContain("gw-icon-gmail");
    expect(html).toContain("gw-icon-calendar");
    expect(html).not.toContain("gw-chevron");
    expect(html).not.toContain('data-testid="google-workspace-popover"');
    expect(html).not.toContain("gw-caret");
    expect(html).not.toContain('type="file"');
  });

  it("positions immediately left of the Settings button in TopBar without breaking existing props", () => {
    const html = renderToStaticMarkup(<TopBar {...baseTopBar} showHome />);
    const triggerIdx = html.indexOf('data-testid="google-workspace-trigger"');
    const settingsIdx = html.indexOf('data-testid="space-more"');
    expect(triggerIdx).toBeGreaterThan(-1);
    expect(settingsIdx).toBeGreaterThan(triggerIdx);
    expect(html).toContain("gw-settings-btn");
  });

  it("keeps googleMenu.css GPU-only, caret-free, and honors reduced motion", () => {
    const css = readFileSync(new URL("../../styles/googleMenu.css", import.meta.url), "utf8");
    expect(css).not.toContain("gw-caret");
    expect(css).not.toMatch(/transition:[^;{}]*\b(?:left|top)\s+\d/);
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toContain("min-height: 44px");
  });
});
