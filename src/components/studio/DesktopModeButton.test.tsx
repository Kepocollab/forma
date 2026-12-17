import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { planBurn } from "@/desktop/fx/burnPlan";
import { detectDesktopTargetOs, detectOsPlatform, parseOsOverride } from "@/utils/osPlatform";
import { DesktopModeButton, RealDesktopButton } from "./DesktopModeButton";
import { PlatformOsIcon } from "./OsBrandIcons";

describe("OS detection & RealDesktopButton", () => {
  it("detects Mac vs Windows accurately and honors URL ?os overrides", () => {
    expect(detectOsPlatform({ platform: "MacIntel", userAgent: "Mozilla/5.0 (Macintosh)" }, "")).toBe("mac");
    expect(detectOsPlatform({ platform: "Win32", userAgent: "Windows NT 10.0" }, "")).toBe("windows");
    expect(detectOsPlatform({ platform: "Linux x86_64", userAgent: "X11; Linux" }, "")).toBe("linux");
    expect(detectDesktopTargetOs({ platform: "Linux x86_64" }, "")).toBe("windows");
    expect(parseOsOverride("?os=mac")).toBe("mac");
    expect(parseOsOverride("?os=windows")).toBe("windows");
    expect(detectDesktopTargetOs({ platform: "MacIntel" }, "?os=windows")).toBe("windows");
  });

  it("renders Apple icon for Mac and 4-pane Windows icon for Windows", () => {
    const macHtml = renderToStaticMarkup(<PlatformOsIcon os="mac" />);
    expect(macHtml).toContain("dm-apple-icon");
    expect(macHtml).not.toContain("dm-pane");

    const winHtml = renderToStaticMarkup(<PlatformOsIcon os="windows" />);
    expect(winHtml).toContain("dm-win-icon");
    expect((winHtml.match(/dm-pane /g) ?? []).length).toBe(4);
  });

  it("preserves DesktopModeButton ('Essayer ici') and renders RealDesktopButton ('Tester en réel')", () => {
    const desktopHtml = renderToStaticMarkup(<DesktopModeButton lang="fr" />);
    expect(desktopHtml).toContain('data-testid="desktop-mode-trigger"');
    expect(desktopHtml).toContain("Essayer ici");
    expect(desktopHtml).toContain("dm-win-icon");

    const realHtml = renderToStaticMarkup(<RealDesktopButton lang="fr" />);
    expect(realHtml).toContain('data-testid="real-desktop-trigger"');
    expect(realHtml).toContain("Tester en réel");
    expect(realHtml).toContain('aria-haspopup="dialog"');
  });

  it("schedules twin immediate ignition fronts when twin: true is requested", () => {
    const single = planBurn(1100, 28, 1280, 800, 2.5);
    const twin = planBurn(1100, 28, 1280, 800, 2.5, { twin: true });
    expect(twin.delays[0]).toBeLessThan(0.05);
    expect(twin.delays[0]).toBeLessThan(single.delays[0]);
    expect(twin.ig1[0]).not.toBe(twin.ig0[0]);
  });

  it("keeps desktopButton.css GPU-only, flat-surface, 320px-safe, and honors reduced motion", () => {
    const css = readFileSync(new URL("../../styles/desktopButton.css", import.meta.url), "utf8");
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toContain("min-width: 31px");
    expect(css).toContain("inset: -6px -4px");
    expect(css).not.toContain("#1E5A78");
    expect(css).not.toContain("#6CB4D9");
  });
});
