import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GitIcon, GitHubIcon } from "./GitBrandIcons";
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
});

describe("GitToolsMenu", () => {
  it("renders the closed pill with both brand marks and no chevron, caret, or native control", () => {
    const html = renderToStaticMarkup(<GitToolsMenu />);
    expect(html).toContain('data-testid="git-tools-trigger"');
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Git &amp; GitHub");
    expect(html).toContain("gt-icon-git");
    expect(html).toContain("gt-icon-github");
    expect(html).not.toContain("chevron");
    expect(html).not.toContain("caret");
    expect(html).not.toContain('data-testid="git-tools-popover"');
    expect(html).not.toContain("<select");
    expect(html).not.toContain('type="file"');
  });

  it("keeps gitMenu.css GPU-only, caret-free, dark-ink aware, and honors reduced motion", () => {
    const css = readFileSync(new URL("../../styles/gitMenu.css", import.meta.url), "utf8");
    expect(css).not.toContain("caret");
    expect(css).not.toContain("chevron");
    expect(css).not.toMatch(/transition:[^;{}]*\b(?:left|top)\s+\d/);
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toContain("translate3d(-3.5px, -1.5px, 0) rotate(-11deg) scale(1.07)");
    expect(css).toContain("translate3d(3.5px, -1.5px, 0) rotate(9deg) scale(1.07)");
    expect(css).toContain("#181613");
    expect(css).toContain("#F5F1E9");
    expect(css).toContain("height: 44px");
    expect(css).toContain("min-height: 44px");
  });
});
