/** Static SVG geometry, engraved strokes & radial ray definitions for TungStage (600x375). */

export interface TungRaySpec {
  readonly d: string;
  readonly cls: string;
  readonly sw: string;
  readonly op: string;
}

export interface TungStrokeSpec {
  readonly id: string;
  readonly a: number;
  readonly b: number;
}

export const TUNG_RAYS: readonly TungRaySpec[] = Array.from({ length: 24 }, (_, i) => {
  const angle = (i / 24) * Math.PI * 2 + (i % 2 ? 0.04 : -0.02);
  const r0 = 120 + (i % 3) * 14;
  const r1 = 232 + (i % 4) * 26;
  return {
    d: `M ${(300 + Math.cos(angle) * r0).toFixed(1)} ${(166 + Math.sin(angle) * r0).toFixed(1)} L ${(300 + Math.cos(angle) * r1).toFixed(1)} ${(166 + Math.sin(angle) * r1).toFixed(1)}`,
    cls: i % 4 === 0 ? "tm-amber" : i % 6 === 0 ? "tm-steel" : "tm-ink",
    sw: i % 3 === 0 ? "2.0" : "1.3",
    op: i % 3 === 0 ? "0.52" : "0.24",
  };
});

/** Ordered live pen-draw windows (0.86 -> 1.32s) & reverse-erase order on return. */
export const TUNG_DRAW_STROKES: readonly TungStrokeSpec[] = [
  { id: "rimTop", a: 0.86, b: 1.00 },
  { id: "rimRing1", a: 0.91, b: 1.03 },
  { id: "rimRing2", a: 0.94, b: 1.05 },
  { id: "rimBot", a: 0.95, b: 1.07 },
  { id: "slitOut", a: 0.98, b: 1.11 },
  { id: "slitBev", a: 1.04, b: 1.13 },
  { id: "grainL1", a: 1.00, b: 1.13 },
  { id: "grainR1", a: 1.02, b: 1.15 },
  { id: "grainL2", a: 1.06, b: 1.17 },
  { id: "grainR2", a: 1.07, b: 1.18 },
  { id: "grainKnot", a: 1.10, b: 1.19 },
  { id: "sBrowL", a: 1.00, b: 1.10 },
  { id: "sBrowR", a: 1.01, b: 1.11 },
  { id: "sNose", a: 1.03, b: 1.14 },
  { id: "sNostril", a: 1.10, b: 1.16 },
  { id: "sMouthLine", a: 1.06, b: 1.16 },
  { id: "sMouthLip", a: 1.11, b: 1.18 },
  { id: "legLS", a: 1.08, b: 1.21 },
  { id: "legLH", a: 1.16, b: 1.23 },
  { id: "legRS", a: 1.10, b: 1.23 },
  { id: "legRH", a: 1.18, b: 1.25 },
  { id: "armLS", a: 1.12, b: 1.24 },
  { id: "handLS", a: 1.19, b: 1.27 },
  { id: "armLH", a: 1.21, b: 1.27 },
  { id: "armRS", a: 1.14, b: 1.25 },
  { id: "armRH", a: 1.21, b: 1.27 },
  { id: "batOut", a: 1.17, b: 1.30 },
  { id: "batGrain", a: 1.23, b: 1.31 },
  { id: "batHatch", a: 1.25, b: 1.32 },
  { id: "batGrip", a: 1.26, b: 1.32 },
  { id: "handRS", a: 1.25, b: 1.33 },
];

export const TUNG_FILL_IDS: readonly string[] = [
  "topRimFill", "slitFill", "shadeL", "shadeR", "shadeRimUnder", "shadeBase", "woodHi",
];

export const TUNG_LIMB_FILL_IDS: readonly string[] = [
  "legLFill", "footLFill", "legRFill", "footRFill",
  "armLFill", "handLFill", "armRFill", "batFill", "batShade", "handRFill",
];

export const TUNG_SPARK_SLOTS: readonly number[] = Array.from({ length: 18 }, (_, i) => i);

