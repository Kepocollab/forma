/** Types for Trait d’atelier self-drawn accessories (Yeux, Couvre-chefs, Petits outils en main). */
import type { Brows, Eyes, Mouth } from "../traitRig";

export type AccessoryCategory = "eyes" | "head" | "hand";

export type EyeAccessoryId =
  | "glasses-round"
  | "loupe-watchmaker"
  | "glasses-halfmoon"
  | "sunglasses-day"
  | "monocle-chain"
  | "sleep-mask"
  | "architect-visor"
  | "glasses-amber"
  | "eyepatch-pirate"
  | "lashes-princess";

export type HeadAccessoryId =
  | "crown-goal"
  | "cap-focus"
  | "beret-studio"
  | "hat-fedora"
  | "beanie-cozy"
  | "hardhat-build"
  | "visor-ledger"
  | "hat-sun"
  | "tiara-princess"
  | "hat-chef"
  | "hat-pirate"
  | "hat-wizard"
  | "helmet-astro"
  | "hat-cowboy"
  | "headband-ninja"
  | "head-doctor"
  | "ears-cat"
  | "halo-angel"
  | "headphones-dj";

export type HandAccessoryId =
  | "tool-pencil"
  | "tool-coffee"
  | "tool-stopwatch"
  | "tool-compass"
  | "tool-magnifier"
  | "tool-calculator"
  | "tool-flag"
  | "tool-lamp"
  | "wand-magic"
  | "tool-whisk"
  | "tool-stethoscope"
  | "tool-mic";

export type AccessoryId = EyeAccessoryId | HeadAccessoryId | HandAccessoryId;
export type CustomAccessoryId = `custom-${AccessoryCategory}-${string}`;
export type AnyAccessoryId = AccessoryId | CustomAccessoryId;

export type CustomAccessoryMap = Partial<Record<AccessoryCategory, AccessoryDef>>;

export interface AccessoryOutfit {
  eyes: EyeAccessoryId | CustomAccessoryId | null;
  head: HeadAccessoryId | CustomAccessoryId | null;
  hand: HandAccessoryId | CustomAccessoryId | null;
  custom?: CustomAccessoryMap;
}

export interface AccessoryFill {
  tag: "circle" | "path" | "rect";
  attrs: Record<string, string | number>;
  style: string;
}

export interface AccessoryStroke {
  d: string;
  cls: string;
  w: number;
}

export interface AccessoryDef<Id extends AnyAccessoryId = AnyAccessoryId> {
  id: Id;
  cat: AccessoryCategory;
  nameFr: string;
  nameEn: string;
  ink: string;
  wrapClass: string;
  lookAt: { dx: number; dy: number };
  settleFace: { eyes: Eyes; mouth: Mouth; brows: Brows; wink?: boolean };
  fills: readonly AccessoryFill[];
  strokes: readonly AccessoryStroke[];
  extras: string;
}

export type PresetAccessoryDef = AccessoryDef<AccessoryId>;

export type AccessoryAction =
  | { kind: "equip"; items: readonly AccessoryId[]; selfChosen: boolean; clearOthers?: boolean; reason?: string }
  | { kind: "remove"; categories: readonly AccessoryCategory[] }
  | { kind: "swap"; category: AccessoryCategory; item: AccessoryId }
  | { kind: "custom"; defs: readonly AccessoryDef[]; clearOthers?: boolean; label?: string }
  | { kind: "custom_style"; subject: string };
