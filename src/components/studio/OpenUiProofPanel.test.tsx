import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formaLibrary } from "@/openui/library";
import {
  clearActiveOpenUiCode,
  dispatchOpenUiCode,
  inspectOpenUiProof,
  OPENUI_CODE_SHEET_EVENT,
  OPENUI_PACKAGES,
  publishActiveOpenUiCode,
} from "@/openui/openUiProofData";
import { OpenUiProofPanel } from "./OpenUiProofPanel";
import { WorkspaceMenu } from "./WorkspaceMenu";

const testKeyA = Symbol("proof-test-a");
const testKeyB = Symbol("proof-test-b");

afterEach(() => {
  clearActiveOpenUiCode(testKeyA);
  clearActiveOpenUiCode(testKeyB);
  vi.unstubAllGlobals();
});

describe("OpenUiProofPanel & live OpenUI introspection", () => {
  it("reports real runtime library introspection matching package.json with zero parser errors", () => {
    const pkg = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8")) as {
      dependencies: Record<string, string>;
    };
    const reactVer = pkg.dependencies["@openuidev/react-lang"]?.replace(/^[^0-9]*/, "");
    const coreVer = pkg.dependencies["@openuidev/lang-core"]?.replace(/^[^0-9]*/, "");
    expect(OPENUI_PACKAGES).toContain(`@openuidev/react-lang@${reactVer}`);
    expect(OPENUI_PACKAGES).toContain(`@openuidev/lang-core@${coreVer}`);

    for (const lang of ["en", "fr"] as const) {
      const snap = inspectOpenUiProof(lang);
      expect(snap.libraryId).toBe(formaLibrary.id);
      expect(snap.root).toBe(formaLibrary.root);
      expect(snap.componentCount).toBe(Object.keys(formaLibrary.components).length);
      expect(snap.componentCount).toBe(76);
      expect(snap.groupCount).toBe(formaLibrary.componentGroups?.length ?? 0);
      expect(snap.groupCount).toBe(16);
      expect(snap.actionNames).toEqual(expect.arrayContaining(["CopySummary", "PatchSurface"]));
      expect(snap.isLiveSurface).toBe(false);
      expect(snap.parserErrors).toBe(0);
      expect(snap.savingsPct).toBeGreaterThanOrEqual(50);
    }
  });

  it("switches to live surface OpenUI code, keeps .forma-mono strictly on code, and avoids package truncation", () => {
    const stripTags = (html: string): string => html.replace(/<[^>]+>/g, "");
    const idleHtml = renderToStaticMarkup(<OpenUiProofPanel lang="en" />);
    expect(idleHtml).toContain("OpenUI Lang 1.0");
    expect(stripTags(idleHtml)).toContain("76 components");
    expect(stripTags(idleHtml)).toContain("16 groups");
    expect(idleHtml).toContain("0 errors");
    expect(idleHtml).not.toContain('data-testid="openui-proof-inspect"');
    expect(idleHtml).not.toContain("●");
    expect(idleHtml.match(/forma-mono/g)).toHaveLength(1);
    const pkgTag = idleHtml.match(/<div[^>]*data-testid="openui-proof-packages"[^>]*>/)?.[0] ?? "";
    expect(pkgTag).not.toContain("forma-mono");
    expect(pkgTag).not.toContain("truncate");
    expect(pkgTag).toContain("flex-wrap");

    const liveProgram = [
      "root = Surface([h, m])",
      'h = SurfaceHeader("Sprint check", "Live")',
      "m = MetricStrip([t1])",
      't1 = MetricTile("Status", "Ready")',
    ].join("\n");
    publishActiveOpenUiCode(testKeyA, liveProgram);
    publishActiveOpenUiCode(testKeyB, "   ");

    const liveHtml = renderToStaticMarkup(<OpenUiProofPanel lang="en" />);
    expect(liveHtml).toContain("Live OpenUI surface");
    expect(liveHtml).toContain("Sprint check");
    expect(liveHtml).toContain("0 errors");
    expect(liveHtml).toContain('data-testid="openui-proof-inspect"');

    clearActiveOpenUiCode(testKeyA);
    const afterClear = renderToStaticMarkup(<OpenUiProofPanel lang="fr" />);
    expect(stripTags(afterClear)).toContain("76 composants");
    expect(afterClear).toContain("0 erreur");
    expect(afterClear).not.toContain("Sprint check");
  });

  it("routes dispatchOpenUiCode to direct surface handlers (Lasso) and falls back to forma:openui-code event", () => {
    const bus = new EventTarget();
    const events: boolean[] = [];
    bus.addEventListener(OPENUI_CODE_SHEET_EVENT, (ev) => {
      events.push(Boolean((ev as CustomEvent<{ open?: boolean }>).detail?.open));
    });
    vi.stubGlobal("window", bus);

    const directCalls: boolean[] = [];
    publishActiveOpenUiCode(testKeyA, "root = Surface([])");
    dispatchOpenUiCode(true);
    expect(events).toEqual([true]);
    expect(directCalls).toEqual([]);

    publishActiveOpenUiCode(testKeyB, "root = Surface([])", (open) => directCalls.push(open));
    dispatchOpenUiCode(true);
    expect(directCalls).toEqual([true]);
    expect(events).toEqual([true]);

    clearActiveOpenUiCode(testKeyB);
    dispatchOpenUiCode(false);
    expect(events).toEqual([true, false]);
  });

  it("uses region ARIA semantics for WorkspaceMenu openui page, user@trait in Terminal, and focus+motion in NativeDock", () => {
    const menuHtml = renderToStaticMarkup(
      <WorkspaceMenu
        header={{ theme: "light", onToggleTheme: () => undefined, mode: "live", liveAvailable: false }}
        page="openui"
        go={() => undefined}
        close={() => undefined}
      />,
    );
    expect(menuHtml).toContain('role="region"');
    expect(menuHtml).not.toContain('role="menu"');

    const termSrc = readFileSync(new URL("../../desktop/terminal/DesktopTerminal.tsx", import.meta.url), "utf8");
    expect(termSrc).toContain("user@trait");
    expect(termSrc).not.toContain("user@forma");

    const lassoSurfSrc = readFileSync(new URL("../../desktop/lasso/LassoResultSurface.tsx", import.meta.url), "utf8");
    expect(lassoSurfSrc).toContain("onRequestOpen={setCodeOpen}");

    const dockPartsSrc = readFileSync(new URL("../../desktop/native/nativeDockParts.tsx", import.meta.url), "utf8");
    expect(dockPartsSrc).toContain('className="ns-view"');
    expect(dockPartsSrc).toContain("focus({ preventScroll: true })");

    const nativeCss = readFileSync(new URL("../../desktop/native/native.css", import.meta.url), "utf8");
    expect(nativeCss).toContain("@keyframes ns-view-fwd");
    expect(nativeCss).toContain("@keyframes ns-view-back");
    expect(nativeCss).toMatch(/prefers-reduced-motion: reduce[\s\S]*\.ns-view\s*\{\s*animation:\s*none;/);
  });
});
