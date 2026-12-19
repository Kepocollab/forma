import { useEffect, useState, type CSSProperties, type JSX } from "react";
import { ProviderBrandIcon } from "@/components/studio/AiBrandIcons";

export interface ApiKeyOnboardingProps {
  visible: boolean;
  lang: "fr" | "en";
  onOpenConnect: () => void;
}

type OnboardingPhase = "closed" | "opening" | "open" | "closing";

interface ArchMark {
  id: "openai" | "deepseek" | "anthropic" | "gemini";
  dx: number;
  dy: number;
  rotIn: string;
  delay: string;
  floatDur: string;
  floatDelay: string;
}

const ARCH_MARKS: readonly ArchMark[] = [
  { id: "openai", dx: -70, dy: -51, rotIn: "-10deg", delay: "0ms", floatDur: "4.6s", floatDelay: "0s" },
  { id: "deepseek", dx: -27, dy: -82, rotIn: "-4deg", delay: "55ms", floatDur: "5.2s", floatDelay: "-1.2s" },
  { id: "anthropic", dx: 27, dy: -82, rotIn: "4deg", delay: "110ms", floatDur: "4.9s", floatDelay: "-2.3s" },
  { id: "gemini", dx: 70, dy: -51, rotIn: "10deg", delay: "165ms", floatDur: "5.4s", floatDelay: "-0.7s" },
];

const OPEN_SETTLE_MS = 660;
const CLOSE_MS = 210;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Bare non-interactive brand arch above Trait + single text-only API-key CTA below. */
export function ApiKeyOnboarding({
  visible,
  lang,
  onOpenConnect,
}: ApiKeyOnboardingProps): JSX.Element | null {
  const fr = lang === "fr";
  const [phase, setPhase] = useState<OnboardingPhase>(() => (visible ? "open" : "closed"));

  useEffect(() => {
    const calm = prefersReducedMotion();
    if (visible) {
      if (calm) {
        setPhase("open");
        return;
      }
      setPhase((prev) => (prev === "open" ? "open" : "opening"));
      const timer = window.setTimeout(() => setPhase("open"), OPEN_SETTLE_MS);
      return () => window.clearTimeout(timer);
    }
    setPhase((prev) => (prev === "closed" ? "closed" : calm ? "closed" : "closing"));
    if (calm) return;
    const timer = window.setTimeout(() => setPhase("closed"), CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [visible]);

  const visualPhase: OnboardingPhase = visible && phase === "closed" ? "opening" : phase;
  if (!visible && phase === "closed") return null;

  return (
    <>
      <div
        className="forma-api-arch"
        data-testid="forma-api-arch"
        data-phase={visualPhase}
        aria-hidden="true"
      >
        {ARCH_MARKS.map((mark) => {
          const style = {
            "--dx": `${mark.dx}px`,
            "--dy": `${mark.dy}px`,
            "--rot-in": mark.rotIn,
            "--delay": mark.delay,
            "--float-dur": mark.floatDur,
            "--float-delay": mark.floatDelay,
          } as CSSProperties;
          return (
            <div key={mark.id} className="forma-api-slot" style={style}>
              <div className="forma-api-mark">
                <ProviderBrandIcon id={mark.id} size={26} />
              </div>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        className="forma-api-cta"
        data-testid="forma-api-connect"
        data-phase={visualPhase}
        inert={visualPhase === "closing" || visualPhase === "closed" ? true : undefined}
        onClick={onOpenConnect}
      >
        {fr ? "Connecter la clé API" : "Connect API key"}
      </button>
    </>
  );
}
