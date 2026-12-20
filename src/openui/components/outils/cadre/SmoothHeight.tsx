/* Conteneur anti-saccade 100 % GPU : zéro reflow synchrone, zéro transition height. */
import { useEffect, useLayoutEffect, useRef, type CSSProperties, type JSX, type ReactNode } from "react";
import { EASE, prefersReduced } from "./outilKit";

export interface SmoothHeightProps {
  readonly children: ReactNode;
  readonly className?: string;
  readonly durationMs?: number;
  /** Optional key whose change applies a subtle GPU optical settle. */
  readonly swapKey?: string | number;
  /** Optional collapse flag using compositor-friendly CSS Grid 0fr <-> 1fr (defaults to true). */
  readonly open?: boolean;
}

export function SmoothHeight({
  children,
  className,
  durationMs = 280,
  swapKey,
  open,
}: SmoothHeightProps): JSX.Element {
  const innerRef = useRef<HTMLDivElement | null>(null);
  const animRef = useRef<Animation | null>(null);
  const prevSwapRef = useRef<string | number | undefined>(swapKey);

  useEffect(() => () => {
    animRef.current?.cancel();
    animRef.current = null;
  }, []);

  useLayoutEffect(() => {
    const changed = prevSwapRef.current !== swapKey;
    prevSwapRef.current = swapKey;
    const inner = innerRef.current;
    if (!changed || swapKey === undefined || !inner || prefersReduced() || typeof inner.animate !== "function") return;
    animRef.current?.cancel();
    const dur = Math.max(140, Math.min(260, durationMs));
    animRef.current = inner.animate(
      [
        { opacity: 0.44, transform: "translate3d(0, 4px, 0)" },
        { opacity: 1, transform: "translate3d(0, 0, 0)" },
      ],
      { duration: dur, easing: EASE.settle },
    );
  }, [swapKey, durationMs]);

  const collapsible = typeof open === "boolean";
  const isOpen = open ?? true;
  const reduced = prefersReduced();

  const outerStyle: CSSProperties = collapsible
    ? {
        boxSizing: "border-box",
        display: "grid",
        gridTemplateRows: isOpen ? "1fr" : "0fr",
        opacity: isOpen ? 1 : 0,
        transition: reduced
          ? "none"
          : `grid-template-rows ${durationMs}ms var(--ease-settle, ${EASE.settle}), opacity ${Math.min(200, durationMs)}ms var(--ease-tactile, ${EASE.tactile})`,
      }
    : { boxSizing: "border-box" };

  const innerStyle: CSSProperties = collapsible
    ? { boxSizing: "border-box", minHeight: 0, overflow: "hidden" }
    : { boxSizing: "border-box", display: "flow-root" };

  return (
    <div
      className={className}
      style={outerStyle}
      aria-hidden={collapsible && !isOpen ? true : undefined}
      inert={collapsible && !isOpen ? true : undefined}
    >
      <div ref={innerRef} style={innerStyle}>{children}</div>
    </div>
  );
}