export const TUNG_WOOD_SHADE = {
  shadeL: "M 20 -44 C 18 14, 18 68, 20 111 L 33 115 C 31 68, 31 14, 33 -40 Z",
  shadeR: "M 80 -44 C 82 14, 82 68, 80 111 L 71 114 C 73 68, 73 14, 71 -40 Z",
  shadeRimUnder: "M 21 -42 Q 50 -29 79 -42 L 79 -35 Q 50 -23 21 -35 Z",
  shadeBase: "M 21 102 Q 50 115 79 102 L 78 112 Q 50 122 22 112 Z",
  woodHi: "M 38 -34 C 37 16, 37 64, 38 103 L 44 104 C 43 64, 43 16, 44 -33 Z",
  topRimFill: "M 20 -46 C 28 -60, 72 -60, 80 -46 C 72 -32, 28 -32, 20 -46 Z",
  slit: "M 46 63 C 46 58, 54 58, 54 63 L 54 98 C 54 103, 46 103, 46 98 Z",
} as const;

export const TUNG_LIMB_PATHS = {
  legLFill: "M 30 115 L 41 116 C 40 134, 39 149, 39 162 L 29 162 C 28 149, 29 134, 30 115 Z",
  footLFill: "M 39 160 C 40 166, 39 171, 33 172 L 13 172 C 8 172, 7 166, 13 163 C 19 160, 24 160, 29 159 Z",
  legLS: "M 30 115 C 29 134, 28 149, 29 160 L 13 163 C 7 166, 8 172, 13 172 L 33 172 C 39 171, 40 166, 39 160 C 39 147, 40 134, 41 116",
  legRFill: "M 59 116 L 70 115 C 71 134, 72 149, 71 162 L 61 162 C 61 149, 60 134, 59 116 Z",
  footRFill: "M 61 160 C 60 166, 61 171, 67 172 L 87 172 C 92 172, 93 166, 87 163 C 81 160, 76 160, 71 159 Z",
  legRS: "M 70 115 C 71 134, 72 149, 71 160 L 87 163 C 93 166, 92 172, 87 172 L 67 172 C 61 171, 60 166, 61 160 C 61 147, 60 134, 59 116",
  armLFill: "M 22 35 C 9 40, -1 52, -4 68 C -6 78, -5 86, -2 92 L 7 90 C 6 82, 6 74, 8 66 C 10 56, 15 49, 23 47 Z",
  handLFill: "M -4 90 C -8 94, -8 103, -2 105 C 5 107, 11 102, 10 95 C 9 90, 5 88, -4 90 Z",
  armLS: "M 22 35 C 9 40, -1 52, -4 68 C -6 78, -5 86, -2 91 M 7 89 C 6 82, 6 74, 8 66 C 10 56, 15 49, 23 47",
  handLS: "M -4 90 C -8 94, -8 103, -2 105 C 5 107, 11 102, 10 95 C 9 90, 4 88, -4 90 Z M -2 96 q 4 1 6 -1 M -1 100 q 4 1 6 -1",
  armRFill: "M 78 35 C 92 38, 104 46, 113 58 L 105 66 C 97 56, 89 50, 77 48 Z",
  armRS: "M 78 35 C 92 38, 104 46, 113 58 M 105 66 C 97 56, 89 50, 77 48",
  batBody: "M 102 78 C 101 81, 109 83, 111 79 L 113 73 L 116 54 C 122 30, 134 -4, 135 -22 C 135 -34, 121 -37, 116 -26 C 110 -10, 108 24, 107 52 L 104 73 Z",
  batShade: "M 126 -31 C 132 -30, 135 -25, 135 -20 C 134 -4, 122 30, 116 54 L 112 53 C 117 28, 126 -4, 126 -31 Z",
  handRFill: "M 102 58 C 105 54, 115 55, 117 61 C 118 67, 113 72, 105 71 C 101 70, 100 62, 102 58 Z",
  handRS: "M 102 58 C 105 54, 115 55, 117 61 C 118 67, 113 72, 105 71 C 101 70, 100 62, 102 58 Z M 104 61 q 6 -1 11 1 M 104 65 q 6 -1 11 1 M 105 69 q 5 -1 9 0",
} as const;
