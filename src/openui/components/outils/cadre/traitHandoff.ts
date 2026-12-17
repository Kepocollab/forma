/** Seamless handoff helpers between DesktopCompanion and drawing actors (0px teleport, outfit preserved). */
import { buildAccessoryMarkup } from "@/components/companion/trait/accessories/catalog";
import { getTraitOutfit, resolveOutfitDef } from "@/components/companion/trait/accessories/traitOutfitStore";
import { readZoomStep, ZOOM_STEPS } from "@/components/companion/trait/avatarZoom";

export interface CompanionSpot {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

/** Measures the live DesktopCompanion orb center & zoom before hiding it for a draw pass. */
export function readCompanionSpot(): CompanionSpot | null {
  if (typeof document === "undefined") return null;
  const body = document.querySelector<HTMLElement>('[data-testid="desktop-companion-orb"] .trait-body');
  const r = body?.getBoundingClientRect();
  if (!r || r.width < 1 || r.height < 1) return null;
  const zoom = ZOOM_STEPS[readZoomStep()] ?? 1;
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, zoom };
}

/** Hydrates the currently worn Trait outfit onto a drawing actor's `.trait-stage` synchronously (0 flicker). */
export function hydrateActorOutfit(root: HTMLElement | null): void {
  const stage = root?.querySelector<HTMLElement>(".trait-stage");
  if (!stage) return;
  const outfit = getTraitOutfit();
  for (const cat of ["eyes", "head", "hand"] as const) {
    const slot = stage.querySelector<SVGGElement>(`.trait-slot-${cat}`);
    if (!slot) continue;
    const def = resolveOutfitDef(outfit, cat);
    if (!def) {
      slot.innerHTML = "";
      if (cat === "eyes") delete stage.dataset.eyeAcc;
      continue;
    }
    slot.innerHTML = buildAccessoryMarkup(def, false);
    if (cat === "eyes") stage.dataset.eyeAcc = def.id;
  }
}
