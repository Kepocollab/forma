import { useLayoutEffect, useRef, type RefObject } from "react";

const prefersReduced = (): boolean => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

export function useSmoothDrawerHeight(ref: RefObject<HTMLDivElement | null>, depKey: string): void {
  const prevH = useRef<number | null>(null);
  const animRef = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const nextH = el.scrollHeight, fromH = prevH.current;
    prevH.current = nextH;
    if (fromH === null || Math.abs(fromH - nextH) < 2 || prefersReduced() || typeof el.animate !== "function") return;
    animRef.current?.cancel();
    animRef.current = el.animate([{ height: `${fromH}px` }, { height: `${nextH}px` }], { duration: 240, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
  }, [ref, depKey]);
}

export function GoogleGIcon() {
  return (
    <svg width={15} height={15} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.45a5.51 5.51 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.87-3c-1.07.72-2.45 1.15-4.08 1.15-3.14 0-5.8-2.12-6.75-4.97H1.25v3.1A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.25 14.27a7.2 7.2 0 0 1 0-4.54v-3.1H1.25a12 12 0 0 0 0 10.74l4-3.1z" />
      <path fill="#EA4335" d="M12 4.76c1.76 0 3.35.61 4.6 1.8l3.44-3.44C17.95 1.19 15.23 0 12 0A12 12 0 0 0 1.25 6.63l4 3.1C6.2 6.88 8.86 4.76 12 4.76z" />
    </svg>
  );
}
