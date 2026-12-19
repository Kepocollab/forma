import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GitIcon, GitHubIcon, MonidIcon } from "./GitBrandIcons";
import { GitToolsMenu } from "./GitToolsMenu";

describe("GitBrandIcons", () => {
  it("renders the orange-vermilion Git diamond with a white branch and three nodes", () => {
    const html = renderToStaticMarkup(<GitIcon />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("#F05032");
    expect(html).toContain("#FFFFFF");
    expect((html.match(/<circle/g) ?? []).length).toBe(3);
  });

  it("renders the Octocat silhouette through currentColor at the requested size", () => {
    const html = renderToStaticMarkup(<GitHubIcon size={20} className="gt-icon-github" />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('fill="currentColor"');
    expect(html).toContain('width="20"');
    expect(html).toContain("gt-icon-github");
  });

  it("renders the Monid 6-spoked asterisk as a crisp theme-aware vector SVG", () => {
    const html = renderToStaticMarkup(<MonidIcon size={20} className="gt-icon-monid" />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('fill="var(--monid-mark, #0016D7)"');
    expect(html).toContain('shape-rendering="geometricPrecision"');
    expect((html.match(/<path/g) ?? []).length).toBe(3);
  });
});

describe("GitToolsMenu", () => {
  it("renders the closed pill with both brand marks and no chevron, caret, or native control", () => {
    const html = renderToStaticMarkup(<GitToolsMenu />);
    expect(html).toContain('data-testid="git-tools-trigger"');
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Git &amp; GitHub");
    expect(html).toContain("gt-icon-monid");
    expect(html).toContain("gt-icon-git");
    expect(html).toContain("gt-icon-github");
    expect(html).not.toContain("chevron");
    expect(html).not.toContain("caret");
    expect(html).not.toContain('data-testid="git-tools-popover"');
    expect(html).not.toContain("<select");
    expect(html).not.toContain('type="file"');
    expect(html).not.toContain("monid-logo.png");
  });

  it("keeps gitMenu.css GPU-only, caret-free, dark-ink aware, and honors reduced motion", () => {
    const css = readFileSync(new URL("../../styles/gitMenu.css", import.meta.url), "utf8");
    expect(css).not.toContain("caret");
    expect(css).not.toContain("chevron");
    expect(css).not.toMatch(/transition:[^;{}]*\b(?:left|top)\s+\d/);
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toContain(".gt-trigger .gt-icon-monid");
    expect(css).toContain(".gt-trigger .gt-icon-git");
    expect(css).toContain(".gt-trigger .gt-icon-github");
    expect(css).toContain("translate3d(-4px, -1.5px, 0) rotate(-11deg)");
    expect(css).toContain("translate3d(0, -2.5px, 0) rotate(0deg)");
    expect(css).toContain("translate3d(4px, -1.5px, 0) rotate(9deg)");
    expect(css).not.toMatch(/transition:[^;{}]*box-shadow/);
    expect(css).toContain(".gt-item .gt-icon-github { color: var(--fg); }");
    expect(css).toContain("color: var(--monid-mark);");
    expect(css).toContain("height: 44px");
    expect(css).toContain("min-height: 44px");
    expect(css).toContain(".gt-drawer-wrap");
    expect(css).toMatch(/\.gt-drawer-wrap\s*\{[^}]*grid-template-rows:\s*0fr/);
    expect(css).toMatch(/\.gt-drawer-wrap\[data-open="true"\]\s*\{[^}]*grid-template-rows:\s*1fr/);
    expect(css).toContain(".gt-drawer-inner { overflow: hidden; min-height: 0; }");
    expect(css).toContain(".gt-git-head");
    expect(css).toContain(".gt-git-repo");
    expect(css).toContain(".gt-git-branch");
    expect(css).toContain("min-width: 248px");
    const itemSub = css.match(/\.gt-item-sub\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(itemSub).toContain("margin-left: auto");
    expect(itemSub).toContain("font-size: 12px");
    expect(itemSub).toContain("white-space: nowrap");
    expect(css).toContain(".gt-item-sub[data-on]");
    const tokens = readFileSync(new URL("../../styles/tokens.css", import.meta.url), "utf8");
    expect(tokens).toContain("--monid-mark: #0016D7;");
    expect(tokens).toContain("--monid-mark: #6B97FF;");
    expect(css).not.toContain("#F4F7FC");
    expect(css).toContain(".gt-roving-pill");
    expect(css).not.toMatch(/\.gt-action-btn:hover[^{]*\{[^}]*background:/);
    const drawers = readFileSync(new URL("./GitToolsDrawers.tsx", import.meta.url), "utf8");
    expect(drawers).toContain("useRovingHighlight");
    expect(drawers).toContain("gt-roving-pill");
    const repoRow = drawers.slice(drawers.indexOf("const REPO_ROW"), drawers.indexOf("function RovingGroup"));
    expect(repoRow).not.toContain("hover:bg-[var(--surface-hover)]");
  });

  it("uses a calm neutral warm-ink focus ring in tokens and motion", () => {
    const tokens = readFileSync(new URL("../../styles/tokens.css", import.meta.url), "utf8");
    expect(tokens).toContain("--focus-ring-glow: 0 0 0 3px rgba(24, 22, 19, 0.11);");
    expect(tokens).toContain("--focus-ring-glow: 0 0 0 3px rgba(245, 241, 233, 0.16);");
    expect(tokens).toContain("--focus-ring-edge: rgba(24, 22, 19, 0.36);");
    expect(tokens).toContain("--focus-ring-edge: rgba(245, 241, 233, 0.42);");
    const glows = [...tokens.matchAll(/--focus-ring-glow:\s*([^;]+);/g)].map((m) => m[1]);
    expect(glows).toHaveLength(2);
    for (const glow of glows) {
      expect(glow).not.toContain("30, 90, 120");
      expect(glow).not.toContain("108, 180, 217");
    }
    expect(tokens).toContain("box-shadow: var(--focus-ring-glow), 0 0 0 1.5px var(--focus-ring-edge);");
    const motion = readFileSync(new URL("../../styles/motion.css", import.meta.url), "utf8");
    const focusBlock = motion.slice(motion.indexOf(":focus-visible {"), motion.indexOf(".forma-focus-glow {"));
    expect(focusBlock).toContain("var(--focus-ring-edge)");
    expect(focusBlock).not.toContain("var(--signal)");
    const glowRule = motion.slice(motion.indexOf(".forma-focus-glow:focus-visible"), motion.indexOf(".forma-focus-glow:has(:focus-visible) :is"));
    expect(glowRule).toContain("var(--focus-ring-edge)");
    expect(glowRule).not.toContain("var(--signal)");
    expect(motion).toContain(":is(input:not([type=\"checkbox\"], [type=\"radio\"], [type=\"range\"]), textarea):is(:focus, :focus-visible)");
    expect(motion.slice(motion.indexOf(":is(input:not("))).toContain("box-shadow: none");
    const studio = readFileSync(new URL("../../styles/studio.css", import.meta.url), "utf8");
    expect(studio).toContain(".forma-field-flat:has(:focus, :focus-visible)");
    expect(studio).toContain("box-shadow: none");
    const drawers = readFileSync(new URL("./GitToolsDrawers.tsx", import.meta.url), "utf8");
    const menu = readFileSync(new URL("./GitToolsMenu.tsx", import.meta.url), "utf8");
    const gwMenu = readFileSync(new URL("./GoogleWorkspaceMenu.tsx", import.meta.url), "utf8");
    const drawersRow = drawers.slice(drawers.indexOf("const ROW"), drawers.indexOf("const INPUT"));
    const menuRow = menu.slice(menu.indexOf("const ROW"), menu.indexOf("const INPUT"));
    expect(drawersRow).toContain("forma-field-flat");
    expect(drawersRow).not.toContain("forma-focus-glow");
    expect(menuRow).toContain("forma-field-flat");
    expect(menuRow).not.toContain("forma-focus-glow");
    expect(gwMenu).toContain("gw-cid-input forma-field-flat");
    expect(gwMenu).not.toContain("gw-cid-input forma-focus-glow");
    const liveFields = readFileSync(new URL("../LiveConnectFields.tsx", import.meta.url), "utf8");
    expect(liveFields).toContain("forma-field-flat");
    expect(liveFields).not.toContain("forma-focus-glow");
  });

  it("keeps the Git tools menu free of token and status-note bloat", () => {
    const tsx = readFileSync(new URL("./GitToolsMenu.tsx", import.meta.url), "utf8");
    expect(tsx).not.toContain("Ajouter un token");
    expect(tsx).not.toContain("Clé active en mémoire");
    expect(tsx).not.toContain("ghToken");
    expect(tsx).toContain('data-open={activePanel === "monid"');
    expect(tsx).toContain('aria-hidden={activePanel !== "monid"}');
    expect(tsx).toContain('inert={activePanel !== "monid" ? true : undefined}');
    expect(tsx).toContain("{monidReady && (");
    expect(tsx).not.toContain(".env");
    const drawers = readFileSync(new URL("./GitToolsDrawers.tsx", import.meta.url), "utf8");
    expect(drawers).toContain('data-testid="github-demo-btn"');
    expect(drawers).toContain('data-testid="git-demo-btn"');
    const discovery = readFileSync(new URL("../../engine/gitDiscoveryClient.ts", import.meta.url), "utf8");
    expect(discovery).toContain("isLocalGitHost");
  });

  it("keeps the Monid drawer on a single aligned row with no orphan action row", () => {
    const tsx = readFileSync(new URL("./GitToolsMenu.tsx", import.meta.url), "utf8");
    expect(tsx).not.toContain("flex justify-end");
    const form = tsx.slice(tsx.indexOf("gt-monid-drawer"), tsx.indexOf("monidError &&"));
    expect(form).toContain('type="password"');
    expect(form).toContain("monidKey.trim().length === 0 && monidAction");
    expect(form).toContain("monidAction.label");
    expect(form).toContain('type="submit"');
    expect(form).toContain("Valider");
    expect((form.match(/<form/g) ?? []).length).toBe(1);
  });

  it("isolates Vercel /api/github sessions per visitor via HttpOnly cookies (zero cross-user leak)", async () => {
    const { GET, POST, DELETE } = await import("../../../api/github");
    const rA = await POST(new Request("https://forma.test/api/github/config", { method: "POST", body: JSON.stringify({ username: "alice-dev" }) }));
    const cookieA = rA.headers.get("set-cookie")?.split(";")[0] ?? "";
    expect(cookieA.startsWith("forma_gh_sess=")).toBe(true);
    expect(rA.headers.get("set-cookie")).toContain("HttpOnly");
    const sB = (await (await GET(new Request("https://forma.test/api/github/status"))).json()) as Record<string, unknown>;
    expect(sB.connected).toBe(false);
    expect(sB.username).toBe("");
    const sA = (await (await GET(new Request("https://forma.test/api/github/status", { headers: { cookie: cookieA } }))).json()) as Record<string, unknown>;
    expect(sA.connected).toBe(true);
    expect(sA.username).toBe("alice-dev");
    const dA = await DELETE(new Request("https://forma.test/api/github/config", { method: "DELETE", headers: { cookie: cookieA } }));
    expect(dA.headers.get("set-cookie")).toContain("Max-Age=0");
  });
});
