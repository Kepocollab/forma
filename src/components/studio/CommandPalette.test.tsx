import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CommandPalette, type CommandPaletteProps } from "./CommandPalette";
import { buildPaletteLists } from "./paletteItems";
import { OpenUiInspector } from "@/components/OpenUiInspector";
import { TopBar } from "@/components/TopBar";
import { buildCommandPaletteProps } from "@/hooks/useCommandPaletteActions";
import { isFrenchLanguageSelected } from "@/hooks/sessionHelpers";
import { formatShortcut, isApplePlatform } from "@/utils/platformShortcut";
import type { SavedWorkspace } from "@/engine/workspaceStore";

const WORKSPACE_A: SavedWorkspace = {
  id: "ws-a",
  scenarioId: "savings",
  title: "Savings Plan",
  code: 'root = Surface([head])\nhead = SurfaceHeader("Savings Plan", "$1,200")',
  state: {},
  patchCount: 1,
  status: "exploring",
  updatedAt: 100,
};

const WORKSPACE_LOCKED: SavedWorkspace = {
  ...WORKSPACE_A,
  id: "ws-locked",
  title: "Locked Decision",
  status: "locked",
  updatedAt: 200,
};

function renderPalette(overrides: Partial<CommandPaletteProps> = {}): string {
  const base: CommandPaletteProps = {
    open: true,
    lang: "en",
    theme: "dark",
    showHome: false,
    isStreaming: false,
    inspectorOpen: false,
    canUndo: true,
    canRedo: true,
    canReset: true,
    workspaces: [WORKSPACE_A, WORKSPACE_LOCKED],
    activeWorkspaceId: WORKSPACE_A.id,
    onClose: () => {},
    onOpenSpace: () => {},
    onCreateStarter: () => {},
    onBuildPrompt: () => {},
    onGoHome: () => {},
    onUndo: () => {},
    onRedo: () => {},
    onReset: () => {},
    onExportCopy: () => {},
    onOpenConnect: () => {},
    onFork: () => {},
    onCompare: () => {},
    onToggleLock: () => {},
    onToggleTheme: () => {},
    onToggleLanguage: () => {},
    onToggleInspector: () => {},
  };
  return renderToStaticMarkup(<CommandPalette {...base} {...overrides} />);
}

