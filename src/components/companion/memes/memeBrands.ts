import { createElement, useId, type JSX } from "react";
import {
  CLAUDE_PATH, DEEPSEEK_PATH, GEMINI_PATH, GEMMA_PATH, GROQ_PATH, LIQUID_PATH,
  META_PATH, NVIDIA_PATH, OPENAI_PATH, OPENROUTER_PATH, QWEN_PATH, XAI_PATH, ZAI_PATH,
} from "@/components/studio/aiBrandPaths";

export type MemeBrandId =
  | "deepseek" | "claude" | "openai" | "gemini" | "mistral" | "grok" | "qwen"
  | "meta" | "groq" | "nvidia" | "openrouter" | "zai" | "liquid" | "gemma";

export interface MemeBrand {
  readonly id: MemeBrandId; readonly label: string; readonly color: string;
  readonly rule?: "evenodd"; readonly path?: string;
  readonly multi?: ReadonlyArray<{ readonly d: string; readonly c: string }>;
  readonly rx: RegExp;
}

export interface SwarmCanvasPalette {
  surface: string; fg: string; muted: string; amber: string; vermilion: string;
}

const MISTRAL_MULTI: ReadonlyArray<{ readonly d: string; readonly c: string }> = [
  { d: "M3.428 3.4h3.429v3.428H3.428V3.4zm13.714 0h3.43v3.428h-3.43V3.4z", c: "#FFD000" },
  { d: "M3.428 6.828h6.857v3.429H3.429V6.828zm10.286 0h6.857v3.429h-6.857V6.828z", c: "#FFAF00" },
  { d: "M3.428 10.258h17.144v3.428H3.428v-3.428z", c: "#FF8205" },
  { d: "M3.428 13.686h3.429v3.428H3.428v-3.428zm6.858 0h3.429v3.428h-3.429v-3.428zm6.856 0h3.43v3.428h-3.43v-3.428z", c: "#FA500F" },
  { d: "M0 17.114h10.286v3.429H0v-3.429zm13.714 0H24v3.429H13.714v-3.429z", c: "#E10500" },
];

const DEEPSEEK_BRAND: MemeBrand = {
  id: "deepseek", label: "DeepSeek", color: "#4D6BFE",
  rx: /\b(deepseek|deep\s*seek)\b/i, path: DEEPSEEK_PATH,
};

export const MEME_BRANDS: readonly MemeBrand[] = [
  DEEPSEEK_BRAND,
  { id: "claude", label: "Claude", color: "#D97757", rx: /\b(claude|anthropic)\b/i, path: CLAUDE_PATH },
  { id: "openai", label: "OpenAI", color: "fg", rule: "evenodd", rx: /\b(openai|gpt|chatgpt|o1|o3|o4)\b/i, path: OPENAI_PATH },
  { id: "gemini", label: "Gemini", color: "gemini", rx: /\b(gemini|google)\b/i, path: GEMINI_PATH },
  { id: "mistral", label: "Mistral", color: "mistral", rx: /\b(mistral|ministral|devstral|codestral|mixtral)\b/i, multi: MISTRAL_MULTI },
  { id: "grok", label: "Grok", color: "fg", rule: "evenodd", rx: /\b(grok|xai|x-ai)\b/i, path: XAI_PATH },
  { id: "qwen", label: "Qwen", color: "#082DFF", rx: /\b(qwen|qwq)\b/i, path: QWEN_PATH },
  { id: "meta", label: "Llama", color: "#0082FB", rule: "evenodd", rx: /\b(meta|llama)\b/i, path: META_PATH },
  { id: "groq", label: "Groq", color: "#F55036", rule: "evenodd", rx: /\b(groq)\b/i, path: GROQ_PATH },
  { id: "nvidia", label: "NVIDIA", color: "#74B71B", rx: /\b(nvidia|nemotron)\b/i, path: NVIDIA_PATH },
  { id: "openrouter", label: "OpenRouter", color: "fg", rule: "evenodd", rx: /\b(openrouter)\b/i, path: OPENROUTER_PATH },
  { id: "zai", label: "Z.ai", color: "fg", rule: "evenodd", rx: /\b(z\.?ai|z-ai|glm)\b/i, path: ZAI_PATH },
  { id: "liquid", label: "Liquid", color: "fg", rule: "evenodd", rx: /\b(liquid|lfm)\b/i, path: LIQUID_PATH },
  { id: "gemma", label: "Gemma", color: "gemma", rule: "evenodd", rx: /\b(gemma)\b/i, path: GEMMA_PATH },
];

export function matchMemeBrand(text: string): MemeBrandId | undefined {
  if (!text) return undefined;
  if (/\bgemma\b/i.test(text) && !/\bgemini\b/i.test(text)) return "gemma";
  for (const brand of MEME_BRANDS) if (brand.rx.test(text)) return brand.id;
  return undefined;
}

