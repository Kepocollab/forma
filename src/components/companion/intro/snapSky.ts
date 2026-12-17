import { startSky } from "@/components/studio/aurora/auroraCurve";
import { isDarkTheme } from "@/components/studio/rgbBackdropPalette";
import { RELEASE_MS, WAVE_MS, waveRadius } from "./introClock";

/**
 * In dark mode the snap's shockwave opens the Aurora night sky: the RGB
 * lattice behind the wall lights up in ribbon colours along the ring, then
 * turns into twinkling stars with shooting stars, exactly like the theme switch.
 */
export function startSnapSky(x: number, y: number, reach: number, now: number): void {
  if (!isDarkTheme() || typeof window === "undefined") return;
  const tau = Math.PI * 2;
  startSky({
    w: window.innerWidth, h: window.innerHeight, ox: x, toDark: true,
    phases: [Math.random() * tau, Math.random() * tau, Math.random() * tau],
    born: now,
    ring: { x, y, radius: (t) => waveRadius(t, reach), startMs: RELEASE_MS, endMs: RELEASE_MS + WAVE_MS },
  });
}
