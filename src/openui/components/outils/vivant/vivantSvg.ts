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
  [19, 63],
  [13, 74],
  [17, 83],
  [56, 59],
  [66, 68],
  [40, 57],
].map(([x = 40, y = 60]) => `M${x} ${y + 5}C${x - 6} ${y} ${x - 5} ${y - 6} ${x} ${y - 4}C${x + 5} ${y - 6} ${x + 6} ${y} ${x} ${y + 5}Z`);

export const PLANT_GEOMETRY: Readonly<Record<PlantKind, PlantGeometry>> = {
  monstera: {
    stems: ["M40 71C39 58 32 50 26 43M40 71C42 54 48 44 55 37M40 71V32"],
    leaves: [
      "M26 43C20 43 13 40 10 34L17 31L9 28C9 22 12 18 16 16L19 23L21 15C26 14 31 18 32 24L25 27L32 30C32 37 30 42 26 43Z",
      "M55 37C62 37 69 34 71 27L63 25L71 21C70 15 66 11 61 10L59 18L56 10C51 11 47 16 47 22L54 24L47 28C48 33 51 37 55 37Z",
      "M40 32C34 31 29 27 28 21L35 20L28 16C29 10 34 6 40 5C46 6 51 10 52 16L45 20L52 21C51 27 46 31 40 32Z",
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
    stems: ["M38 71C30 58 18 60 14 70C12 76 14 82 18 85M44 71C50 58 62 58 66 68"],
    leaves: POTHOS_LEAVES,
  },
};
