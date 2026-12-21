import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AppErrorBoundary } from "./AppErrorBoundary";

describe("AppErrorBoundary", () => {
  it("renders children untouched when no error occurs", () => {
    const html = renderToStaticMarkup(
      <AppErrorBoundary lang="fr">
        <span data-testid="healthy">OK</span>
      </AppErrorBoundary>,
    );
    expect(html).toContain('data-testid="healthy"');
    expect(html).not.toContain('data-testid="app-error-boundary"');
  });

  it("derives crashed state from thrown errors and exposes FR/EN recovery controls", () => {
    expect(AppErrorBoundary.getDerivedStateFromError()).toEqual({ crashed: true });
    const inst = new AppErrorBoundary({ children: null, lang: "fr" });
    inst.state = { crashed: true };
    const frHtml = renderToStaticMarkup(inst.render());
    expect(frHtml).toContain('data-testid="app-error-boundary"');
    expect(frHtml).toContain("Reprendre");
    expect(frHtml).toContain("Recharger");

    const enInst = new AppErrorBoundary({ children: null, lang: "en" });
    enInst.state = { crashed: true };
    const enHtml = renderToStaticMarkup(enInst.render());
    expect(enHtml).toContain("Resume");
    expect(enHtml).toContain("Reload");
  });
});