export function resolveMemeBrand(explicit?: MemeBrandId): MemeBrand {
  if (explicit) {
    const found = MEME_BRANDS.find((b) => b.id === explicit);
    if (found) return found;
  }
  try {
    const stored = typeof window !== "undefined" ? window.localStorage.getItem("forma-live-model") : null;
    const id = stored ? matchMemeBrand(stored) : undefined;
    const found = id ? MEME_BRANDS.find((b) => b.id === id) : undefined;
    if (found) return found;
  } catch { /* Restricted storage fallback. */ }
  return DEEPSEEK_BRAND;
}

/** Builds an 80x80 HiDPI paper medallion sprite for the 128 mini-Traits in Light & Dark modes. */
export function renderBrandSpriteCanvas(brand: MemeBrand, pal: SwarmCanvasPalette): HTMLCanvasElement {
  void pal;
  const canvas = document.createElement("canvas");
  canvas.width = 80; canvas.height = 80;
  const ctx = canvas.getContext("2d");
  if (!ctx || typeof Path2D === "undefined") return canvas;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, 80, 80);
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath(); ctx.arc(40, 40, 35, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = 4.2; ctx.strokeStyle = "#181613"; ctx.stroke();

  ctx.save(); ctx.translate(16, 16); ctx.scale(2, 2);
  if (brand.id === "gemini" && brand.path) {
    const p = new Path2D(brand.path);
    ctx.fillStyle = "#3186FF"; ctx.fill(p);
    const stops: ReadonlyArray<readonly [number, number, number, number, string, string, number]> = [
      [7, 15.5, 11, 12, "#08B962", "rgba(8,185,98,0)", 1],
      [8, 5.5, 11.5, 11, "#F94543", "rgba(249,69,67,0)", 1],
      [3.5, 13.5, 17.5, 12, "#FABC12", "rgba(250,188,18,0)", 0.46],
    ];
    for (const [x0, y0, x1, y1, c0, c1, end] of stops) {
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, c0); g.addColorStop(end, c1);
      ctx.fillStyle = g; ctx.fill(p);
    }
  } else if (brand.id === "gemma" && brand.path) {
    const gg = ctx.createLinearGradient(5.8, 18.1, 18, 6);
    gg.addColorStop(0, "#446EFF"); gg.addColorStop(0.38, "#2E96FF"); gg.addColorStop(0.86, "#B1C5FF");
    ctx.fillStyle = gg; ctx.fill(new Path2D(brand.path), "evenodd");
  } else if (brand.multi) {
    for (const part of brand.multi) { ctx.fillStyle = part.c; ctx.fill(new Path2D(part.d)); }
  } else if (brand.path) {
    ctx.fillStyle = brand.color === "fg" ? "#181613" : brand.color;
    ctx.fill(new Path2D(brand.path), brand.rule ?? "nonzero");
  }
  ctx.restore();
  return canvas;
}

export function BrandBadgeIcon({ brand, size = 14 }: { brand: MemeBrand; size?: number }): JSX.Element {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const svgProps = { viewBox: "0 0 24 24", width: size, height: size, "aria-hidden": true as const };
  if (brand.id === "gemini" && brand.path) {
    const grads: ReadonlyArray<readonly [string, string, string, string, string, string, string]> = [
      [`${uid}-gm0`, "7", "11", "15.5", "12", "#08B962", "1"],
      [`${uid}-gm1`, "8", "11.5", "5.5", "11", "#F94543", "1"],
      [`${uid}-gm2`, "3.5", "17.5", "13.5", "12", "#FABC12", ".46"],
    ];
    return createElement(
      "svg", svgProps,
      createElement("defs", null, ...grads.map(([id, x1, x2, y1, y2, c, off]) =>
        createElement("linearGradient", { key: id, id, gradientUnits: "userSpaceOnUse", x1, x2, y1, y2 },
          createElement("stop", { stopColor: c }), createElement("stop", { offset: off, stopColor: c, stopOpacity: "0" }),
        ))),
      createElement("path", { d: brand.path, fill: "#3186FF" }),
      ...grads.map(([id]) => createElement("path", { key: id, d: brand.path, fill: `url(#${id})` })),
    );
  }
  if (brand.id === "gemma" && brand.path) {
    const ga = `${uid}-gma`;
    return createElement(
      "svg", svgProps,
      createElement("defs", null, createElement("linearGradient", { id: ga, x1: "24%", x2: "75%", y1: "75%", y2: "25%" },
        createElement("stop", { offset: "0%", stopColor: "#446EFF" }),
        createElement("stop", { offset: "40%", stopColor: "#2E96FF" }),
        createElement("stop", { offset: "88%", stopColor: "#B1C5FF" }),
      )),
      createElement("path", { d: brand.path, fill: `url(#${ga})`, fillRule: "evenodd" }),
    );
  }
  if (brand.multi) {
    return createElement("svg", svgProps, ...brand.multi.map((m, i) => createElement("path", { key: i, d: m.d, fill: m.c })));
  }
  const fill = brand.color === "fg" ? "currentColor" : brand.color;
  return createElement("svg", svgProps, createElement("path", { d: brand.path ?? "", fill, fillRule: brand.rule }));
}
