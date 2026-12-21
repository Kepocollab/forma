import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LIVE_FIELD_CLASS } from "./LiveConnectFields";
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
  return html.match(/aria-pressed="true"[^>]*>(?:<svg[\s\S]*?<\/svg>)?<span[^>]*>([^<]+)<\/span>/)?.[1] ?? "";
}

function endpointRowTag(html: string): string {
  const at = html.indexOf('id="live-base-url"');
  if (at < 0) return "";
  const rows = html.slice(0, at).match(/<div [^>]*class="grid transition-\[grid-template-rows,opacity\][^"]*"[^>]*>/g);
  return rows?.at(-1) ?? "";
}

function stripCollapsedRows(html: string): string {
  const starts = [...html.matchAll(/<div aria-hidden="true" class="grid[^"]*grid-rows-\[0fr\][^"]*">/g)];
  let out = "";
  let cursor = 0;
  for (const match of starts) {
    const start = match.index ?? 0;
    if (start < cursor) continue;
    out += html.slice(cursor, start);
    let depth = 1;
    let scan = start + match[0].length;
    while (scan < html.length && depth > 0) {
      const open = html.indexOf("<div", scan);
      const close = html.indexOf("</div>", scan);
      if (close < 0) break;
      if (open >= 0 && open < close) { depth += 1; scan = open + 4; }
      else { depth -= 1; scan = close + 6; }
    }
    cursor = scan;
  }
  return out + html.slice(cursor);
}

describe("formatModelOption", () => {
  it("formats clean noise-free model names without tier suffixes or status dots", () => {
    expect(formatModelOption("google/gemini-4-hydrogen-free", "en")).toBe("Gemini 4 Hydrogen");
    expect(formatModelOption("google/gemini-4-neon-free", "fr")).toBe("Gemini 4 Neon");
    expect(formatModelOption("nvidia/nemotron-3.5-lightning:free", "en")).toBe("Nemotron 3.5 Lightning");
    expect(formatModelOption("openai/gpt-6-luna", "fr")).toBe("GPT-6 Luna");
    expect(formatModelOption("openai/gpt-oss-20b", "en")).toBe("GPT-OSS 20B");
    expect(formatModelOption("qwen/qwen3.8-27b", "en")).toBe("Qwen 3.8 27B");
    expect(formatModelOption("deepseek/deepseek-v4.1-flash-1214", "en")).toBe("DeepSeek V4.1 Flash");
    expect(formatModelOption("anthropic/claude-haiku-5.5", "fr")).toBe("Claude Haiku 5.5");
    expect(formatModelOption("ministral-8b-latest", "en")).toBe("Ministral 8B");
  });
});

describe("LiveConnectModal provider hub", () => {
  it("shows the custom optical-glass picker in the connected view with zero native select", () => {
    const html = renderModal();
    expect(html).toContain('data-testid="live-model-select"');
    expect(html).toContain('role="combobox"');
    expect(html).toContain("Gemini 4 Neon");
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
      defaultModel: "openai/gpt-6-luna",
      models: openrouter?.models ?? [],
    });
    expect(selectedPill(html)).toBe("OpenRouter");
    expect(html).toContain("OpenRouter");
  });

  it("keeps the endpoint quiet for curated providers and reveals it for custom only", () => {
    const curated = renderModal({ liveAvailable: false, defaultBaseUrl: "https://api.openai.com/v1", defaultProvider: "openai-compatible", defaultModel: "gpt-4.1-mini" });
    expect(curated).toContain('id="live-base-url"');
    expect(endpointRowTag(curated)).toContain('aria-hidden="true"');
    expect(endpointRowTag(curated)).toContain("grid-rows-[0fr]");
    expect(curated).toContain("Custom endpoint");
    expect(curated).toContain('placeholder="sk-..."');
    expect(curated).toContain('data-testid="live-model-select"');
    const custom = renderModal({ liveAvailable: false, defaultProvider: "openai-compatible", defaultBaseUrl: "https://api.example.com/v1", defaultModel: "my-private-model" });
    expect(custom).toContain('id="live-base-url"');
    expect(endpointRowTag(custom)).not.toContain("aria-hidden");
    expect(endpointRowTag(custom)).toContain("grid-rows-[1fr]");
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
    expect(keyView).toContain('id="live-base-url"');
    expect(endpointRowTag(keyView)).toContain('aria-hidden="true"');
    expect(endpointRowTag(keyView)).toContain("grid-rows-[0fr]");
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
      expect(html).toContain("https://api.thesys.dev/v1");
      expect(stripCollapsedRows(html)).not.toContain("https://api.thesys.dev/v1");
      expect(html).not.toContain("L’IA recevra ta demande libre");
      expect(html).not.toContain("Free-form prompts go to AI");
      expect(html).toContain("<svg");
      expect(html).toContain('aria-label="' + (lang === "fr" ? "Paramètres du fournisseur IA" : "AI provider settings") + '"');
      expect(html).toContain("forma-close-x");
      expect(html).toContain("grid-rows-[0fr]");
      expect(html).toContain("grid-rows-[1fr]");
      expect(html).toContain("min-h-11");
      expect(html).toContain("overflow-clip");
      expect(html).toContain("-mx-1.5 px-1.5");
    }
  });

  it("uses flat border-only focus styling on text inputs without focus glow", () => {
    expect(LIVE_FIELD_CLASS).toContain("forma-field-flat");
    expect(LIVE_FIELD_CLASS).not.toContain("forma-focus-glow");
    const html = renderModal({ liveAvailable: false });
    const apiKeyInput = html.match(/<input[^>]*id="live-api-key"[^>]*>/)?.[0] ?? "";
    const baseUrlInput = html.match(/<input[^>]*id="live-base-url"[^>]*>/)?.[0] ?? "";
    expect(apiKeyInput).toContain("forma-field-flat");
    expect(apiKeyInput).not.toContain("forma-focus-glow");
    expect(baseUrlInput).toContain("forma-field-flat");
    expect(baseUrlInput).not.toContain("forma-focus-glow");
  });

  it("renders verifiable OpenUI code proof disclosure immediately below the AI provider section", () => {
    for (const lang of ["en", "fr"] as const) {
      const html = renderModal({ lang });
      const keyIdx = html.indexOf('id="live-api-key"');
      const proofIdx = html.indexOf('data-testid="live-openui-proof"');
      expect(proofIdx).toBeGreaterThan(keyIdx);
      expect(html).toContain('data-testid="live-openui-proof-toggle"');
      expect(html).toContain(lang === "fr" ? "Preuve OpenUI" : "OpenUI code");
      expect(html).toContain('data-testid="openui-proof-panel"');
      expect(html).toContain('data-testid="openui-proof-code"');
      expect(html).toContain("root = Surface(");
      expect(html).toContain(lang === "fr" ? "0 erreur" : "0 errors");
      expect(html).toContain("overflow-x-hidden");
      expect(html).not.toContain('data-testid="openui-proof-packages"');
      expect(html).not.toContain("●");
    }
  });
});
