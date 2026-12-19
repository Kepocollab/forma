import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_GATEWAY_MODELS,
  GATEWAY_BASE_URL,
  MAX_PROVIDER_FLASH_MODELS,
  PROVIDER_PRESETS,
  isTrustedProviderOrigin,
  presetById,
  presetForBaseUrl,
  presetForModels,
} from "./providerCatalog";
import { browserLiveStatus, browserRoute } from "./liveShared";
import { buildLiveStatus, isPublicHttpsBaseUrl } from "../../api/live";
import { ModelBrandIcon, ProviderBrandIcon } from "@/components/studio/AiBrandIcons";
import { formatModelName } from "@/components/studio/FormaModelPicker";

const IDS = ["openui-gateway", "openai", "anthropic", "gemini", "deepseek", "openrouter", "groq", "mistral", "custom"];

describe("provider catalog", () => {
  it("curates nine one-click providers on official OpenAI-compatible HTTPS endpoints", () => {
    expect(PROVIDER_PRESETS.map((preset) => preset.id)).toEqual(IDS);
    expect(PROVIDER_PRESETS).toHaveLength(9);
    for (const preset of PROVIDER_PRESETS) {
      expect(preset.label.length).toBeGreaterThan(0);
      expect(preset.keyPlaceholder.length).toBeGreaterThan(0);
      expect(preset.wireProvider).toBe(preset.id === "openui-gateway" ? "openui-gateway" : "openai-compatible");
      if (preset.id === "custom") {
        expect(preset.baseUrl).toBe("");
        expect(preset.models).toEqual([]);
        expect(preset.defaultModel).toBe("gpt-6-luna");
        expect(preset.labelFr).toBe("Autre (HTTPS)");
        continue;
      }
      expect(preset.baseUrl.startsWith("https://"), preset.id).toBe(true);
      expect(preset.models.length, preset.id).toBeGreaterThanOrEqual(1);
      expect(preset.models.length, preset.id).toBeLessThanOrEqual(MAX_PROVIDER_FLASH_MODELS);
      expect(preset.models[0], preset.id).toBe(preset.defaultModel);
      expect(preset.models).toContain(preset.defaultModel);
      expect(new Set(preset.models).size, `${preset.id} duplicate ids`).toBe(preset.models.length);
      const labels = preset.models.map((m) => formatModelName(m).toLowerCase());
      expect(new Set(labels).size, `${preset.id} duplicate labels`).toBe(labels.length);
      expect(renderToStaticMarkup(createElement(ProviderBrandIcon, { id: preset.id })), preset.id).not.toContain('cx="12" cy="12" r="8.5"');
      for (const m of preset.models) {
        expect(renderToStaticMarkup(createElement(ModelBrandIcon, { modelId: m })), `${preset.id}:${m}`).not.toContain('cx="12" cy="12" r="8.5"');
      }
    }
    expect(new Set(PROVIDER_PRESETS.map((preset) => preset.baseUrl).filter(Boolean)).size).toBe(8);
    expect(DEFAULT_GATEWAY_MODELS[0]).toBe("google/gemini-4-hydrogen-free");
    expect(DEFAULT_GATEWAY_MODELS).toEqual([
      "google/gemini-4-hydrogen-free",
      "google/gemini-4-neon-free",
      "nvidia/nemotron-3.5-lightning:free",
      "z-ai/glm-5.3:free",
      "liquid/lfm-3-1.7b:free",
    ]);
    const allModels = PROVIDER_PRESETS.flatMap((p) => p.models);
    for (const obsolete of [
      "google/gemini-3.1-flash-lite-free", "gemini-3.8-flash", "gemini-4-argon", "gemini-4-carbon",
      "gpt-5", "gpt-5-mini", "gpt-6.3-astra", "claude-opus-5-5", "claude-fable-5-2",
      "deepseek-chat", "deepseek-reasoner", "llama-3.3-70b-versatile", "qwen-qwq-32b",
      "mistral-small-latest", "mistral-large-latest",
    ]) {
      expect(allModels).not.toContain(obsolete);
    }
    expect(presetById("openui-gateway").models).toBe(DEFAULT_GATEWAY_MODELS);
    expect(presetById("missing-provider").id).toBe("openui-gateway");
  });

  it("resolves every curated endpoint regardless of case or trailing slash", () => {
    for (const preset of PROVIDER_PRESETS) {
      if (!preset.baseUrl) continue;
      expect(presetForBaseUrl(preset.baseUrl).id, preset.id).toBe(preset.id);
      expect(presetForBaseUrl(`${preset.baseUrl}/`).id, preset.id).toBe(preset.id);
      expect(presetForBaseUrl(preset.baseUrl.toUpperCase()).id, preset.id).toBe(preset.id);
    }
    expect(presetForBaseUrl(GATEWAY_BASE_URL, "openui-gateway").id).toBe("openui-gateway");
    expect(presetForBaseUrl(undefined, "openui-gateway").id).toBe("openui-gateway");
    expect(presetForBaseUrl(undefined, "openai-compatible").id).toBe("custom");
    expect(presetForBaseUrl("https://proxy.example/v1", "openai-compatible").id).toBe("custom");
  });

  it("trusts only exact curated origins, never look-alike hosts or plain HTTP", () => {
    for (const preset of PROVIDER_PRESETS) {
      if (!preset.baseUrl) continue;
      expect(isTrustedProviderOrigin(preset.baseUrl), preset.id).toBe(true);
      expect(isTrustedProviderOrigin(`${preset.baseUrl}/`), preset.id).toBe(true);
      expect(isTrustedProviderOrigin(preset.baseUrl.replace("https://", "http://")), preset.id).toBe(false);
      expect(isTrustedProviderOrigin(`${preset.baseUrl}.evil.test`), preset.id).toBe(false);
    }
    expect(isTrustedProviderOrigin("https://api.openai.com.evil.test/v1")).toBe(false);
    expect(isTrustedProviderOrigin("https://proxy.example/v1")).toBe(false);
    expect(isTrustedProviderOrigin("")).toBe(false);
    expect(isTrustedProviderOrigin("https://api.anthropic.com/v1/chat")).toBe(false);
  });

  it("lets every curated provider pass the public HTTPS SSRF guard", () => {
    for (const preset of PROVIDER_PRESETS) {
      if (!preset.baseUrl) continue;
      expect(isPublicHttpsBaseUrl(preset.baseUrl), preset.id).toBe(true);
    }
  });

  it("recovers the provider from the curated fast-model list on reconnect", () => {
    expect(presetForModels(["openai/gpt-6-luna", "mistralai/mistral-5-flash", "deepseek/deepseek-v4.1-flash-1214", "anthropic/claude-haiku-5.5", "google/gemini-4-hydrogen"])?.id).toBe("openrouter");
    expect(presetForModels(["gemini-4-hydrogen", "gemini-4-neon", "gemini-3.5-flash-lite", "my-model"])?.id).toBe("gemini");
    expect(presetForModels(["openai/gpt-oss-20b", "openai/gpt-oss-120b", "qwen/qwen3.8-27b"])?.id).toBe("groq");
    expect(presetForModels(["deepseek-flash"])?.id).toBe("deepseek");
    expect(presetForModels(["gpt-6-luna"])).toBeUndefined();
    expect(presetForModels([])).toBeUndefined();
  });

  it("exposes curated models in browser status and routes every trusted origin", () => {
    for (const preset of PROVIDER_PRESETS) {
      if (!preset.baseUrl) continue;
      const model = preset.models[preset.models.length - 1] ?? preset.defaultModel;
      const config = { apiKey: "demo-browser-key", provider: preset.wireProvider, baseUrl: preset.baseUrl, model };
      const status = browserLiveStatus(config, "browser");
      expect(status.model, preset.id).toBe(model);
      expect(status.models[0], preset.id).toBe(model);
      for (const entry of preset.models) expect(status.models, preset.id).toContain(entry);
      expect(browserRoute(config)?.origin, preset.id).toBe(new URL(preset.baseUrl).origin);
      expect(browserLiveStatus({ ...config, model: "" }, "browser").model, preset.id).toBe(preset.defaultModel);
    }
  });
});

