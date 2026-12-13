import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LiveConnectModal, type LiveConnectModalProps } from "./LiveConnectModal";
import { formatModelOption } from "./studio/FormaModelPicker";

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

describe("formatModelOption", () => {
  it("formats fast-first speed tier labels in EN and FR without status dots", () => {
    expect(formatModelOption("google/gemini-4-neon-free", "en")).toBe("Gemini 4 Neon · Ultra-fast");
    expect(formatModelOption("google/gemini-4-neon-free", "fr")).toBe("Gemini 4 Neon · Ultra-rapide");
    expect(formatModelOption("google/gemini-3-flash", "en")).toBe("Gemini 3 Flash · Fast");
    expect(formatModelOption("openai/gpt-4.1-mini", "fr")).toBe("GPT-4.1 Mini · Rapide");
    expect(formatModelOption("openai/gpt-5", "en")).toBe("GPT-5");
  });
});

describe("LiveConnectModal custom picker & accessibility", () => {
  it("shows custom optical-glass model picker in !editKey connected view without native select", () => {
    const html = renderModal({ liveAvailable: true, startWithKeyForm: false });
    expect(html).toContain('data-testid="live-model-select"');
    expect(html).toContain('role="combobox"');
    expect(html).toContain("Gemini 4 Neon · Ultra-fast");
    expect(html).not.toContain("<select");
    expect(html).not.toContain("AI · Live");
    expect(html).not.toContain("●");
  });

  it("renders >= 44px touch targets, 16px mobile inputs, and localized FR copy morph label", () => {
    const keyView = renderModal({ liveAvailable: false, lang: "fr" });
    expect(keyView).toContain('data-testid="live-model-select"');
    expect(keyView).toContain("Copier");
    expect(keyView).toContain("max-sm:text-[16px]");
    expect(keyView).toContain("h-11 w-11");
    expect(keyView).toContain("min-h-11");
    expect(keyView).not.toContain("<select");
  });

  it("retains direct text inputs for custom openai-compatible endpoints", () => {
    const byok = renderModal({
      liveAvailable: false,
      defaultProvider: "openai-compatible",
      defaultModel: "gpt-4.1-mini",
    });
    expect(byok).toContain('id="live-base-url"');
    expect(byok).toContain('id="live-model"');
    expect(byok).toContain("max-sm:text-[16px]");
  });
});
