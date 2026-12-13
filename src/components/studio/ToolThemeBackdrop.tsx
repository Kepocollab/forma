import { useMemo } from "react";

export type ToolThemeDomain =
  | "finance"
  | "travel"
  | "planning"
  | "spatial"
  | "decision"
  | "learning"
  | "health"
  | "creative"
  | "general";

interface ToolThemeBackdropProps {
  title?: string;
  code: string;
  scenarioId?: string | null;
}

interface DomainTheme {
  primary: string;
  secondary: string;
  washA: string;
  washB: string;
  pattern: "grid" | "dots" | "contours" | "blueprint";
}

const DOMAIN_THEMES: Record<ToolThemeDomain, DomainTheme> = {
  finance: {
    primary: "var(--signal)",
    secondary: "var(--positive)",
    washA: "radial-gradient(62% 52% at 14% 12%, color-mix(in srgb, var(--signal) 15%, transparent), transparent 72%)",
    washB: "radial-gradient(54% 48% at 86% 24%, color-mix(in srgb, var(--positive) 12%, transparent), transparent 74%)",
    pattern: "dots",
  },
  travel: {
    primary: "var(--ink-teal)",
    secondary: "var(--signal)",
    washA: "radial-gradient(64% 52% at 18% 10%, color-mix(in srgb, var(--ink-teal) 15%, transparent), transparent 72%)",
    washB: "radial-gradient(58% 50% at 84% 28%, color-mix(in srgb, var(--signal) 13%, transparent), transparent 74%)",
    pattern: "contours",
  },
  planning: {
    primary: "var(--violet)",
    secondary: "var(--signal)",
    washA: "radial-gradient(60% 50% at 16% 14%, color-mix(in srgb, var(--violet) 15%, transparent), transparent 72%)",
    washB: "radial-gradient(55% 46% at 85% 22%, color-mix(in srgb, var(--signal) 12%, transparent), transparent 74%)",
    pattern: "grid",
  },
  spatial: {
    primary: "var(--ink-iris)",
    secondary: "var(--warning)",
    washA: "radial-gradient(62% 52% at 20% 14%, color-mix(in srgb, var(--ink-iris) 14%, transparent), transparent 72%)",
    washB: "radial-gradient(54% 48% at 84% 26%, color-mix(in srgb, var(--warning) 10%, transparent), transparent 74%)",
    pattern: "blueprint",
  },
  decision: {
    primary: "var(--positive)",
    secondary: "var(--violet)",
    washA: "radial-gradient(60% 52% at 15% 12%, color-mix(in srgb, var(--positive) 14%, transparent), transparent 72%)",
    washB: "radial-gradient(56% 48% at 86% 24%, color-mix(in srgb, var(--violet) 12%, transparent), transparent 74%)",
    pattern: "dots",
  },
  learning: {
    primary: "var(--warning)",
    secondary: "var(--violet)",
    washA: "radial-gradient(60% 50% at 18% 14%, color-mix(in srgb, var(--warning) 13%, transparent), transparent 72%)",
    washB: "radial-gradient(56% 48% at 84% 22%, color-mix(in srgb, var(--violet) 12%, transparent), transparent 74%)",
    pattern: "contours",
  },
  health: {
    primary: "var(--positive)",
    secondary: "var(--cyan)",
    washA: "radial-gradient(62% 52% at 16% 12%, color-mix(in srgb, var(--positive) 14%, transparent), transparent 72%)",
    washB: "radial-gradient(56% 48% at 82% 24%, color-mix(in srgb, var(--cyan) 12%, transparent), transparent 74%)",
    pattern: "contours",
  },
  creative: {
    primary: "var(--prism-warm)",
    secondary: "var(--violet)",
    washA: "radial-gradient(62% 52% at 16% 12%, color-mix(in srgb, var(--prism-warm) 14%, transparent), transparent 72%)",
    washB: "radial-gradient(56% 48% at 84% 24%, color-mix(in srgb, var(--violet) 13%, transparent), transparent 74%)",
    pattern: "blueprint",
  },
  general: {
    primary: "var(--ink-data, var(--signal))",
    secondary: "var(--violet)",
    washA: "radial-gradient(60% 50% at 16% 14%, color-mix(in srgb, var(--ink-data, var(--signal)) 13%, transparent), transparent 72%)",
    washB: "radial-gradient(54% 48% at 85% 24%, color-mix(in srgb, var(--violet) 10%, transparent), transparent 74%)",
    pattern: "dots",
  },
};