describe("server env fallbacks", () => {
  const fallbacks = [
    ["OPENROUTER_API_KEY", "openai/gpt-6-luna"],
    ["DEEPSEEK_API_KEY", "deepseek-flash"],
    ["GEMINI_API_KEY", "gemini-4-hydrogen"],
    ["ANTHROPIC_API_KEY", "claude-haiku-5-5"],
    ["GROQ_API_KEY", "openai/gpt-oss-20b"],
    ["MISTRAL_API_KEY", "mistral-5-nano"],
  ] as const;

  it("uses each extra provider key after the primary keys without leaking it", () => {
    for (const [name, model] of fallbacks) {
      const secret = `demo-${name.toLowerCase()}-token`;
      const status = buildLiveStatus({ [name]: secret });
      expect(status, name).toMatchObject({ available: true, provider: "openai-compatible", model, source: "env", statelessProxy: true });
      expect(status.models[0], name).toBe(model);
      expect(status.models.length, name).toBeLessThanOrEqual(MAX_PROVIDER_FLASH_MODELS);
      expect(JSON.stringify(status), name).not.toContain(secret);
    }
  });

  it("keeps THESYS, OPENUI and OPENAI precedence intact", () => {
    expect(buildLiveStatus({ THESYS_API_KEY: "demo-thesys-token", ANTHROPIC_API_KEY: "demo-anthropic-token" }))
      .toMatchObject({ provider: "openui-gateway", model: "google/gemini-4-hydrogen-free" });
    expect(buildLiveStatus({ OPENAI_API_KEY: "demo-openai-token", GEMINI_API_KEY: "demo-gemini-token" }))
      .toMatchObject({ provider: "openai-compatible", model: "gpt-6-luna" });
    expect(buildLiveStatus({ ANTHROPIC_API_KEY: "demo-anthropic-token", OPENUI_MODEL: "claude-sonnet-5-5" }))
      .toMatchObject({ available: true, model: "claude-sonnet-5-5" });
  });
});
