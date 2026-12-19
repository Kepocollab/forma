import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ApiKeyOnboarding } from "./ApiKeyOnboarding";

describe("ApiKeyOnboarding", () => {
  it("renders four bare unlinked non-interactive logos and one text-only French CTA", () => {
    const html = renderToStaticMarkup(
      <ApiKeyOnboarding visible lang="fr" onOpenConnect={() => undefined} />,
    );

    const archMatch = html.match(/<div[^>]*data-testid="forma-api-arch"[^>]*>([\s\S]*?)<\/div>\s*<button/);
    expect(archMatch).not.toBeNull();
    const archHtml = archMatch?.[0] ?? "";
    expect(archHtml).toContain('aria-hidden="true"');
    expect(archHtml.match(/class="forma-api-slot"/g)).toHaveLength(4);
    expect(archHtml.match(/class="forma-api-mark"/g)).toHaveLength(4);
    expect(archHtml.match(/<svg/g)).toHaveLength(4);
    expect(archHtml.replace(/<button[\s\S]*$/, "")).not.toContain("<button");
    expect(archHtml).not.toContain("compass-arch");

    const ctaMatch = html.match(/<button[^>]*data-testid="forma-api-connect"[^>]*>([\s\S]*?)<\/button>/);
    expect(ctaMatch).not.toBeNull();
    expect(ctaMatch?.[1]).toBe("Connecter la clé API");
    expect(ctaMatch?.[0]).not.toContain("<svg");

    expect(html).not.toContain("forma-lq-bubble");
    expect(html).not.toContain("forma-api-key-input");
  });

  it("localizes the CTA label in English", () => {
    const html = renderToStaticMarkup(
      <ApiKeyOnboarding visible lang="en" onOpenConnect={() => undefined} />,
    );
    expect(html).toContain(">Connect API key</button>");
  });

  it("renders nothing when hidden", () => {
    const html = renderToStaticMarkup(
      <ApiKeyOnboarding visible={false} lang="fr" onOpenConnect={() => undefined} />,
    );
    expect(html).toBe("");
  });
});
