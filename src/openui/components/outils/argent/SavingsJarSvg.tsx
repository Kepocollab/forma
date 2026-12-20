/* Utilitaires SVG & amortissement rAF exponentiel pour SavingsJar (0 géométrie SVG synchrone, 0 % CPU au repos). */
import { useCallback, useEffect, useRef, type CSSProperties, type JSX, type RefObject } from "react";
import { jarFillY } from "./argentLogic";
import { loadLastToolState } from "../cadre/outilBudgetStore";
import { isDefaultArgentProps } from "./argentParsers";
import { EASE, anim, prefersReduced } from "../cadre/outilKit";

export const JAR_PATH =
  "M50 30V40C50 47 26 50 22 64V170Q22 190 42 190H108Q128 190 128 170V64C124 50 100 47 100 40V30";

export function readStoredTargetOverride(toolId: string, fieldValue: unknown, propsSig: string): number | null {
  if (typeof fieldValue === "string" && fieldValue.trim().startsWith("{")) return null;
  if (!isDefaultArgentProps(toolId, propsSig)) return null;
  const stored = loadLastToolState<{ readonly sig?: string }>(toolId);
  if (!stored?.sig) return null;
  try {
    const parsed = JSON.parse(stored.sig) as { target?: unknown };
    return typeof parsed.target === "number" && parsed.target >= 10 ? parsed.target : null;
  } catch {
    return null;
  }
}

export function dropJarCoin(
  svg: SVGSVGElement | null,
  coinsDrop: SVGGElement | null,
  uid: string,
  targetSaved: number,
  target: number,
  delay = 0,
): void {
  if (prefersReduced() || !svg || !coinsDrop || typeof document === "undefined") return;
  const src = svg.querySelector<SVGGElement>(`#jr-coin-${uid}`);
  if (!src) return;
  const coin = src.cloneNode(true) as SVGGElement;
  coin.removeAttribute("id");
  coin.setAttribute("class", "jr-coin-fall");
  coinsDrop.append(coin);
  const n = coinsDrop.childElementCount;
  const lx = 75 + Math.sin(n * 2.3) * 6.5;
  const ly = jarFillY(targetSaved, target) - 6.4;
  const spin = ((n % 3) - 1) * 14;
  const a = anim(
    coin,
    [
      { transform: "translate(75px,31px) rotate(-14deg) scale(.9)", opacity: 0, easing: EASE.fall },
      { transform: "translate(75px,39px) rotate(8deg) scale(1)", opacity: 1, offset: 0.12, easing: EASE.fall },
      { transform: `translate(${lx.toFixed(1)}px,${ly.toFixed(1)}px) rotate(${spin}deg) scale(1,.93)`, opacity: 1, offset: 0.68, easing: EASE.settle },
      { transform: `translate(${lx.toFixed(1)}px,${(ly - 4.2).toFixed(1)}px) rotate(${spin - 4}deg) scale(1.03,1)`, opacity: 1, offset: 0.8, easing: EASE.fall },
      { transform: `translate(${lx.toFixed(1)}px,${ly.toFixed(1)}px) rotate(${spin}deg) scale(1,.95)`, opacity: 1, offset: 0.9, easing: EASE.settle },
      { transform: `translate(${lx.toFixed(1)}px,${(ly + 1).toFixed(1)}px) rotate(${spin}deg) scale(.92,.86)`, opacity: 0 },
    ],
    { duration: 620, delay, fill: "both" },
  );
  if (a) a.onfinish = () => coin.remove();
  else coin.remove();
}

export interface JarFillRafHandle {
  readonly initialStyle: CSSProperties;
  readonly snapTo: (y: number) => void;
  readonly animateTo: (y: number) => void;
}

/** Smoothly damps the SVG jar fill level via rAF exponential decay (factor = 1 - Math.exp(-dt * 18), stops < 0.1px). */
export function useJarFillRaf(fillRef: RefObject<SVGGElement | null>, targetY: number): JarFillRafHandle {
  const initialStyleRef = useRef<CSSProperties>({ transform: `translateY(${targetY.toFixed(1)}px)` });
  const currentYRef = useRef<number>(targetY);
  const goalYRef = useRef<number>(targetY);
  const rafRef = useRef<number>(0);

  const stopRaf = useCallback(() => {
    if (rafRef.current && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
  }, []);

  const writeY = useCallback((y: number) => {
    currentYRef.current = y;
    const el = fillRef.current;
    if (el) el.style.transform = `translateY(${y.toFixed(2)}px)`;
  }, [fillRef]);

  const animateTo = useCallback((nextGoal: number) => {
    goalYRef.current = nextGoal;
    if (prefersReduced() || typeof requestAnimationFrame !== "function") {
      stopRaf();
      writeY(nextGoal);
      return;
    }
    if (Math.abs(nextGoal - currentYRef.current) < 0.1) {
      stopRaf();
      writeY(nextGoal);
      return;
    }
    if (rafRef.current) return;
    let lastTs = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      const factor = 1 - Math.exp(-dt * 18);
      const cur = currentYRef.current;
      const goal = goalYRef.current;
      const next = cur + (goal - cur) * factor;
      if (Math.abs(goal - next) < 0.1) {
        writeY(goal);
        rafRef.current = 0;
        return;
      }
      writeY(next);
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
  }, [stopRaf, writeY]);

  const snapTo = useCallback((y: number) => {
    stopRaf();
    goalYRef.current = y;
    writeY(y);
  }, [stopRaf, writeY]);

  useEffect(() => {
    animateTo(targetY);
  }, [targetY, animateTo]);

  useEffect(() => stopRaf, [stopRaf]);

  return { initialStyle: initialStyleRef.current, snapTo, animateTo };
}

export function JarCoinDef({ uid }: { readonly uid: string }): JSX.Element {
  return (
    <g id={`jr-coin-${uid}`}>
      <ellipse cx="0" cy="5.2" rx="11.2" ry="3.4" fill="#4E3204" opacity=".28" />
      <ellipse cx="0" cy="3.2" rx="11.2" ry="3.9" fill={`url(#jr-ge-${uid})`} />
      <ellipse cx="0" cy="1.7" rx="11.2" ry="3.9" fill={`url(#jr-ge-${uid})`} stroke="#8C5B0E" strokeWidth=".5" />
      <ellipse cx="0" cy="0" rx="11.2" ry="3.9" fill={`url(#jr-gf-${uid})`} stroke="#B57C1E" strokeWidth=".45" />
      <ellipse cx="0" cy="0" rx="8.1" ry="2.55" fill="none" stroke="#8C5B0E" strokeWidth=".65" opacity=".55" />
      <ellipse cx="0" cy="0" rx="5.7" ry="1.55" fill="none" stroke="#FFF7D6" strokeWidth=".55" opacity=".65" />
      <path d="M-7.6-1.5Q-2-3.8 6.6-1.8" fill="none" stroke="#FFF7D6" strokeWidth="1.05" strokeLinecap="round" opacity=".85" />
    </g>
  );
}
