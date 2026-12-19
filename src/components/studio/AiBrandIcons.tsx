import { useId, type JSX } from "react";
import {
  CLAUDE_PATH,
  DEEPSEEK_PATH,
  GEMINI_PATH,
  GEMMA_PATH,
  GROQ_PATH,
  LIQUID_PATH,
  META_PATH,
  NVIDIA_PATH,
  OPENAI_PATH,
  OPENROUTER_PATH,
  QWEN_PATH,
  XAI_PATH,
  ZAI_PATH,
} from "./aiBrandPaths";
import { OpenUiMark } from "./OpenUiMark";

interface BrandIconProps {
  size?: number;
  className?: string;
}

const svgBase = (size: number, className?: string) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  "aria-hidden": true as const,
  focusable: "false" as const,
  className: className ? `shrink-0 ${className}` : "shrink-0",
});

function OpenAiMark({ size = 15, className }: BrandIconProps): JSX.Element {
  return (
    <svg {...svgBase(size, className)} fill="currentColor" fillRule="evenodd">
      <path d={OPENAI_PATH} />
    </svg>
  );
}

function ClaudeMark({ size = 15, className }: BrandIconProps): JSX.Element {
  return (
    <svg {...svgBase(size, className)}>
      <path d={CLAUDE_PATH} fill="#D97757" fillRule="nonzero" />
    </svg>
  );
}

