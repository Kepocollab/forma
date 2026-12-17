/* Public exports for the 5 Maison OpenUI tools (terra ink). */
export { ShoppingList } from "./ShoppingList";
export { WeeklyMenu } from "./WeeklyMenu";
export { RecipeCard } from "./RecipeCard";
export { ChoreWheel } from "./ChoreWheel";
export { LoanTags } from "./LoanTags";
export * from "./maisonLogic";

import { ChoreWheel } from "./ChoreWheel";
import { LoanTags } from "./LoanTags";
import { RecipeCard } from "./RecipeCard";
import { ShoppingList } from "./ShoppingList";
import { WeeklyMenu } from "./WeeklyMenu";

export const MAISON_COMPONENTS = [
  ShoppingList,
  WeeklyMenu,
  RecipeCard,
  ChoreWheel,
  LoanTags,
] as const;
