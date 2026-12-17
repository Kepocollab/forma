/** The avatar's resting size, chosen from the right-click menu and kept across visits. */
export const ZOOM_STEPS = [0.7, 0.85, 1, 1.2, 1.45] as const;
export const AVATAR_ZOOM_EVENT = "forma:avatar-zoom";
const KEY = "forma-avatar-zoom";

export function readZoomStep(): number {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return 2;
    const n = Number(raw);
    return Number.isInteger(n) && n >= 0 && n < ZOOM_STEPS.length ? n : 2;
  } catch { return 2; }
}

export function readZoom(): number { return ZOOM_STEPS[readZoomStep()] ?? 1; }

/** Proportional scale for prompt bubbles so shrinking/growing Trait scales its bubble smoothly. */
export function bubbleScaleForZoom(zoom: number): number {
  return Math.max(0.76, Math.min(1.18, 0.32 + zoom * 0.68));
}

export function applyAvatarZoomVar(zoom: number): void {
  if (typeof document === "undefined") return;
  document.documentElement.style.setProperty("--trait-zoom", String(zoom));
  document.documentElement.style.setProperty("--bubble-zoom", bubbleScaleForZoom(zoom).toFixed(3));
}

export function saveZoomStep(step: number): void {
  const z = ZOOM_STEPS[step] ?? 1;
  applyAvatarZoomVar(z);
  try { localStorage.setItem(KEY, String(step)); } catch { /* private mode: this visit only */ }
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<number>(AVATAR_ZOOM_EVENT, { detail: z }));
}