function GeminiMark({ size = 15, className }: BrandIconProps): JSX.Element {
  const uid = useId().replace(/:/g, "");
  const g0 = `gm0-${uid}`;
  const g1 = `gm1-${uid}`;
  const g2 = `gm2-${uid}`;
  return (
    <svg {...svgBase(size, className)}>
      <path d={GEMINI_PATH} fill="#3186FF" />
      <path d={GEMINI_PATH} fill={`url(#${g0})`} />
      <path d={GEMINI_PATH} fill={`url(#${g1})`} />
      <path d={GEMINI_PATH} fill={`url(#${g2})`} />
      <defs>
        <linearGradient id={g0} gradientUnits="userSpaceOnUse" x1="7" x2="11" y1="15.5" y2="12">
          <stop stopColor="#08B962" />
          <stop offset="1" stopColor="#08B962" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={g1} gradientUnits="userSpaceOnUse" x1="8" x2="11.5" y1="5.5" y2="11">
          <stop stopColor="#F94543" />
          <stop offset="1" stopColor="#F94543" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={g2} gradientUnits="userSpaceOnUse" x1="3.5" x2="17.5" y1="13.5" y2="12">
          <stop stopColor="#FABC12" />
          <stop offset=".46" stopColor="#FABC12" stopOpacity="0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function DeepSeekMark({ size = 15, className }: BrandIconProps): JSX.Element {
  return (
    <svg {...svgBase(size, className)}>
      <path d={DEEPSEEK_PATH} fill="#4D6BFE" />
    </svg>
  );
}

function MistralMark({ size = 15, className }: BrandIconProps): JSX.Element {
  return (
    <svg {...svgBase(size, className)}>
      <path d="M3.428 3.4h3.429v3.428H3.428V3.4zm13.714 0h3.43v3.428h-3.43V3.4z" fill="#FFD000" />
      <path d="M3.428 6.828h6.857v3.429H3.429V6.828zm10.286 0h6.857v3.429h-6.857V6.828z" fill="#FFAF00" />
      <path d="M3.428 10.258h17.144v3.428H3.428v-3.428z" fill="#FF8205" />
      <path d="M3.428 13.686h3.429v3.428H3.428v-3.428zm6.858 0h3.429v3.428h-3.429v-3.428zm6.856 0h3.43v3.428h-3.43v-3.428z" fill="#FA500F" />
      <path d="M0 17.114h10.286v3.429H0v-3.429zm13.714 0H24v3.429H13.714v-3.429z" fill="#E10500" />
    </svg>
  );
}

function GroqMark({ size = 15, className }: BrandIconProps): JSX.Element {
  return (
    <svg {...svgBase(size, className)} fill="#F55036" fillRule="evenodd">
      <path d={GROQ_PATH} />
    </svg>
  );
}

function OpenRouterMark({ size = 15, className }: BrandIconProps): JSX.Element {
  return (
    <svg {...svgBase(size, className)} fill="currentColor" fillRule="evenodd">
      <path d={OPENROUTER_PATH} />
    </svg>
  );
}

function XaiMark({ size = 15, className }: BrandIconProps): JSX.Element {
  return (
    <svg {...svgBase(size, className)} fill="currentColor" fillRule="evenodd">
      <path d={XAI_PATH} />
    </svg>
  );
}

function MetaMark({ size = 15, className }: BrandIconProps): JSX.Element {
  return (
    <svg {...svgBase(size, className)} fill="#0082FB" fillRule="evenodd">
      <path d={META_PATH} />
    </svg>
  );
}

function GemmaMark({ size = 15, className }: BrandIconProps): JSX.Element {
  const uid = useId().replace(/:/g, "");
  const gid = `gma-${uid}`;
  return (
    <svg {...svgBase(size, className)}>
      <defs>
        <linearGradient id={gid} x1="24.419%" x2="75.194%" y1="75.581%" y2="25.194%">
          <stop offset="0%" stopColor="#446EFF" />
          <stop offset="36.661%" stopColor="#2E96FF" />
          <stop offset="83.221%" stopColor="#B1C5FF" />
        </linearGradient>
      </defs>
      <path d={GEMMA_PATH} fill={`url(#${gid})`} fillRule="evenodd" />
    </svg>
  );
}

function NvidiaMark({ size = 15, className }: BrandIconProps): JSX.Element {
  return (
    <svg {...svgBase(size, className)}>
      <path d={NVIDIA_PATH} fill="#74B71B" fillRule="nonzero" />
    </svg>
  );
}

function ZaiMark({ size = 15, className }: BrandIconProps): JSX.Element {
  return (
    <svg {...svgBase(size, className)} fill="currentColor" fillRule="evenodd">
      <path d={ZAI_PATH} />
    </svg>
  );
}

function LiquidMark({ size = 15, className }: BrandIconProps): JSX.Element {
  return (
    <svg {...svgBase(size, className)} fill="currentColor" fillRule="evenodd">
      <path d={LIQUID_PATH} />
    </svg>
  );
}

function RecursiveMark({ size = 15, className }: BrandIconProps): JSX.Element {
  return (
    <svg {...svgBase(size, className)}>
      <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill="currentColor" fillOpacity="0.1" stroke="currentColor" strokeWidth="1.6" />
      <path d="M8.5 16.5V7.5h4.2a2.6 2.6 0 0 1 0 5.2H8.5m3.5 0 3.3 3.8" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ScaleDownMark({ size = 15, className }: BrandIconProps): JSX.Element {
  return (
    <svg {...svgBase(size, className)}>
      <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill="currentColor" fillOpacity="0.1" stroke="currentColor" strokeWidth="1.6" />
      <path d="M15.2 9.2c0-1.1-1.3-1.9-3.2-1.9s-3.1.8-3.1 2c0 2.6 6.4 1.6 6.4 4.7 0 1.3-1.4 2.2-3.4 2.2-1.8 0-3.1-.7-3.3-1.8" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" />
    </svg>
  );
}

function QwenMark({ size = 15, className }: BrandIconProps): JSX.Element {
  return (
    <svg {...svgBase(size, className)}>
      <path d={QWEN_PATH} fill="#082DFF" />
    </svg>
  );
}

function CustomHttpsMark({ size = 15, className }: BrandIconProps): JSX.Element {
  return (
    <svg {...svgBase(size, className)}>
      <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.75" />
      <path d="M3.8 12h16.4M12 3.5c2.4 2.4 3.6 5.2 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.2-3.6-8.5s1.2-6.1 3.6-8.5Z" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/** Crisp official API-key provider brand mark for the provider selector & header. */
export function ProviderBrandIcon({ id, size = 15, className }: BrandIconProps & { id: string }): JSX.Element {
  switch (id) {
    case "openui-gateway": return <OpenUiMark size={size} className={className} />;
    case "openai": return <OpenAiMark size={size} className={className} />;
    case "anthropic": return <ClaudeMark size={size} className={className} />;
    case "gemini": return <GeminiMark size={size} className={className} />;
    case "deepseek": return <DeepSeekMark size={size} className={className} />;
    case "openrouter": return <OpenRouterMark size={size} className={className} />;
    case "groq": return <GroqMark size={size} className={className} />;
    case "mistral": return <MistralMark size={size} className={className} />;
    default: return <CustomHttpsMark size={size} className={className} />;
  }
}

/** Matches any model id to its AI maker's official brand mark across pickers and notifications. */
export function ModelBrandIcon({ modelId, size = 15, className }: BrandIconProps & { modelId: string }): JSX.Element {
  const id = modelId.toLowerCase();
  if (id.includes("gemma")) return <GemmaMark size={size} className={className} />;
  if (id.includes("gemini") || id.startsWith("google/")) return <GeminiMark size={size} className={className} />;
  if (id.includes("claude") || id.startsWith("anthropic/")) return <ClaudeMark size={size} className={className} />;
  if (id.includes("gpt") || id.startsWith("openai/") || /^o[134](?:-|$)/.test(id)) return <OpenAiMark size={size} className={className} />;
  if (id.includes("nemotron") || id.startsWith("nvidia/")) return <NvidiaMark size={size} className={className} />;
  if (id.includes("glm") || id.startsWith("z-ai/")) return <ZaiMark size={size} className={className} />;
  if (id.includes("llama") || id.includes("muse-") || id.startsWith("meta/") || id.startsWith("meta-llama/")) return <MetaMark size={size} className={className} />;
  if (id.startsWith("liquid/") || id.includes("lfm-")) return <LiquidMark size={size} className={className} />;
  if (id.startsWith("recursive/")) return <RecursiveMark size={size} className={className} />;
  if (id.startsWith("scaledown/")) return <ScaleDownMark size={size} className={className} />;
  if (id.includes("deepseek")) return <DeepSeekMark size={size} className={className} />;
  if (id.includes("mistral") || id.includes("ministral") || id.includes("magistral") || id.includes("devstral") || id.includes("codestral") || id.includes("pixtral") || id.includes("voxtral") || id.includes("mixtral") || id.startsWith("mistralai/")) return <MistralMark size={size} className={className} />;
  if (id.includes("qwen") || id.includes("qwq")) return <QwenMark size={size} className={className} />;
  if (id.includes("grok") || id.startsWith("x-ai/") || id.startsWith("xai/")) return <XaiMark size={size} className={className} />;
  if (id.includes("groq")) return <GroqMark size={size} className={className} />;
  return <CustomHttpsMark size={size} className={className} />;
}
