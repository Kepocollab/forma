/* Géométries botaniques spécifiques (Ficus et Pothos) extraites de PlantWatering. */
export const FICUS_RE = /ficus|caoutchouc|rubber|fig/i;

export const FICUS_GEO = {
  stems: ["M40 71C40 58 39.6 46 40.2 34C40.4 29 40.2 25 40 22"],
  leaves: [
    "M39 61C31 64 20 60 14 51C22 46 33 49 39 61Z",
    "M41 56C49 59 60 55 66 46C58 41 47 44 41 56Z",
    "M39 46C30 47 21 43 17 34C26 30 35 34 39 46Z",
    "M41 41C50 42 59 38 63 29C54 25 45 29 41 41Z",
    "M39 31C32 30 26 24 25 16C33 15 39 21 39 31Z",
    "M41 27C48 25 53 18 51 8C44 10 39 17 41 27Z",
  ],
  veins: [
    "M38 60C30 58 22 55 16 52",
    "M42 55C50 53 58 50 64 47",
    "M38 45C31 42 24 39 19 35",
    "M42 40C49 37 56 34 61 30",
    "M38 30C34 26 30 22 26 18",
    "M41.5 25.5C44.5 20 47.5 15 50 10",
  ],
} as const;

export const POTHOS_GEO = {
  stems: ["M38 71C29 57 16 59 11 69C8 75 9 81 12 85M44 71C50 58 63 58 67 68"],
  leaves: ([[18, 61], [11, 71], [12, 82], [56, 59], [67, 68], [40, 57]] as const).map(
    ([x, y]) => `M${x} ${y + 5}C${x - 6} ${y} ${x - 5} ${y - 6} ${x} ${y - 4}C${x + 5} ${y - 6} ${x + 6} ${y} ${x} ${y + 5}Z`,
  ),
} as const;
