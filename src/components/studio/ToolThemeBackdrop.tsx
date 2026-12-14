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

type AtelierTexture = "grid" | "dots" | "blueprint";

const TEXTURES: Record<ToolThemeDomain, AtelierTexture> = {
  finance: "dots",
  travel: "dots",
  planning: "grid",
  spatial: "blueprint",
  decision: "dots",
  learning: "dots",
  health: "dots",
  creative: "blueprint",
  general: "grid",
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
 * Warm Atelier drafting paper behind open workspaces: one ink wash and one
 * calibrated hairline register, both drawn from `--fg` so vellum light and
 * charcoal dark stay warm and hueless. Bounded to <= 4% opacity: the stage
 * reads as paper, never as light, and foreground contrast never moves.
 */
export function ToolThemeBackdrop({ title, code, scenarioId }: ToolThemeBackdropProps) {
  const domain = useMemo(() => classifyToolTheme(title, code, scenarioId), [title, code, scenarioId]);
  const texture = TEXTURES[domain];
  const step = texture === "blueprint" ? 40 : texture === "grid" ? 32 : 24;
  const patternId = `forma-atelier-${domain}`;

  return (
    <div
      aria-hidden="true"
      data-testid="tool-theme-backdrop"
      data-domain={domain}
      data-texture={texture}
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      <div
        className="absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(78% 52% at 50% 0%, color-mix(in srgb, var(--fg) 3.6%, transparent), transparent 82%)",
        }}
      />
      <svg
        className="absolute inset-0 h-full w-full text-[var(--fg)] opacity-[0.028] dark:opacity-[0.045]"
        style={{
          maskImage: "radial-gradient(ellipse 88% 78% at 50% 24%, black 10%, transparent 90%)",
          WebkitMaskImage: "radial-gradient(ellipse 88% 78% at 50% 24%, black 10%, transparent 90%)",
        }}
      >
        <defs>
          {texture === "dots" ? (
            <pattern id={patternId} width={step} height={step} patternUnits="userSpaceOnUse">
              <circle cx="1.2" cy="1.2" r="0.85" fill="currentColor" />
            </pattern>
          ) : (
            <pattern id={patternId} width={step} height={step} patternUnits="userSpaceOnUse">
              <path d={`M ${step} 0 L 0 0 0 ${step}`} fill="none" stroke="currentColor" strokeWidth="0.7" />
              {texture === "blueprint" ? <path d={`M ${step - 3} 0 L ${step} 0 0 3`} fill="none" stroke="currentColor" strokeWidth="0.7" /> : null}
            </pattern>
          )}
        </defs>
        <rect width="100%" height="100%" fill={`url(#${patternId})`} />
      </svg>
    </div>
  );
}
