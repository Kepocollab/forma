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
    expect(desktopHtml).toContain("dm-preview-icon");
    expect(desktopHtml).not.toContain("dm-win-icon");

    const realHtml = renderToStaticMarkup(<RealDesktopButton lang="fr" />);
    expect(realHtml).toContain('data-testid="real-desktop-trigger"');
    expect(realHtml).toContain("Tester en réel");
    expect(realHtml).toContain('aria-haspopup="dialog"');
    expect(realHtml).not.toContain("dm-preview-icon");
    expect(realHtml).toMatch(/dm-(?:win|apple)-icon/);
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
    expect(css).toContain("@media (max-width: 480px)");
    expect(css).toContain(".dm-real-trigger { display: none; }");
    expect(css).toContain("min-width: 44px");
    expect(css).toContain("height: 44px");
    expect(css).toContain("font: 500 12px/1 var(--font-mono)");
    expect(css).not.toContain("min-width: 31px");
    expect(css).not.toContain("11.5px");
    expect(css).not.toContain("#1E5A78");
    expect(css).not.toContain("#6CB4D9");
    expect(css).not.toContain(".rd-os-switch");
    expect(css).not.toContain(".rd-active-thumb");
    expect(css).not.toContain(".rd-roving");
    expect(css).not.toContain("scale(1.03)");
    expect(css).toContain('.rd-status-note[data-closing="true"]');
    expect(css).toContain("@keyframes rd-note-out");
  });

  it("presents TRAIT Desktop (Mac & Windows) cleanly with GitHub link, OS trust note, smooth status exit, collapsed dev toggle, and no auto localhost probe", () => {
    const popup = readFileSync(new URL("./RealDesktopPopup.tsx", import.meta.url), "utf8");
    const btn = readFileSync(new URL("./DesktopModeButton.tsx", import.meta.url), "utf8");
    expect(popup).toContain("TRAIT Desktop (Mac &amp; Windows)");
    expect(popup).toContain("https://github.com/Kepocollab/forma#try-it-on-a-real-desktop-trait-desktop");
    expect(popup).toMatch(/<a\s+href=\{DESKTOP_GUIDE_URL\}[^>]*className="rd-primary forma-press forma-focus-glow"[^>]*data-testid="real-desktop-guide-link"/);
    expect(popup).not.toContain('data-testid="real-desktop-repo-link"');
    expect(popup.indexOf('className="rd-accordion"')).toBeLessThan(popup.indexOf('data-testid="real-desktop-trust-note"'));
    expect(popup).not.toContain("forma/releases");
    expect(popup).not.toContain("v1.0.2");
    expect((popup.match(/className="rd-primary/g) ?? []).length).toBe(1);
    expect(popup).toContain('data-testid="real-desktop-dev-toggle"');
    expect(popup).toContain("useState(false)");
    expect(popup).toContain("Open Anyway.");
    expect(popup).toContain("SmartScreen → More info → Run anyway.");
    expect(popup).toContain("usePanelPresence(Boolean(statusNote), 200)");
    expect(popup).toContain('data-closing={!statusNote ? "true" : undefined}');
    expect(popup).not.toContain("Accessibilité");
    expect(popup).not.toContain("Accessibility");
    expect(popup).not.toContain("Launch on ");
    expect(btn).not.toContain("void checkBridge(false, false)");
  });
});
