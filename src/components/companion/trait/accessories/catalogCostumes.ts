import type { AccessoryDef } from "./types";

/** Hand-drawn costume & profession headwear anchored on .trait-head-layer (body circle cx=50 cy=50 r=43). */
export const COSTUME_HEAD_ACCESSORIES: readonly AccessoryDef[] = [
  {
    id: "tiara-princess", cat: "head", nameFr: "diadème de princesse", nameEn: "princess tiara",
    ink: "var(--ink-amber)", wrapClass: "acc-group", lookAt: { dx: 0, dy: -0.78 },
    settleFace: { eyes: "happy", mouth: "grin", brows: "none", wink: true },
    fills: [
      { tag: "path", attrs: { d: "M26 12 q10 -15 24 -29 q14 14 24 29 q-24 5 -48 0 z" }, style: "fill:var(--lens-amber)" },
      { tag: "path", attrs: { d: "M50 -10 l4.2 5.2 l-4.2 5.2 l-4.2 -5.2 z" }, style: "fill:var(--ink-coral)" },
    ],
    strokes: [
      { d: "M24 12 q26 5 52 0", cls: "trait-amber", w: 2.8 },
      { d: "M26 12 c2 -11 7 -17 12 -14 c4 -10 8 -16 12 -18 c4 2 8 8 12 18 c5 -3 10 3 12 14", cls: "trait-amber", w: 2.7 },
      { d: "M34 11 c4 -7 9 -9 16 -9 c7 0 12 2 16 9", cls: "trait-amber", w: 1.9 },
      { d: "M24 13 c-10 8 -13 21 -9 34", cls: "trait-coral", w: 1.9 },
      { d: "M76 13 c10 8 13 21 9 34", cls: "trait-coral", w: 1.9 },
    ],
    extras: `<circle class="trait-amber-fill" cx="50" cy="-21.5" r="2.6" /><circle class="trait-coral-fill" cx="37" cy="-5" r="2.1" /><circle class="trait-coral-fill" cx="63" cy="-5" r="2.1" /><path class="trait-amber da-crown-spark" d="M18 -12 l-4 -4 M21 -18 l-1 -5" stroke-width="1.9" /><path class="trait-amber da-crown-spark da-crown-spark-2" d="M82 -12 l4 -4 M79 -18 l1 -5" stroke-width="1.9" />`,
  },
  {
    id: "hat-chef", cat: "head", nameFr: "toque de chef", nameEn: "chef toque",
    ink: "var(--fg)", wrapClass: "acc-group da-beret-sway", lookAt: { dx: 0, dy: -0.8 },
    settleFace: { eyes: "happy", mouth: "smile", brows: "none" },
    fills: [
      { tag: "path", attrs: { d: "M27 12 v-11 c-9 -4 -9 -17 2 -20 c3 -10 15 -14 21 -9 c6 -5 18 -1 21 9 c11 3 11 16 2 20 v11 q-23 4 -46 0 z" }, style: "fill:var(--surface)" },
    ],
    strokes: [
      { d: "M27 12 q23 4 46 0", cls: "trait-ink", w: 2.8 },
      { d: "M27 12 v-11 c-9 -4 -9 -17 2 -20 c3 -10 15 -14 21 -9 c6 -5 18 -1 21 9 c11 3 11 16 2 20 v11", cls: "trait-ink", w: 2.7 },
      { d: "M27 2 q23 3.5 46 0", cls: "trait-ink", w: 2.1 },
      { d: "M40 -14 q-1 8 0 14 M50 -16 v16 M60 -14 q1 8 0 14", cls: "trait-steel", w: 1.7 },
    ],
    extras: "",
  },
  {
    id: "hat-pirate", cat: "head", nameFr: "tricorne de pirate", nameEn: "pirate tricorn hat",
    ink: "var(--fg)", wrapClass: "acc-group", lookAt: { dx: 0.15, dy: -0.7 },
    settleFace: { eyes: "neutral", mouth: "smirk", brows: "focus" },
    fills: [
      { tag: "path", attrs: { d: "M12 13 c5 -15 13 -24 23 -23 q15 6 30 0 c10 -1 18 8 23 23 q-38 7 -76 0 z" }, style: "fill:var(--lens-dark)" },
    ],
    strokes: [
      { d: "M12 13 q38 7 76 0", cls: "trait-amber", w: 2.9 },
      { d: "M12 13 c5 -15 13 -24 23 -23 q15 6 30 0 c10 -1 18 8 23 23", cls: "trait-ink", w: 2.9 },
      { d: "M46 -3 a4 4 0 1 0 8 0 a4 4 0 1 0 -8 0", cls: "trait-amber", w: 2.0 },
      { d: "M42 5 l16 -5 M42 0 l16 5", cls: "trait-amber", w: 1.9 },
    ],
    extras: `<path class="trait-coral da-flag-wave" d="M76 -6 c10 -10 18 -8 22 -2 c-6 3 -12 5 -18 4" stroke-width="2.3" />`,
  },
  {
    id: "hat-wizard", cat: "head", nameFr: "chapeau de sorcier", nameEn: "wizard hat",
    ink: "var(--ink-steel)", wrapClass: "acc-group", lookAt: { dx: 0.1, dy: -0.82 },
    settleFace: { eyes: "wide", mouth: "grin", brows: "raise" },
    fills: [
      { tag: "path", attrs: { d: "M26 12 c4 -17 13 -31 30 -44 c0 12 10 25 18 44 q-24 5 -48 0 z" }, style: "fill:var(--surface)" },
    ],
    strokes: [
      { d: "M11 13 q39 8 78 0", cls: "trait-steel", w: 3.0 },
      { d: "M26 12 c4 -17 13 -31 30 -44 c0 12 10 25 18 44", cls: "trait-steel", w: 2.8 },
      { d: "M28 6 q22 4.5 44 0", cls: "trait-amber", w: 3.0 },
    ],
    extras: `<path class="trait-amber da-crown-spark" d="M49 -14 l1.6 4.2 l4.2 1.6 l-4.2 1.6 l-1.6 4.2 l-1.6 -4.2 l-4.2 -1.6 l4.2 -1.6 z" stroke-width="1.6" />`,
  },
  {
    id: "helmet-astro", cat: "head", nameFr: "casque d’astronaute", nameEn: "astronaut helmet",
    ink: "var(--ink-steel)", wrapClass: "acc-group", lookAt: { dx: 0, dy: -0.25 },
    settleFace: { eyes: "wide", mouth: "o", brows: "raise" },
    fills: [
      { tag: "circle", attrs: { cx: 50, cy: 48, r: 51 }, style: "fill:var(--lens-steel)" },
    ],
    strokes: [
      { d: "M-1 48 a51 51 0 1 0 102 0 a51 51 0 1 0 -102 0", cls: "trait-steel", w: 2.7 },
      { d: "M16 86 q34 11 68 0", cls: "trait-amber", w: 3.2 },
      { d: "M82 6 l9 -14", cls: "trait-ink", w: 2.4 },
    ],
    extras: `<circle class="trait-amber-fill" cx="92" cy="-9.5" r="3.2" /><path class="trait-steel da-glint" d="M18 22 q10 -14 26 -18" stroke-width="2.3" />`,
  },
  {
    id: "hat-cowboy", cat: "head", nameFr: "chapeau de cowboy", nameEn: "cowboy hat",
    ink: "var(--ink-sienna)", wrapClass: "acc-group da-fedora-tip", lookAt: { dx: 0, dy: -0.72 },
    settleFace: { eyes: "neutral", mouth: "smirk", brows: "none", wink: true },
    fills: [
      { tag: "path", attrs: { d: "M26 12 l5 -22 q9 5 19 0 q10 5 19 0 l5 22 q-24 5 -48 0 z" }, style: "fill:var(--surface)" },
    ],
    strokes: [
      { d: "M8 7 c8 9 23 10 42 7 c19 3 34 2 42 -7", cls: "trait-sienna", w: 3.1 },
      { d: "M26 12 l5 -22 q9 5 19 0 q10 5 19 0 l5 22", cls: "trait-sienna", w: 2.8 },
      { d: "M27 6 q23 4.5 46 0", cls: "trait-amber", w: 3.1 },
    ],
    extras: `<rect class="trait-amber" x="45.5" y="4.5" width="9" height="6" rx="1.5" stroke-width="2" fill="var(--surface)" />`,
  },
  {
    id: "headband-ninja", cat: "head", nameFr: "bandeau ninja", nameEn: "ninja headband",
    ink: "var(--fg)", wrapClass: "acc-group", lookAt: { dx: 0.2, dy: -0.4 },
    settleFace: { eyes: "neutral", mouth: "flat", brows: "focus" },
    fills: [
      { tag: "path", attrs: { d: "M15 22 q35 6 70 0 l-1 8 q-34 6 -68 0 z" }, style: "fill:var(--lens-dark)" },
      { tag: "rect", attrs: { x: 37, y: 21.5, width: 26, height: 9.5, rx: 2 }, style: "fill:var(--surface)" },
    ],
    strokes: [
      { d: "M15 22 q35 6 70 0 l-1 8 q-34 6 -68 0 z", cls: "trait-ink", w: 2.4 },
      { d: "M37 21.5 h26 v9.5 h-26 z", cls: "trait-steel", w: 2.2 },
      { d: "M44 26.2 h12 M47 23.8 l6 4.8", cls: "trait-ink", w: 1.8 },
    ],
    extras: `<g class="da-flag-wave"><path class="trait-coral" d="M84 25 q14 -5 24 3" stroke-width="2.6" /><path class="trait-coral" d="M83 29 q12 4 21 12" stroke-width="2.4" /></g>`,
  },
  {
    id: "head-doctor", cat: "head", nameFr: "miroir de médecin", nameEn: "doctor head mirror",
    ink: "var(--ink-steel)", wrapClass: "acc-group", lookAt: { dx: 0, dy: -0.55 },
    settleFace: { eyes: "neutral", mouth: "smile", brows: "none" },
    fills: [
      { tag: "circle", attrs: { cx: 50, cy: 10, r: 10.5 }, style: "fill:var(--surface)" },
    ],
    strokes: [
      { d: "M16 17 q34 -8 68 0", cls: "trait-ink", w: 2.7 },
      { d: "M39.5 10 a10.5 10.5 0 1 0 21 0 a10.5 10.5 0 1 0 -21 0", cls: "trait-steel", w: 2.7 },
      { d: "M47.5 10 a2.5 2.5 0 1 0 5 0 a2.5 2.5 0 1 0 -5 0", cls: "trait-ink", w: 1.9 },
    ],
    extras: `<path class="trait-steel da-glint" d="M44 5 q5 -3 10 -1" stroke-width="1.8" />`,
  },
  {
    id: "ears-cat", cat: "head", nameFr: "oreilles de chat", nameEn: "cat ears",
    ink: "var(--fg)", wrapClass: "acc-group da-beret-sway", lookAt: { dx: 0, dy: -0.65 },
    settleFace: { eyes: "happy", mouth: "smile", brows: "none", wink: true },
    fills: [
      { tag: "path", attrs: { d: "M18 22 l-4 -27 l22 14 z" }, style: "fill:var(--surface)" },
      { tag: "path", attrs: { d: "M82 22 l4 -27 l-22 14 z" }, style: "fill:var(--surface)" },
    ],
    strokes: [
      { d: "M18 22 l-4 -27 l22 14", cls: "trait-ink", w: 2.9 },
      { d: "M82 22 l4 -27 l-22 14", cls: "trait-ink", w: 2.9 },
      { d: "M20 15 l-2 -14 l12 8", cls: "trait-coral", w: 2.1 },
      { d: "M80 15 l2 -14 l-12 8", cls: "trait-coral", w: 2.1 },
    ],
    extras: "",
  },
  {
    id: "halo-angel", cat: "head", nameFr: "auréole d’ange", nameEn: "angel halo",
    ink: "var(--ink-amber)", wrapClass: "acc-group da-halo-float", lookAt: { dx: 0, dy: -0.8 },
    settleFace: { eyes: "happy", mouth: "smile", brows: "none" },
    fills: [],
    strokes: [
      { d: "M27 -13 a23 6.5 0 1 0 46 0 a23 6.5 0 1 0 -46 0", cls: "trait-amber", w: 3.1 },
    ],
    extras: `<path class="trait-amber da-crown-spark" d="M18 -17 l-4 -3 M82 -17 l4 -3" stroke-width="1.9" />`,
  },
  {
    id: "headphones-dj", cat: "head", nameFr: "casque audio DJ", nameEn: "DJ headphones",
    ink: "var(--fg)", wrapClass: "acc-group", lookAt: { dx: 0.1, dy: -0.2 },
    settleFace: { eyes: "happy", mouth: "grin", brows: "none" },
    fills: [
      { tag: "rect", attrs: { x: 0, y: 34, width: 11, height: 26, rx: 5 }, style: "fill:var(--surface)" },
      { tag: "rect", attrs: { x: 89, y: 34, width: 11, height: 26, rx: 5 }, style: "fill:var(--surface)" },
    ],
    strokes: [
      { d: "M6 39 c0 -31 20 -46 44 -46 c24 0 44 15 44 46", cls: "trait-ink", w: 3.1 },
      { d: "M5 34 h1 a5 5 0 0 1 5 5 v16 a5 5 0 0 1 -5 5 h-1 a5 5 0 0 1 -5 -5 v-16 a5 5 0 0 1 5 -5 z", cls: "trait-ink", w: 2.6 },
      { d: "M94 34 h1 a5 5 0 0 1 5 5 v16 a5 5 0 0 1 -5 5 h-1 a5 5 0 0 1 -5 -5 v-16 a5 5 0 0 1 5 -5 z", cls: "trait-ink", w: 2.6 },
      { d: "M3 42 v10 M97 42 v10", cls: "trait-amber", w: 2.4 },
    ],
    extras: "",
  },
];

