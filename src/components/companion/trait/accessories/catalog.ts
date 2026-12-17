import { EYE_ACCESSORIES } from "./catalogEyes";
import { HAND_ACCESSORIES } from "./catalogHand";
import { HEAD_ACCESSORIES } from "./catalogHead";
import { COSTUME_EYE_ACCESSORIES, COSTUME_HAND_ACCESSORIES, COSTUME_HEAD_ACCESSORIES } from "./catalogCostumes";
import type { AccessoryCategory, AccessoryDef, AccessoryId, AnyAccessoryId, PresetAccessoryDef } from "./types";

export const CORE_ACCESSORIES: readonly PresetAccessoryDef[] = [
  ...EYE_ACCESSORIES,
  ...HEAD_ACCESSORIES,
  ...HAND_ACCESSORIES,
] as readonly PresetAccessoryDef[];

export const ALL_EYE_ACCESSORIES: readonly PresetAccessoryDef[] = [...EYE_ACCESSORIES, ...COSTUME_EYE_ACCESSORIES] as readonly PresetAccessoryDef[];
export const ALL_HEAD_ACCESSORIES: readonly PresetAccessoryDef[] = [...HEAD_ACCESSORIES, ...COSTUME_HEAD_ACCESSORIES] as readonly PresetAccessoryDef[];
export const ALL_HAND_ACCESSORIES: readonly PresetAccessoryDef[] = [...HAND_ACCESSORIES, ...COSTUME_HAND_ACCESSORIES] as readonly PresetAccessoryDef[];

export const ACCESSORIES: readonly PresetAccessoryDef[] = [
  ...ALL_EYE_ACCESSORIES,
  ...ALL_HEAD_ACCESSORIES,
  ...ALL_HAND_ACCESSORIES,
];

export const ACCESSORY_BY_ID: ReadonlyMap<AnyAccessoryId, PresetAccessoryDef> = new Map(
  ACCESSORIES.map((acc) => [acc.id, acc]),
);

export const ACCESSORIES_BY_CAT: Readonly<Record<AccessoryCategory, readonly PresetAccessoryDef[]>> = {
  eyes: ALL_EYE_ACCESSORIES,
  head: ALL_HEAD_ACCESSORIES,
  hand: ALL_HAND_ACCESSORIES,
};

export const ALL_PRESET_ACCESSORY_IDS: readonly AccessoryId[] = ACCESSORIES.map((a) => a.id);

/** Curated tasteful combos Trait can pick when asked to style himself freely. */
export const CURATED_LOOKS: readonly (readonly AccessoryId[])[] = [
  ["glasses-round", "beret-studio", "tool-pencil"],
  ["loupe-watchmaker", "visor-ledger", "tool-calculator"],
  ["sunglasses-day", "crown-goal", "tool-flag"],
  ["glasses-round", "beanie-cozy", "tool-coffee"],
  ["architect-visor", "cap-focus", "tool-stopwatch"],
  ["glasses-amber", "hat-sun", "tool-compass"],
  ["monocle-chain", "hat-fedora", "tool-magnifier"],
  ["glasses-halfmoon", "hardhat-build", "tool-lamp"],
];

/** Builds clean SVG markup for one accessory; `forDrawAnim` initializes strokes at dashoffset=1. */
export function buildAccessoryMarkup(acc: AccessoryDef, forDrawAnim: boolean): string {
  const fillsHtml = acc.fills
    .map((f) => {
      const attrs = Object.entries(f.attrs).map(([k, v]) => `${k}="${v}"`).join(" ");
      const op = forDrawAnim ? "0" : "1";
      return `<${f.tag} class="acc-fill" ${attrs} style="${f.style};opacity:${op}" data-target-style="${f.style}" />`;
    })
    .join("");

  const strokesHtml = acc.strokes
    .map((s, idx) => {
      const dash = forDrawAnim ? `stroke-dasharray="1" stroke-dashoffset="1"` : "";
      return `<path class="acc-stroke ${s.cls}" data-stroke-idx="${idx}" pathLength="1" d="${s.d}" stroke-width="${s.w}" ${dash} />`;
    })
    .join("");

  const extrasOp = forDrawAnim ? `style="opacity:0;transition:opacity 240ms var(--trait-ease)"` : "";
  const extrasHtml = acc.extras ? `<g class="acc-extras" ${extrasOp}>${acc.extras}</g>` : "";

  return `<g class="${acc.wrapClass}" data-acc-id="${acc.id}">${fillsHtml}${strokesHtml}${extrasHtml}</g>`;
}
