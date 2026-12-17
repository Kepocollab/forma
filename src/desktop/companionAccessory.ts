/**
 * Executes a self-drawing accessory or costume command on DesktopCompanion SILENTLY.
 * Trait acts visually with its live drawing nib and expressive settle face — ZERO speech bubble.
 */
import { applyTraitAccessoryAction } from "@/components/companion/trait/accessories/traitOutfitStore";
import type { AccessoryAction } from "@/components/companion/trait/accessories/types";
import type { TraitBase, TraitCueKind } from "@/components/companion/trait/traitCues";

export interface AccessoryRunHooks {
  action: AccessoryAction;
  after: (ms: number, fn: () => void) => void;
  isCurrent: () => boolean;
  setBase: (base: TraitBase) => void;
  fireCue: (kind: TraitCueKind) => void;
}

export function runDesktopAccessoryAction({
  action, after, isCurrent, setBase, fireCue,
}: AccessoryRunHooks): void {
  if (action.kind === "custom_style") return;
  applyTraitAccessoryAction(action);
  const count = action.kind === "equip" ? action.items.length : action.kind === "custom" ? action.defs.length : 1;
  const settleMs = action.kind === "remove" ? 260 : Math.min(1800, 420 + count * 420);
  after(settleMs, () => {
    if (!isCurrent()) return;
    setBase("idle");
    fireCue(action.kind === "remove" ? "wink" : "done");
  });
}