describe("platformShortcut", () => {
  it("formats Apple shortcuts with ⌘/⇧ and Windows/Linux with Ctrl+Shift even under macOS userAgentData", () => {
    expect(isApplePlatform({ platform: "MacIntel", userAgentData: { platform: "macOS" } })).toBe(true);
    expect(isApplePlatform({ platform: "Win32", userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", userAgentData: { platform: "macOS" } })).toBe(false);
    expect(isApplePlatform({ userAgent: "Mozilla/5.0 (X11; Linux x86_64)", userAgentData: { platform: "macOS" } })).toBe(false);
    expect(formatShortcut({ mod: true, shift: true, key: "k" }, true)).toBe("⌘⇧K");
    expect(formatShortcut({ mod: true, shift: true, key: "k" }, false)).toBe("Ctrl+Shift+K");
    expect(formatShortcut({ mod: true, key: "z" }, false)).toBe("Ctrl+Z");
  });

  it("renders Ctrl shortcuts across CommandPalette and TopBar when navigator is spoofed to Win32", () => {
    const origNav = globalThis.navigator;
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { platform: "Win32", userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", userAgentData: { platform: "macOS" } },
    });
    try {
      const paletteHtml = renderPalette({ lang: "en" });
      expect(paletteHtml).toContain("Ctrl+Shift+K");
      expect(paletteHtml).toContain("Ctrl+Z");
      expect(paletteHtml).not.toContain("⌘");
      const topBarHtml = renderToStaticMarkup(
        <TopBar theme="dark" onToggleTheme={() => {}} inspectorOpen={false} onToggleInspector={() => {}}
          isStreaming={false} onReset={() => {}} canReset={false} mode="live" liveAvailable={true} onOpenPalette={() => {}} />,
      );
      expect(topBarHtml).toContain("Ctrl+Shift+K");
      expect(topBarHtml).not.toContain("⌘");
    } finally {
      Object.defineProperty(globalThis, "navigator", { configurable: true, value: origNav });
    }
  });
});

describe("CommandPalette items, starters & focus semantics", () => {
  it("includes Home, Undo, Redo, Reset, Export, AI settings, and Project/Quotes/Media starters", () => {
    const html = renderPalette({ lang: "en" });
    for (const id of [
      "command-action-home",
      "command-action-undo",
      "command-action-redo",
      "command-action-reset",
      "command-action-export",
      "command-action-connect",
      "start-project",
      "start-quotes",
      "start-media",
    ]) {
      expect(html).toContain(`data-testid="${id}"`);
    }
    expect(html).toContain("Media board");
    expect(html).toContain("<kbd");
  });

  it("matches French BlankTools labels including Simulateur and Galerie média", () => {
    const frHtml = renderPalette({ lang: "fr" });
    expect(frHtml).toContain("Galerie média");
    expect(frHtml).toContain("Mon projet");
    expect(frHtml).toContain("Mes devis");
    expect(frHtml).toContain("Simulateur");
    expect(frHtml).not.toContain("Simulateur d’épargne");
    expect(frHtml).toContain("Accueil / Nouvel espace");
  });

  it("marks in-place actions for focus restoration and navigation actions to skip restore", () => {
    const { spaces, actions, starters } = buildPaletteLists({
      lang: "en",
      theme: "dark",
      showHome: false,
      isStreaming: false,
      inspectorOpen: false,
      canUndo: true,
      canRedo: true,
      canReset: true,
      workspaces: [WORKSPACE_A, WORKSPACE_LOCKED],
      activeWorkspaceId: WORKSPACE_A.id,
      onOpenSpace: vi.fn(),
      onCreateStarter: vi.fn(),
      onGoHome: vi.fn(),
      onUndo: vi.fn(),
      onRedo: vi.fn(),
      onReset: vi.fn(),
      onExportCopy: vi.fn(),
      onOpenConnect: vi.fn(),
      onFork: vi.fn(),
      onCompare: vi.fn(),
      onToggleLock: vi.fn(),
      onToggleTheme: vi.fn(),
      onToggleLanguage: vi.fn(),
      onToggleInspector: vi.fn(),
    });
    const byId = new Map(actions.map((a) => [a.id, a]));
    expect(byId.get("action-theme")?.restoresFocus).toBe(true);
    expect(byId.get("action-language")?.restoresFocus).toBe(true);
    expect(byId.get("action-lock")?.restoresFocus).toBe(true);
    expect(byId.get("action-undo")?.restoresFocus).toBe(true);
    expect(byId.get("action-redo")?.restoresFocus).toBe(true);
    expect(byId.get("action-reset")?.restoresFocus).toBe(true);
    expect(byId.get("action-export")?.restoresFocus).toBe(true);
    expect(byId.get("action-home")?.restoresFocus).toBe(false);
    expect(byId.get("action-connect")?.restoresFocus).toBe(false);
    expect(byId.get("action-compare")?.restoresFocus).toBe(false);
    expect(spaces[0]?.restoresFocus).toBe(false);
    expect(starters[0]?.restoresFocus).toBe(false);
  });

  it("renders aria-expanded=true when results exist and exposes closed state cleanly", () => {
    const openHtml = renderPalette();
    expect(openHtml).toContain('aria-expanded="true"');
    const closedHtml = renderPalette({ open: false });
    expect(closedHtml).toBe("");
  });
});

describe("isFrenchLanguageSelected navigator.language fallback", () => {
  it("falls back to navigator.language when forma-language is unset and respects explicit override", () => {
    const origNav = globalThis.navigator;
    const origStorage = globalThis.localStorage;
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: { getItem: (k: string) => store.get(k) ?? null },
    });
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { language: "fr-FR" },
    });
    try {
      expect(isFrenchLanguageSelected()).toBe(true);
      store.set("forma-language", "en");
      expect(isFrenchLanguageSelected()).toBe(false);
      Object.defineProperty(globalThis, "navigator", { configurable: true, value: { language: "en-US" } });
      store.delete("forma-language");
      expect(isFrenchLanguageSelected()).toBe(false);
      store.set("forma-language", "fr");
      expect(isFrenchLanguageSelected()).toBe(true);
    } finally {
      Object.defineProperty(globalThis, "navigator", { configurable: true, value: origNav });
      Object.defineProperty(globalThis, "localStorage", { configurable: true, value: origStorage });
    }
  });
});

