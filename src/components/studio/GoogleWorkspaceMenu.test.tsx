import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TopBar, type TopBarProps } from "@/components/TopBar";
import {
  buildGmailLiveQuery,
  buildLiveCalDays,
  mapLiveCalEvents,
  mapLiveDriveFiles,
  mapLiveGmailMessages,
} from "@/openui/components/outils/workspace/workspaceLogic";
import { GmailIcon, GoogleCalendarIcon, GoogleDriveIcon } from "./GoogleBrandIcons";
import { GoogleWorkspaceMenu } from "./GoogleWorkspaceMenu";

const baseTopBar: TopBarProps = {
  theme: "light",
  onToggleTheme: () => undefined,
  isStreaming: false,
  mode: "live",
  liveAvailable: true,
};

describe("GoogleBrandIcons", () => {
  it("renders crisp Drive, Gmail, and Calendar 31 SVGs with official brand palettes", () => {
    const drive = renderToStaticMarkup(<GoogleDriveIcon />);
    expect(drive).toContain('aria-hidden="true"');
    for (const hex of ["#0066DA", "#00AC47", "#FFBA00", "#EA4335"]) expect(drive).toContain(hex);

    const gmail = renderToStaticMarkup(<GmailIcon />);
    expect(gmail).toContain('aria-hidden="true"');
    for (const hex of ["#4285F4", "#EA4335", "#FBBC04", "#34A853"]) expect(gmail).toContain(hex);

    const calendar = renderToStaticMarkup(<GoogleCalendarIcon />);
    expect(calendar).toContain('aria-hidden="true"');
    for (const hex of ["#4285F4", "#EA4335", "#FBBC04", "#34A853"]) expect(calendar).toContain(hex);
  });
});