/** Hand-drawn costume eye pieces anchored on .trait-eyes-layer. */
export const COSTUME_EYE_ACCESSORIES: readonly AccessoryDef[] = [
  {
    id: "eyepatch-pirate", cat: "eyes", nameFr: "cache-œil de pirate", nameEn: "pirate eyepatch",
    ink: "var(--fg)", wrapClass: "acc-group", lookAt: { dx: -0.2, dy: 0 },
    settleFace: { eyes: "neutral", mouth: "smirk", brows: "focus" },
    fills: [
      { tag: "path", attrs: { d: "M50 38 h18 v7.5 a9 8.5 0 0 1 -18 0 z" }, style: "fill:var(--lens-dark)" },
    ],
    strokes: [
      { d: "M16 27 L85 48", cls: "trait-ink", w: 2.3 },
      { d: "M50 38 h18 v7.5 a9 8.5 0 0 1 -18 0 z", cls: "trait-ink", w: 2.7 },
    ],
    extras: "",
  },
  {
    id: "lashes-princess", cat: "eyes", nameFr: "cils étoilés", nameEn: "sparkle lashes",
    ink: "var(--ink-coral)", wrapClass: "acc-group", lookAt: { dx: 0, dy: -0.05 },
    settleFace: { eyes: "happy", mouth: "smile", brows: "none", wink: true },
    fills: [
      { tag: "circle", attrs: { cx: 31, cy: 55, r: 3.4 }, style: "fill:var(--ink-coral);opacity:0.26" },
      { tag: "circle", attrs: { cx: 69, cy: 55, r: 3.4 }, style: "fill:var(--ink-coral);opacity:0.26" },
    ],
    strokes: [
      { d: "M36 41 q-4 -3 -6 -6 M34 45 q-5 -1 -7 -3", cls: "trait-ink", w: 2.1 },
      { d: "M64 41 q4 -3 6 -6 M66 45 q5 -1 7 -3", cls: "trait-ink", w: 2.1 },
    ],
    extras: `<circle class="trait-amber-fill da-crown-spark" cx="27" cy="36" r="1.6" /><circle class="trait-amber-fill da-crown-spark da-crown-spark-2" cx="73" cy="36" r="1.6" />`,
  },
];