export function classifyToolTheme(title = "", code = "", scenarioId?: string | null): ToolThemeDomain {
  const id = (scenarioId ?? "").toLowerCase();
  if (/spatial|room|floorplan/.test(id)) return "spatial";
  if (/savings|income|ledger|budget|rent|subscription/.test(id)) return "finance";
  if (/cities|travel|place/.test(id)) return "travel";
  if (/laptop|compare|quote|decision|evidence/.test(id)) return "decision";
  if (/sprint|plan|project|day/.test(id)) return "planning";
  if (/running|health|fitness/.test(id)) return "health";
  if (/review|study|flashcard/.test(id)) return "learning";
  if (/story|film|creative/.test(id)) return "creative";

  if (/\bSpatialBoard\s*\(|\bMarkupBoard\s*\(/.test(code)) return "spatial";
  if (/\bStoryBoard\s*\(|\bStoryShot\s*\(/.test(code)) return "creative";
  if (/\bReviewDeck\s*\(/.test(code)) return "learning";
  if (/\bPlaceBoard\s*\(/.test(code)) return "travel";
  if (/\b(?:MonthlyLedger|BudgetSplit|EnvelopeBoard|QuoteDecision)\s*\(/.test(code)) return "finance";
  if (/\b(?:WeightedMatrix|ComparisonBoard|EvidenceGrid|AssignmentBoard)\s*\(/.test(code)) return "decision";
  if (/\b(?:ProjectPlan|DayPlanner|DayMeasure|TimelineBoard|ChecklistBoard)\s*\(/.test(code)) return "planning";

  const text = `${title} ${id}`.toLowerCase();
  if (/budget|savings|invest|mortgage|rent|loan|salary|expense|tax|revenue|finance|cash|cost|price|dépense|épargne|devis/.test(text)) return "finance";
  if (/trip|travel|flight|hotel|itinerary|city|cities|voyage|vacation|route|map/.test(text)) return "travel";
  if (/floorplan|floor plan|room|studio|layout|blueprint|interior|architecture|salle/.test(text)) return "spatial";
  if (/matrix|compare|decision|versus|\bvs\b|ranking|trade-off|vendor|offer/.test(text)) return "decision";
  if (/flashcard|study|learn|quiz|vocab|course|exam|memory|révision/.test(text)) return "learning";
  if (/run|marathon|workout|fitness|health|sleep|calorie|nutrition|habit|training/.test(text)) return "health";
  if (/storyboard|film|video|script|design|palette|music|story|creative|moodboard/.test(text)) return "creative";
  if (/plan|project|sprint|schedule|timeline|roadmap|checklist|launch|day|week|projet/.test(text)) return "planning";
  return "general";
}

/**
 * Generative domain-tailored ambient backdrop rendered behind open workspaces.
 * Uses bounded aurora washes and subtle architectural micro-grids so foreground
 * cards and text always maintain >= 4.5:1 WCAG AA legibility.
 */
export function ToolThemeBackdrop({ title, code, scenarioId }: ToolThemeBackdropProps) {
  const domain = useMemo(() => classifyToolTheme(title, code, scenarioId), [title, code, scenarioId]);
  const theme = DOMAIN_THEMES[domain];
  const patternId = `forma-ambient-${domain}`;

  return (
    <div
      aria-hidden="true"
      data-testid="tool-theme-backdrop"
      data-domain={domain}
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      <div
        className="absolute inset-0 transition-opacity duration-500"
        style={{ backgroundImage: `${theme.washA}, ${theme.washB}` }}
      />
      <svg
        className="absolute inset-0 h-full w-full opacity-[0.055] dark:opacity-[0.075]"
        style={{
          color: theme.primary,
          maskImage: "radial-gradient(ellipse 85% 75% at 50% 28%, black 15%, transparent 92%)",
          WebkitMaskImage: "radial-gradient(ellipse 85% 75% at 50% 28%, black 15%, transparent 92%)",
        }}
      >
        <defs>
          {theme.pattern === "grid" || theme.pattern === "blueprint" ? (
            <pattern id={patternId} width={theme.pattern === "blueprint" ? 40 : 32} height={theme.pattern === "blueprint" ? 40 : 32} patternUnits="userSpaceOnUse">
              <path
                d={theme.pattern === "blueprint" ? "M 40 0 L 0 0 0 40" : "M 32 0 L 0 0 0 32"}
                fill="none"
                stroke="currentColor"
                strokeWidth="0.75"
              />
              {theme.pattern === "blueprint" && <circle cx="0" cy="0" r="1.4" fill={theme.secondary} />}
            </pattern>
          ) : theme.pattern === "dots" ? (
            <pattern id={patternId} width="24" height="24" patternUnits="userSpaceOnUse">
              <circle cx="1.5" cy="1.5" r="1.1" fill="currentColor" />
            </pattern>
          ) : (
            <pattern id={patternId} width="48" height="48" patternUnits="userSpaceOnUse">
              <path d="M 0 24 Q 12 16 24 24 T 48 24" fill="none" stroke="currentColor" strokeWidth="0.8" />
              <circle cx="24" cy="24" r="1.1" fill={theme.secondary} />
            </pattern>
          )}
        </defs>
        <rect width="100%" height="100%" fill={`url(#${patternId})`} />
      </svg>
    </div>
  );
}