describe("GoogleWorkspaceMenu", () => {
  it("renders the closed pill with the 3-icon cluster without caret or hidden file inputs", () => {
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
    const html = renderToStaticMarkup(<TopBar {...baseTopBar} />);
    const triggerIdx = html.indexOf('data-testid="google-workspace-trigger"');
    const settingsIdx = html.indexOf('data-testid="space-more"');
    expect(triggerIdx).toBeGreaterThan(-1);
    expect(settingsIdx).toBeGreaterThan(triggerIdx);
    expect(html).toContain("gw-settings-btn");
  });

  it("removes double-boxed ConnectCard & fake Alex Martin, uses real OAuth bridge + smooth drawers", () => {
    const tsx = readFileSync(new URL("./GoogleWorkspaceMenu.tsx", import.meta.url), "utf8");
    expect(tsx).not.toContain("ConnectCard");
    expect(tsx).not.toContain("Alex Martin");
    expect(tsx).toContain("startGoogleAuth");
    expect(tsx).toContain("startBrowserGoogleAuth");
    expect(tsx).toContain("saveGoogleClientId");
    expect(tsx).toContain("disconnectGoogle");
    expect(tsx).toContain("openGoogleAuthPopup");
    expect(tsx).not.toContain("Vercel");
    expect(tsx).not.toContain(".env");
    expect(tsx).not.toContain("FORMA_GOOGLE_CLIENT_ID");
    expect(tsx).toContain('data-testid="google-demo-btn"');
    expect(tsx).toContain('data-testid="google-demo-open"');
    expect(tsx).toContain('data-testid="google-demo-exit"');
    expect(tsx).toContain("https://console.cloud.google.com/apis/credentials");
    expect(tsx).toContain('data-testid="google-client-id-input"');
    expect(tsx).toContain('data-testid="google-copy-redirect"');
    expect(tsx).toContain("gw-account-section");
    expect(tsx).toContain("gw-view-swap");
    expect(tsx).toContain("gw-sub-drawer");
    expect(tsx).toContain('data-testid="google-signin-btn"');
    expect(tsx).toContain('data-testid="google-switch-account"');
    expect(tsx).toContain('data-testid="google-disconnect-btn"');
  });

  it("keeps googleMenu.css GPU-only, caret-free, zero status dots, and honors reduced motion", () => {
    const css = readFileSync(new URL("../../styles/googleMenu.css", import.meta.url), "utf8");
    const tsx = readFileSync(new URL("./GoogleWorkspaceMenu.tsx", import.meta.url), "utf8");
    expect(css).not.toContain("gw-caret");
    expect(css).not.toMatch(/transition:[^;{}]*\b(?:left|top)\s+\d/);
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toContain("min-height: 44px");
    expect(css).toMatch(/\.gw-account-section\s*\{[^}]*position:\s*relative;[^}]*z-index:\s*1;/);
    expect(css).not.toMatch(/font-size:\s*11(?:\.\d+)?px/);
    expect(css).toMatch(/\.gw-sub-drawer\s*\{[^}]*grid-template-rows:\s*0fr/);
    expect(css).toMatch(/\.gw-sub-drawer\[data-open="true"\]\s*\{[^}]*grid-template-rows:\s*1fr/);
    expect(css).toContain(".gw-view-swap");
    expect(css).toContain(".gw-item .gw-item-sub[data-on]::before { display: none; }");
    expect(tsx).toContain('.closest(".gw-account-section")');
    expect(tsx).toContain("useLayoutEffect(() => { clearRoving(); }, [viewKey, showSetup, error, clearRoving]);");
  });

  it("maps live Gmail, Drive, and Calendar payloads cleanly without leaking demo data", () => {
    expect(buildGmailLiveQuery("unread", "invoice")).toBe("is:unread invoice");
    const mails = mapLiveGmailMessages([
      {
        id: "m1", from: "Nora <nora@studio.dev>", subject: "Roadmap", snippet: "Ready for Q2.",
        date: "2026-12-17T09:30:00Z", unread: true, folder: "inbox", hasAttachment: true,
      },
    ], "en");
    expect(mails[0]).toMatchObject({ id: "m1", from: "Nora", fromEmail: "nora@studio.dev", subject: "Roadmap", attachment: "Attachment" });

    const files = mapLiveDriveFiles([
      { id: "f1", name: "Q2 Plan.gsheet", kind: "spreadsheet", modified: "2026-12-16T10:00:00Z", url: "https://docs.google.com/spreadsheets/d/1", owner: "Nora" },
      { id: "f2", name: "Unsafe.pdf", kind: "pdf", modified: "2026-12-16T10:00:00Z", url: "javascript:alert(1)", owner: "Nora" },
    ], "fr");
    expect(files[0]?.kind).toBe("sheet");
    expect(files[0]?.url).toBe("https://docs.google.com/spreadsheets/d/1");
    expect(files[1]?.url).toBeUndefined();

    const liveDays = buildLiveCalDays(new Date(2026, 11, 17, 10, 30));
    expect(liveDays).toHaveLength(5);
    expect(liveDays[0]?.iso).toBe("2026-12-17");
    expect(liveDays[0]?.isToday).toBe(true);

    const events = mapLiveCalEvents([
      {
        id: "e1", title: "Design Sync", start: "2026-12-17T11:00:00", end: "2026-12-17T12:00:00",
        allDay: false, location: "https://meet.google.com/abc", htmlLink: "https://calendar.google.com/event?eid=1",
      },
    ], "2026-12-17", "en");
    expect(events[0]).toMatchObject({ id: "e1", title: "Design Sync", visio: true, htmlLink: "https://calendar.google.com/event?eid=1" });
  });

  it("returns realistic English demo Gmail, Drive, and Calendar items when lang is en", async () => {
    const { buildDriveDocs, buildGmailItems, buildInitialCalendarEvents } = await import("@/openui/components/outils/workspace/workspaceLogic");
    expect(buildGmailItems("inbox", "", "en")[0]?.subject).toContain("Invoice #2026-1142");
    expect(buildDriveDocs("", "en")[0]?.folder).toBe("Finance");
    expect(buildInitialCalendarEvents("en")[0]?.title).toContain("Pixelle team stand-up");
  });
});
