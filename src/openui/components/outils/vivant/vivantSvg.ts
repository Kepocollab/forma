/* Tracés SVG botaniques et géométrie du verre / de la goutte pour les outils Vivant. */
import type { PlantKind } from "./vivantLogic";

export const GLASS_PATH = "M14 8L27 178Q28 186 36 186H94Q102 186 103 178L116 8";

export const WAVE_PATH = (() => {
  let d = "M-130 0";
  for (let i = 0; i < 12; i += 1) d += "q16.25 -5 32.5 0t32.5 0";
  return `${d}V40H-130Z`;
})();

export const DROP_PATH = "M6 1C6 1 1 7.5 1 10.5A5 5 0 0 0 11 10.5C11 7.5 6 1 6 1Z";

export const POT_BODY_PATH = "M23 76H57L53 103Q53 106 50 106H30Q27 106 27 103Z";
export const POT_RIM_PATH = "M20 71H60V77H20Z";

export interface PlantGeometry {
  readonly stems: readonly string[];
  readonly leaves: readonly string[];
}

const BASIL_LEAVES: readonly string[] = [60, 50, 40, 31].flatMap((y, i) => [
  `M40 ${y}C${33 - i} ${y - 2} ${29 - i} ${y - 9} ${34 - i} ${y - 11}C${38} ${y - 11} 40 ${y - 5} 40 ${y}Z`,
  `M40 ${y}C${47 + i} ${y - 2} ${51 + i} ${y - 9} ${46 + i} ${y - 11}C${42} ${y - 11} 40 ${y - 5} 40 ${y}Z`,
]);

const POTHOS_LEAVES: readonly string[] = [
  [17, 66],
  [13, 82],
  [17, 96],
  [55, 60],
  [65, 68],
  [40, 58],
].map(([x = 40, y = 60]) => `M${x} ${y + 5}C${x - 6} ${y} ${x - 5} ${y - 6} ${x} ${y - 4}C${x + 5} ${y - 6} ${x + 6} ${y} ${x} ${y + 5}Z`);

export const PLANT_GEOMETRY: Readonly<Record<PlantKind, PlantGeometry>> = {
  monstera: {
    stems: ["M40 71C40 58 31 50 24 40M40 71C41 54 49 44 57 34M40 71V30"],
    leaves: [
      "M24 40C13 40 8 29 14 22C20 15 30 20 30 30C30 35 28 39 24 40ZM18 28L24 33M15 34L23 37",
      "M57 34C67 34 73 24 68 17C62 10 51 14 51 24C51 30 53 33 57 34ZM62 20L57 27M67 26L59 31",
      "M40 30C33 28 31 18 36 13C39 10 44 10 46 14C49 20 46 28 40 30Z",
    ],
  },
  basil: {
    stems: ["M40 71V26"],
    leaves: BASIL_LEAVES,
  },
  cactus: {
    stems: ["M40 26V68M37 34l-2 -1M43 42l2 -1M37 52l-2 -1M43 60l2 -1"],
    leaves: [
      "M34 71V30Q34 22 40 22Q46 22 46 30V71Z",
      "M34 52H29Q25 52 25 48V40Q25 37 28 37Q31 37 31 40V46H34Z",
      "M46 46H51Q55 46 55 42V34Q55 31 52 31Q49 31 49 34V40H46Z",
    ],
  },
  pothos: {
    stems: ["M38 71C30 60 18 62 14 74C11 84 14 94 19 101M44 71C50 58 62 58 66 70"],
    leaves: POTHOS_LEAVES,
  },
};
