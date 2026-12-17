/* Famille Argent — les 5 outils OpenUI (encre Bleu de Prusse). */
import { BillSplit } from "./BillSplit";
import { SavingsJar } from "./SavingsJar";
import { SubDial } from "./SubDial";
import { UnitPriceScale } from "./UnitPriceScale";
import { WeeklyEnvelopes } from "./WeeklyEnvelopes";

export { WeeklyEnvelopes, BillSplit, SubDial, SavingsJar, UnitPriceScale };
export * from "./argentLogic";

export const ARGENT_COMPONENTS = [
  WeeklyEnvelopes,
  BillSplit,
  SubDial,
  SavingsJar,
  UnitPriceScale,
] as const;
