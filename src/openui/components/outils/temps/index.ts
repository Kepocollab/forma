/* Famille Temps (encre ambre) — exports des 5 composants OpenUI et logique testable. */
import { CountdownBlock } from "./CountdownBlock";
import { KitchenTimer } from "./KitchenTimer";
import { LeaveWhen } from "./LeaveWhen";
import { MorningRoutine } from "./MorningRoutine";
import { SleepCycles } from "./SleepCycles";

export { CountdownBlock, KitchenTimer, LeaveWhen, MorningRoutine, SleepCycles };
export * from "./tempsLogic";
export * from "./timerState";

export const TEMPS_COMPONENTS = [
  KitchenTimer,
  MorningRoutine,
  LeaveWhen,
  SleepCycles,
  CountdownBlock,
] as const;