/** Hand-drawn costume handheld tools anchored on .trait-hand-layer. */
export const COSTUME_HAND_ACCESSORIES: readonly AccessoryDef[] = [
  {
    id: "wand-magic", cat: "hand", nameFr: "baguette magique", nameEn: "magic wand",
    ink: "var(--ink-amber)", wrapClass: "acc-group da-pencil-scrib", lookAt: { dx: 0.75, dy: -0.1 },
    settleFace: { eyes: "happy", mouth: "grin", brows: "none" },
    fills: [
      { tag: "path", attrs: { d: "M119 20 l2.5 6.5 l6.8 0.4 l-5.3 4.2 l1.8 6.6 l-5.8 -3.8 l-5.8 3.8 l1.8 -6.6 l-5.3 -4.2 l6.8 -0.4 z" }, style: "fill:var(--lens-amber)" },
      { tag: "circle", attrs: { cx: 103, cy: 61, r: 4.8 }, style: "fill:var(--surface)" },
    ],
    strokes: [
      { d: "M99 69 l18 -34", cls: "trait-ink", w: 2.6 },
      { d: "M119 20 l2.5 6.5 l6.8 0.4 l-5.3 4.2 l1.8 6.6 l-5.8 -3.8 l-5.8 3.8 l1.8 -6.6 l-5.3 -4.2 l6.8 -0.4 z", cls: "trait-amber", w: 2.3 },
      { d: "M98.2 61 a4.8 4.8 0 1 0 9.6 0 a4.8 4.8 0 1 0 -9.6 0", cls: "trait-ink", w: 2.5 },
    ],
    extras: `<path class="trait-coral da-crown-spark" d="M131 24 l4 -3 M132 33 l5 1" stroke-width="1.9" />`,
  },
  {
    id: "tool-whisk", cat: "hand", nameFr: "fouet de cuisine", nameEn: "chef whisk",
    ink: "var(--ink-steel)", wrapClass: "acc-group da-pencil-scrib", lookAt: { dx: 0.7, dy: 0 },
    settleFace: { eyes: "happy", mouth: "smile", brows: "none" },
    fills: [{ tag: "circle", attrs: { cx: 103, cy: 62, r: 4.6 }, style: "fill:var(--surface)" }],
    strokes: [
      { d: "M101 69 l8 -20", cls: "trait-ink", w: 3.0 },
      { d: "M109 49 c-9 -12 -2 -25 6 -23 c8 2 10 15 -6 23", cls: "trait-steel", w: 2.2 },
      { d: "M109 49 c-3 -13 4 -24 9 -21 c5 3 2 16 -9 21", cls: "trait-steel", w: 1.9 },
      { d: "M98.4 62 a4.6 4.6 0 1 0 9.2 0 a4.6 4.6 0 1 0 -9.2 0", cls: "trait-ink", w: 2.5 },
    ],
    extras: "",
  },
  {
    id: "tool-stethoscope", cat: "hand", nameFr: "stéthoscope", nameEn: "stethoscope",
    ink: "var(--ink-coral)", wrapClass: "acc-group", lookAt: { dx: 0.72, dy: 0.1 },
    settleFace: { eyes: "neutral", mouth: "smile", brows: "none" },
    fills: [
      { tag: "circle", attrs: { cx: 115, cy: 48, r: 7.5 }, style: "fill:var(--surface)" },
      { tag: "circle", attrs: { cx: 101, cy: 63, r: 4.5 }, style: "fill:var(--surface)" },
    ],
    strokes: [
      { d: "M103 34 c-4 14 2 24 8 24 c6 0 6 -6 4 -10", cls: "trait-ink", w: 2.4 },
      { d: "M107.5 48 a7.5 7.5 0 1 0 15 0 a7.5 7.5 0 1 0 -15 0", cls: "trait-steel", w: 2.6 },
      { d: "M115 44 v8 M111 48 h8", cls: "trait-coral", w: 2.2 },
      { d: "M96.5 63 a4.5 4.5 0 1 0 9 0 a4.5 4.5 0 1 0 -9 0", cls: "trait-ink", w: 2.5 },
    ],
    extras: "",
  },
  {
    id: "tool-mic", cat: "hand", nameFr: "micro de scène", nameEn: "stage microphone",
    ink: "var(--ink-amber)", wrapClass: "acc-group da-pencil-scrib", lookAt: { dx: 0.75, dy: -0.05 },
    settleFace: { eyes: "happy", mouth: "grin", brows: "none" },
    fills: [
      { tag: "circle", attrs: { cx: 117, cy: 36, r: 8.5 }, style: "fill:var(--surface)" },
      { tag: "circle", attrs: { cx: 103, cy: 62, r: 4.6 }, style: "fill:var(--surface)" },
    ],
    strokes: [
      { d: "M101 69 l12 -25", cls: "trait-ink", w: 3.0 },
      { d: "M108.5 36 a8.5 8.5 0 1 0 17 0 a8.5 8.5 0 1 0 -17 0", cls: "trait-ink", w: 2.5 },
      { d: "M110 34 l14 4", cls: "trait-amber", w: 2.2 },
      { d: "M98.4 62 a4.6 4.6 0 1 0 9.2 0 a4.6 4.6 0 1 0 -9.2 0", cls: "trait-ink", w: 2.5 },
    ],
    extras: `<path class="trait-amber da-crown-spark" d="M130 28 v-9 l7 -2 v8" stroke-width="2" />`,
  },
];
