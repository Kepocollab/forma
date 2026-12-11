import { useCallback, useRef, type MouseEvent, type PointerEvent } from "react";

export type WaveTone = "signal" | "positive" | "warm";

function nowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

export function emitOpticalWave(
  host: HTMLElement | null,
  options?: { clientX?: number; clientY?: number; holdMs?: number; tone?: WaveTone },
): void {
  if (typeof window === "undefined" || !host || typeof document === "undefined") return;
  if (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const container = host.closest?.<HTMLElement>(".forma-wave-host, .forma-wave-row") ?? host;
  const rect = container.getBoundingClientRect();
  const { clientX, clientY } = options ?? {};
  const hasPointerOrigin =
    typeof clientX === "number" &&
    Number.isFinite(clientX) &&
    typeof clientY === "number" &&
    Number.isFinite(clientY) &&
    (clientX !== 0 || clientY !== 0);
  const x = hasPointerOrigin ? clientX - rect.left : rect.width / 2;
  const y = hasPointerOrigin ? clientY - rect.top : rect.height / 2;
  const hold = Math.min(600, Math.max(0, options?.holdMs ?? 0));
  const holdRatio = hold / 600;
  const baseSize = Math.max(16, Math.min(Math.min(rect.width, rect.height) * 0.85, 42));
  const endScale = (2.4 + holdRatio * 0.9).toFixed(2);
  const durationMs = Math.round(420 + holdRatio * 140);
  const wave = document.createElement("span");
  wave.setAttribute("aria-hidden", "true");
  wave.setAttribute("data-testid", "forma-optical-wave");
  wave.setAttribute("data-wave-tone", options?.tone ?? "signal");
  wave.className = "forma-optical-wave";
  wave.style.left = `${x}px`;
  wave.style.top = `${y}px`;
  wave.style.width = `${baseSize}px`;
  wave.style.height = `${baseSize}px`;
  wave.style.setProperty("--wave-scale", endScale);
  wave.style.setProperty("--wave-dur", `${durationMs}ms`);
  let removed = false;
  let timer = 0;
  const remove = (): void => {
    if (removed) return;
    removed = true;
    window.clearTimeout(timer);
    wave.removeEventListener("animationend", remove);
    wave.remove();
  };
  wave.addEventListener("animationend", remove);
  container.appendChild(wave);
  timer = window.setTimeout(remove, durationMs + 140);
}

export function useOpticalWave(tone: WaveTone = "signal"): {
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  trigger: (event: MouseEvent<HTMLElement> | HTMLElement | null, overrideTone?: WaveTone) => void;
} {
  const downRef = useRef<{ at: number; x: number; y: number } | null>(null);
  const onPointerDown = useCallback((event: PointerEvent<HTMLElement>): void => {
    downRef.current = { at: nowMs(), x: event.clientX, y: event.clientY };
  }, []);
  const trigger = useCallback(
    (eventOrEl: MouseEvent<HTMLElement> | HTMLElement | null, overrideTone?: WaveTone): void => {
      const rawDown = downRef.current;
      const down = rawDown && nowMs() - rawDown.at <= 1500 ? rawDown : null;
      downRef.current = null;
      const holdMs = down ? Math.max(0, nowMs() - down.at) : 0;
      let host: HTMLElement | null = null;
      let clientX: number | undefined;
      let clientY: number | undefined;
      if (eventOrEl !== null) {
        if (typeof HTMLElement !== "undefined" && eventOrEl instanceof HTMLElement) {
          host = eventOrEl;
          clientX = down?.x;
          clientY = down?.y;
        } else if ("currentTarget" in eventOrEl) {
          host = eventOrEl.currentTarget;
          const useEventCoords =
            Number.isFinite(eventOrEl.clientX) &&
            Number.isFinite(eventOrEl.clientY) &&
            (eventOrEl.clientX !== 0 || eventOrEl.clientY !== 0);
          clientX = useEventCoords ? eventOrEl.clientX : (down?.x ?? eventOrEl.clientX);
          clientY = useEventCoords ? eventOrEl.clientY : (down?.y ?? eventOrEl.clientY);
        }
      }
      emitOpticalWave(host, { clientX, clientY, holdMs, tone: overrideTone ?? tone });
    },
    [tone],
  );
  return { onPointerDown, trigger };
}
