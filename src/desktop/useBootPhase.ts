/**
 * Boot and shutdown. Launch: the Forma screen burns from the button that was
 * pressed, and the finished desktop shows through the hole as it grows.
 * Exit: the desktop burns away from where the user last clicked.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { attachBurnTarget, igniteBurn } from "./fx/burnDirector";

export type DesktopPhase = "burn" | "ready" | "leaving";

function triggerCentre() {
  const el = document.querySelector<HTMLElement>('[data-testid="desktop-mode-trigger"]');
  const r = el?.getBoundingClientRect();
  if (r && r.width > 0) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  return { x: window.innerWidth - 140, y: 28 };
}

export function useBootPhase(stage: RefObject<HTMLElement | null>, onExit: () => void, burnOrigin?: { x: number; y: number } | null, skipBurn = false) {
  const [phase, setPhase] = useState<DesktopPhase>(skipBurn ? "ready" : "burn");
  const phaseRef = useRef(phase);
  const skipRef = useRef(skipBurn);
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  const originRef = useRef(burnOrigin ?? null);
  const exitRef = useRef(onExit);
  useEffect(() => { exitRef.current = onExit; }, [onExit]);
  useEffect(() => { phaseRef.current = phase; }, [phase]);

  useLayoutEffect(() => {
    if (skipRef.current) {
      phaseRef.current = "ready";
      setPhase("ready");
      return;
    }
    let alive = true;
    const origin = originRef.current ?? triggerCentre();
    // Usually already lit by the trigger's click; otherwise light it here.
    const reveal = igniteBurn("reveal", origin.x, origin.y);
    attachBurnTarget(stage.current);
    void reveal.then(() => {
      if (alive && phaseRef.current === "burn") setPhase("ready");
    });
    return () => {
      alive = false;
      attachBurnTarget(null);
    };
  }, [stage]);

  const notePointer = useCallback((x: number, y: number) => {
    lastPointer.current = { x, y };
  }, []);

  const leave = useCallback(() => {
    if (phaseRef.current !== "ready") return;
    phaseRef.current = "leaving";
    setPhase("leaving");
    const at = lastPointer.current ?? { x: window.innerWidth / 2, y: window.innerHeight - 24 };
    attachBurnTarget(stage.current);
    void igniteBurn("consume", at.x, at.y).then(() => exitRef.current());
  }, [stage]);

  return { phase, leave, notePointer };
}
