import type { AccessoryDef } from "./types";

/** 8 Headwear accessories anchored on .trait-head-layer (crown y ≈ 7..15). */
export const HEAD_ACCESSORIES: readonly AccessoryDef[] = [
  {
    id: "crown-goal", cat: "head", nameFr: "couronne d’objectif", nameEn: "goal crown",
    ink: "var(--ink-amber)", wrapClass: "acc-group", lookAt: { dx: 0, dy: -0.75 },
    settleFace: { eyes: "happy", mouth: "grin", brows: "none" },
    fills: [{ tag: "path", attrs: { d: "M30 11 l-4 -20 l13 9 l11 -15 l11 15 l13 -9 l-4 20 q-20 4 -40 0 z" }, style: "fill:var(--surface)" }],
    strokes: [
      { d: "M30 11 q20 4 40 0", cls: "trait-amber", w: 2.9 },
      { d: "M30 11 l-4 -20 l13 9 l11 -15 l11 15 l13 -9 l-4 20", cls: "trait-amber", w: 2.9 },
    ],
    extras: `<circle class="trait-amber-fill" cx="26" cy="-11" r="2.2" /><circle class="trait-amber-fill" cx="50" cy="-17.5" r="2.5" /><circle class="trait-amber-fill" cx="74" cy="-11" r="2.2" /><path class="trait-amber da-crown-spark" d="M18 -14 l-4 -4 M20 -20 l-1 -5" stroke-width="2" /><path class="trait-amber da-crown-spark da-crown-spark-2" d="M82 -14 l4 -4 M80 -20 l1 -5" stroke-width="2" />`,
  },
  {
    id: "cap-focus", cat: "head", nameFr: "casquette de sprint", nameEn: "sprint cap",
    ink: "var(--ink-steel)", wrapClass: "acc-group", lookAt: { dx: 0.3, dy: -0.65 },
    settleFace: { eyes: "neutral", mouth: "smirk", brows: "focus" },
    fills: [{ tag: "path", attrs: { d: "M22 14 c3 -17 15 -25 28 -25 c14 0 25 8 27 24 c-16 3 -39 3 -55 1 z" }, style: "fill:var(--surface)" }],
    strokes: [
      { d: "M22 14 c3 -17 15 -25 28 -25 c14 0 25 8 27 24", cls: "trait-steel", w: 2.9 },
      { d: "M22 14 q28 4 55 -1 c11 -1 18 1 20 5 c-10 3 -22 3 -34 1", cls: "trait-steel", w: 2.9 },
      { d: "M48 -11 q-1 12 -3 24", cls: "trait-steel", w: 1.8 },
    ],
    extras: `<circle class="trait-steel" cx="50" cy="-12.5" r="2.2" stroke-width="2.2" />`,
  },
  {
    id: "beret-studio", cat: "head", nameFr: "béret d’atelier", nameEn: "studio beret",
    ink: "var(--ink-sienna)", wrapClass: "acc-group da-beret-sway", lookAt: { dx: -0.35, dy: -0.7 },
    settleFace: { eyes: "neutral", mouth: "tongue", brows: "none" },
    fills: [{ tag: "path", attrs: { d: "M24 14 c-11 -6 -10 -20 6 -24 c16 -4 41 -2 48 9 c4 6 -1 12 -8 13 c-14 3 -33 4 -46 2 z" }, style: "fill:var(--surface)" }],
    strokes: [
      { d: "M24 14 c-11 -6 -10 -20 6 -24 c16 -4 41 -2 48 9 c4 6 -1 12 -8 13", cls: "trait-sienna", w: 2.9 },
      { d: "M24 14 q23 4 46 -2", cls: "trait-sienna", w: 2.8 },
      { d: "M46 -11 q2 -6 6 -7", cls: "trait-sienna", w: 2.6 },
    ],
    extras: "",
  },
  {
    id: "hat-fedora", cat: "head", nameFr: "chapeau feutre", nameEn: "felt fedora hat",
    ink: "var(--fg)", wrapClass: "acc-group da-fedora-tip", lookAt: { dx: 0, dy: -0.75 },
    settleFace: { eyes: "neutral", mouth: "smile", brows: "none", wink: true },
    fills: [{ tag: "path", attrs: { d: "M27 11 l5 -23 q9 4 18 0 q9 4 18 0 l5 23 q-23 4 -46 0 z" }, style: "fill:var(--surface)" }],
    strokes: [
      { d: "M15 11 q35 8 70 0", cls: "trait-ink", w: 3.0 },
      { d: "M27 11 l5 -23 q9 4 18 0 q9 4 18 0 l5 23", cls: "trait-ink", w: 2.8 },
      { d: "M28.5 5 q21.5 4 43 0", cls: "trait-steel", w: 3.2 },
    ],
    extras: "",
  },
  {
    id: "beanie-cozy", cat: "head", nameFr: "bonnet à pompon", nameEn: "cozy knit beanie",
    ink: "var(--ink-sienna)", wrapClass: "acc-group", lookAt: { dx: 0, dy: -0.8 },
    settleFace: { eyes: "happy", mouth: "smile", brows: "none" },
    fills: [{ tag: "path", attrs: { d: "M23 15 c2 -20 13 -31 27 -31 c14 0 25 11 27 31 q-27 4 -54 0 z" }, style: "fill:var(--surface)" }],
    strokes: [
      { d: "M23 15 c2 -20 13 -31 27 -31 c14 0 25 11 27 31", cls: "trait-sienna", w: 2.8 },
      { d: "M21 15 q29 5 58 0 l-1 -7 q-28 4 -56 0 z", cls: "trait-sienna", w: 2.7 },
      { d: "M38 11 v6 M50 12 v6 M62 11 v6", cls: "trait-sienna", w: 2.0 },
    ],
    extras: `<g class="da-pom-sway"><circle class="trait-fill trait-sienna" cx="50" cy="-20" r="5.2" stroke-width="2.6" /></g>`,
  },
  {
    id: "hardhat-build", cat: "head", nameFr: "casque de chantier", nameEn: "builder hard hat",
    ink: "var(--ink-amber)", wrapClass: "acc-group", lookAt: { dx: 0, dy: -0.7 },
    settleFace: { eyes: "neutral", mouth: "flat", brows: "focus" },
    fills: [{ tag: "path", attrs: { d: "M21 13 c1 -19 13 -29 29 -29 c16 0 28 10 29 29 q-29 4 -58 0 z" }, style: "fill:var(--surface)" }],
    strokes: [
      { d: "M21 13 c1 -19 13 -29 29 -29 c16 0 28 10 29 29", cls: "trait-amber", w: 3.0 },
      { d: "M16 13 q34 5 68 0", cls: "trait-amber", w: 3.2 },
      { d: "M44 -15 v26 M56 -15 v26", cls: "trait-amber", w: 2.1 },
    ],
    extras: `<path class="trait-ink" d="M44 -15 q6 -3 12 0" stroke-width="2.4" />`,
  },
  {
    id: "visor-ledger", cat: "head", nameFr: "visière de comptable", nameEn: "accountant visor",
    ink: "var(--ink-forest)", wrapClass: "acc-group", lookAt: { dx: 0, dy: -0.55 },
    settleFace: { eyes: "neutral", mouth: "hmm", brows: "focus" },
    fills: [{ tag: "path", attrs: { d: "M20 15 q30 -7 60 0 l-7 11 q-23 -5 -46 0 z" }, style: "fill:var(--lens-forest)" }],
    strokes: [
      { d: "M22 14 q28 -6 56 0", cls: "trait-ink", w: 3.0 },
      { d: "M20 15 q30 -7 60 0 l-7 11 q-23 -5 -46 0 z", cls: "trait-forest", w: 2.7 },
    ],
    extras: `<path class="trait-forest da-glint" d="M32 19 q12 -2.5 22 -1" stroke-width="1.8" />`,
  },
  {
    id: "hat-sun", cat: "head", nameFr: "chapeau de voyage", nameEn: "sun hat",
    ink: "var(--ink-sienna)", wrapClass: "acc-group da-sunhat-sway", lookAt: { dx: 0, dy: -0.75 },
    settleFace: { eyes: "happy", mouth: "smile", brows: "none" },
    fills: [{ tag: "path", attrs: { d: "M29 11 c2 -14 10 -21 21 -21 c11 0 19 7 21 21 q-21 4 -42 0 z" }, style: "fill:var(--surface)" }],
    strokes: [
      { d: "M10 13 q20 -6 40 0 t40 -2", cls: "trait-amber", w: 2.9 },
      { d: "M29 11 c2 -14 10 -21 21 -21 c11 0 19 7 21 21", cls: "trait-amber", w: 2.7 },
      { d: "M29.5 6 q20.5 4 41 0", cls: "trait-sienna", w: 3.0 },
    ],
    extras: `<path class="trait-sienna" d="M69 6 l7 5 M68 8 l5 7" stroke-width="2" />`,
  },
];
