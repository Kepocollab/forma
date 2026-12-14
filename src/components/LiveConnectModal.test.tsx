import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LiveConnectModal, type LiveConnectModalProps } from "./LiveConnectModal";
import { formatModelOption } from "./studio/FormaModelPicker";
import { PROVIDER_PRESETS } from "@/engine/providerCatalog";

function renderModal(overrides: Partial<LiveConnectModalProps> = {}): string {
  const base: LiveConnectModalProps = {
    open: true,
    lang: "en",
    connected: false,
    liveAvailable: true,
    isLiveMode: true,
    defaultProvider: "openui-gateway",
    defaultModel: "google/gemini-4-neon-free",
    models: ["google/gemini-4-neon-free", "google/gemini-3-flash", "openai/gpt-5"],
    onClose: () => {},
  };
  return renderToStaticMarkup(<LiveConnectModal {...base} {...overrides} />);
}

function selectedPill(html: string): string {
  return html.match(/aria-pressed="true"[^>]*>([^<]+)</)?.[1] ?? "";
}

describe("formatModelOption", () => {
  it("formats fast-first speed tier labels in EN and FR without status dots", () => {
    expect(formatModelOption("google/gemini-4-neon-free", "en")).toBe("Gemini 4 Neon · Ultra-fast");
    expect(formatModelOption("google/gemini-4-neon-free", "fr")).toBe("Gemini 4 Neon · Ultra-rapide");
    expect(formatModelOption("google/gemini-3-flash", "en")).toBe("Gemini 3 Flash · Fast");
    expect(formatModelOption("openai/gpt-4.1-mini", "fr")).toBe("GPT-4.1 Mini · Rapide");
    expect(formatModelOption("openai/gpt-5", "en")).toBe("GPT-5");
  });
});

describe("LiveConnectModal provider hub", () => {
  it("shows the custom optical-glass picker in the connected view with zero native select", () => {
    const html = renderModal();
    expect(html).toContain('data-testid="live-model-select"');
    expect(html).toContain('role="combobox"');
    expect(html).toContain("Gemini 4 Neon · Ultra-fast");
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).not.toContain("<select");
    expect(html).not.toContain("●");
    expect(selectedPill(html)).toBe("OpenUI Gateway");
  });

  it("renders every curated provider pill and auto-fills its endpoint and model", () => {
    for (const preset of PROVIDER_PRESETS) {
      const html = renderModal({
        liveAvailable: false,
        defaultProvider: preset.wireProvider,
        defaultBaseUrl: preset.baseUrl || "https://api.example.com/v1",
        defaultModel: preset.defaultModel,
      });
      expect(selectedPill(html), preset.id).toBe(preset.id === "custom" ? "Custom (HTTPS)" : preset.label);
      if (preset.id === "custom") expect(html, preset.id).toContain('id="live-model"');
      else {
        expect(html, preset.id).toContain('data-testid="live-model-select"');
        expect(html, preset.id).toContain(formatModelOption(preset.defaultModel, "en"));
      }
      expect(html, preset.id).not.toContain("<select");
    }
    const html = renderModal({ liveAvailable: false });
    for (const preset of PROVIDER_PRESETS) expect(html).toContain(preset.label);
  });

  it("keeps the provider identity on reopen even when two providers share a default model", () => {
    const openrouter = PROVIDER_PRESETS.find((preset) => preset.id === "openrouter");
    const html = renderModal({
      defaultProvider: "openai-compatible",
      defaultModel: "google/gemini-2.5-flash",
      models: openrouter?.models ?? [],
    });
    expect(selectedPill(html)).toBe("OpenRouter");
    expect(html).toContain("OpenRouter");
  });

  it("keeps the endpoint quiet for curated providers and reveals it for custom only", () => {
    const curated = renderModal({ liveAvailable: false, defaultBaseUrl: "https://api.openai.com/v1", defaultProvider: "openai-compatible", defaultModel: "gpt-4.1-mini" });
    expect(curated).not.toContain('id="live-base-url"');
    expect(curated).toContain("Custom endpoint");
    expect(curated).toContain('placeholder="sk-..."');
    expect(curated).toContain('data-testid="live-model-select"');
    const custom = renderModal({ liveAvailable: false, defaultProvider: "openai-compatible", defaultBaseUrl: "https://api.example.com/v1", defaultModel: "my-private-model" });
    expect(custom).toContain('id="live-base-url"');
    expect(custom).toContain('id="live-model"');
    expect(custom).toContain("my-private-model");
    expect(custom).not.toContain('data-testid="live-model-select"');
  });

  it("renders >= 44px touch targets, 16px mobile inputs, and localized FR copy morph label", () => {
    const keyView = renderModal({ liveAvailable: false, lang: "fr" });
    expect(keyView).toContain('data-testid="live-model-select"');
    expect(keyView).toContain("Copier");
    expect(keyView).toContain("Autre (HTTPS)");
    expect(keyView).toContain("Endpoint avancé");
    expect(keyView).toContain("max-sm:text-[16px]");
    expect(keyView).toContain("h-11 w-11");
    expect(keyView).toContain("min-h-11");
    expect(keyView).not.toContain("<select");
    expect(keyView).not.toContain('id="live-base-url"');
  });

  it("omits heading and disclaimer copy while preserving steady provider slots, unclipped focus gutters, and animated close button", () => {
    for (const lang of ["en", "fr"] as const) {
      const html = renderModal({ liveAvailable: false, lang });
      expect(html).not.toContain("Connect live OpenUI");
      expect(html).not.toContain("Connexion IA");
      expect(html).not.toContain("live-connect-title");
      expect(html).not.toContain("live-key-note");
      expect(html).not.toContain("Your key stays in session memory");
      expect(html).not.toContain("Clé en mémoire pour cette session");
      expect(html).toContain('aria-label="' + (lang === "fr" ? "Paramètres du fournisseur IA" : "AI provider settings") + '"');
      expect(html).toContain("forma-close-x");
      expect(html).toContain("min-h-[68px]");
      expect(html).toContain("min-h-[44px]");
      expect(html).toContain("overflow-clip");
      expect(html).toContain("-mx-1.5 px-1.5");
    }
  });
});