describe("P0 CommandPalette build-prompt routing & overlay parity", () => {
  it("routes Build new space through submitPromptWithSources(prompt, false) without mutating locked spaces", () => {
    const runSurface = vi.fn(), notify = vi.fn(), openNewHome = vi.fn(), createHomeTool = vi.fn(), onRequestQuotes = vi.fn();
    const submitPromptWithSources = vi.fn(() => "preserve" as const);
    const travel = { open: vi.fn(), back: vi.fn() };
    const props = buildCommandPaletteProps({
      session: {
        showHome: false, isStreaming: false, canUndo: true, canRedo: true, workspaces: [WORKSPACE_A, WORKSPACE_LOCKED],
        activeWorkspaceId: WORKSPACE_LOCKED.id, mode: "live",
        liveStatus: { available: false, provider: "none", model: "", models: [], source: "none" },
        runSurface, notify, openNewHome, selectWorkspace: vi.fn(), undo: vi.fn(), redo: vi.fn(),
        resetSurface: vi.fn(), exportActiveWorkspace: vi.fn(), duplicateWorkspace: vi.fn(), toggleWorkspaceStatus: vi.fn(),
      } as unknown as Parameters<typeof buildCommandPaletteProps>[0]["session"],
      ctx: {
        lang: "en", sourceIssue: "", submitPromptWithSources, toggleLanguage: vi.fn(),
      } as unknown as Parameters<typeof buildCommandPaletteProps>[0]["ctx"],
      home: { create: createHomeTool } as unknown as Parameters<typeof buildCommandPaletteProps>[0]["home"],
      travel, theme: "dark", paletteOpen: true, inspectorOpen: false, surfaceReady: true, canCompare: true,
      canReset: false, active: WORKSPACE_LOCKED, onClosePalette: vi.fn(), onOpenCompare: vi.fn(), onOpenConnect: vi.fn(),
      onToggleTheme: vi.fn(), onToggleInspector: vi.fn(), onRequestQuotes,
    });

    expect(props.canUndo).toBe(false);
    expect(props.onUndo).toBeUndefined();
    props.onBuildPrompt("Compare Berlin vs Munich");
    expect(submitPromptWithSources).toHaveBeenCalledWith("Compare Berlin vs Munich", false);
    expect(runSurface).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledTimes(1);

    props.onCreateStarter("quotes");
    expect(travel.back).toHaveBeenCalledTimes(1);
    expect(openNewHome).toHaveBeenCalledTimes(1);
    expect(onRequestQuotes).toHaveBeenCalledTimes(1);

    props.onCreateStarter("media");
    expect(createHomeTool).toHaveBeenCalledWith("media");
  });

  it("renders OpenUiInspector with --header-h offset, mobile scrim, wrap toggle, and TopBar size=21 mark", () => {
    const insp = renderToStaticMarkup(
      <OpenUiInspector open code="root = Surface([])" isStreaming={false} onClose={() => {}} parseErrors={[]}
        metrics={{ engine: "Instant OpenUI", ttfcMs: 12, totalMs: 24, linesReceived: 1, errorCount: 0 }} />,
    );
    expect(insp).toContain("top-[var(--header-h,57px)]");
    expect(insp).toContain('data-testid="forma-inspector-scrim"');
    expect(insp).toContain('data-wrap="true"');
    expect(insp).toContain("h-11 w-11");

    const top = renderToStaticMarkup(
      <TopBar theme="dark" onToggleTheme={() => {}} inspectorOpen={false} onToggleInspector={() => {}}
        isStreaming={false} onReset={() => {}} canReset={false} mode="live" liveAvailable onOpenPalette={() => {}} />,
    );
    expect(top).toContain('width="21" height="21"');
    expect(top).toContain('data-testid="space-command-palette"');
    expect(top).toContain('data-testid="space-more"');
  });
});
