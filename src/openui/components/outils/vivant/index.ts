/* Famille Vivant (encre forest) — 5 outils OpenUI dessinés par Trait. */
import "@/styles/outils-vivant.css";
import { FridgeMagnets } from "./FridgeMagnets";
import { HabitGrid } from "./HabitGrid";
import { PillBox } from "./PillBox";
import { PlantWatering } from "./PlantWatering";
import { WaterGlass } from "./WaterGlass";

export { PillBox, WaterGlass, HabitGrid, PlantWatering, FridgeMagnets };

export const VIVANT_COMPONENTS = [
  PillBox,
  WaterGlass,
  HabitGrid,
  PlantWatering,
  FridgeMagnets,
] as const;

export * from "./vivantLogic";
export * from "./vivantClipboard";
