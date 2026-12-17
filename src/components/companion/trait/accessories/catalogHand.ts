import type { AccessoryDef } from "./types";

/** 8 Handheld small tools anchored on .trait-hand-layer beside Trait's right flank. */
export const HAND_ACCESSORIES: readonly AccessoryDef[] = [
  {
    id: "tool-pencil", cat: "hand", nameFr: "crayon d’atelier", nameEn: "drafting pencil",
    ink: "var(--ink-amber)", wrapClass: "acc-group da-pencil-scrib", lookAt: { dx: 0.75, dy: 0.1 },
    settleFace: { eyes: "neutral", mouth: "tongue", brows: "focus" },
    fills: [
      { tag: "path", attrs: { d: "M102 64 l16 -30 l6 3 l-16 30 l-7 4 z" }, style: "fill:var(--surface)" },
      { tag: "circle", attrs: { cx: 105, cy: 61, r: 5.2 }, style: "fill:var(--surface)" },
    ],
    strokes: [
      { d: "M102 64 l16 -30 l6 3 l-16 30 l-7 4 z", cls: "trait-ink", w: 2.6 },
      { d: "M115 39 l6 3", cls: "trait-amber", w: 2.6 },
      { d: "M99.8 61 a5.2 5.2 0 1 0 10.4 0 a5.2 5.2 0 1 0 -10.4 0", cls: "trait-ink", w: 2.5 },
    ],
    extras: `<circle class="trait-amber-fill" cx="100.5" cy="70.5" r="2.2" />`,
  },
  {
    id: "tool-coffee", cat: "hand", nameFr: "tasse de café fumante", nameEn: "steaming coffee mug",
    ink: "var(--ink-sienna)", wrapClass: "acc-group", lookAt: { dx: 0.7, dy: 0.15 },
    settleFace: { eyes: "happy", mouth: "smile", brows: "none" },
    fills: [
      { tag: "path", attrs: { d: "M99 52 h18 v14 a6 6 0 0 1 -6 6 h-6 a6 6 0 0 1 -6 -6 z" }, style: "fill:var(--surface)" },
      { tag: "circle", attrs: { cx: 99, cy: 64, r: 4.4 }, style: "fill:var(--surface)" },
    ],
    strokes: [
      { d: "M99 52 h18 v14 a6 6 0 0 1 -6 6 h-6 a6 6 0 0 1 -6 -6 z", cls: "trait-ink", w: 2.6 },
      { d: "M117 55 c6 0 6 10 0 10", cls: "trait-ink", w: 2.5 },
      { d: "M94.6 64 a4.4 4.4 0 1 0 8.8 0 a4.4 4.4 0 1 0 -8.8 0", cls: "trait-ink", w: 2.5 },
    ],
    extras: `<path class="trait-sienna da-steam-1" pathLength="1" d="M104 47 q-3 -4 0 -8 t0 -7" stroke-width="2" /><path class="trait-sienna da-steam-2" pathLength="1" d="M111 46 q3 -4 0 -8 t0 -7" stroke-width="2" />`,
  },
  {
    id: "tool-stopwatch", cat: "hand", nameFr: "chronomètre d’horloger", nameEn: "watchmaker stopwatch",
    ink: "var(--ink-amber)", wrapClass: "acc-group", lookAt: { dx: 0.75, dy: 0.05 },
    settleFace: { eyes: "neutral", mouth: "o", brows: "focus" },
    fills: [
      { tag: "circle", attrs: { cx: 109, cy: 53, r: 12.5 }, style: "fill:var(--surface)" },
      { tag: "circle", attrs: { cx: 99.5, cy: 63.5, r: 4.4 }, style: "fill:var(--surface)" },
    ],
    strokes: [
      { d: "M96.5 53 a12.5 12.5 0 1 0 25 0 a12.5 12.5 0 1 0 -25 0", cls: "trait-ink", w: 2.7 },
      { d: "M105 38 h8 M109 38 v2.5", cls: "trait-ink", w: 2.6 },
      { d: "M118 42 l3 -3", cls: "trait-amber", w: 2.4 },
      { d: "M95.1 63.5 a4.4 4.4 0 1 0 8.8 0 a4.4 4.4 0 1 0 -8.8 0", cls: "trait-ink", w: 2.5 },
    ],
    extras: `<path class="trait-ink" d="M109 43 v2 M109 61 v2 M99 53 h2 M117 53 h2" stroke-width="1.8" /><path class="trait-amber da-watch-hand" d="M109 53 l0 -8.5" stroke-width="2.4" /><circle class="trait-amber-fill" cx="109" cy="53" r="1.8" />`,
  },
  {
    id: "tool-compass", cat: "hand", nameFr: "boussole de carte", nameEn: "pocket compass",
    ink: "var(--ink-sienna)", wrapClass: "acc-group", lookAt: { dx: 0.75, dy: 0.05 },
    settleFace: { eyes: "neutral", mouth: "hmm", brows: "none" },
    fills: [
      { tag: "circle", attrs: { cx: 109, cy: 54, r: 12.5 }, style: "fill:var(--surface)" },
      { tag: "circle", attrs: { cx: 99.5, cy: 64.5, r: 4.4 }, style: "fill:var(--surface)" },
    ],
    strokes: [
      { d: "M96.5 54 a12.5 12.5 0 1 0 25 0 a12.5 12.5 0 1 0 -25 0", cls: "trait-ink", w: 2.7 },
      { d: "M106 39 a3 3 0 1 1 6 0", cls: "trait-ink", w: 2.2 },
      { d: "M95.1 64.5 a4.4 4.4 0 1 0 8.8 0 a4.4 4.4 0 1 0 -8.8 0", cls: "trait-ink", w: 2.5 },
    ],
    extras: `<g class="compass-needle" style="transform-origin:109px 54px"><path class="trait-sienna" d="M109 54 l0 -9" stroke-width="2.8" /><path class="trait-ink" d="M109 54 l0 7" stroke-width="2.2" /><circle class="trait-fill trait-ink" cx="109" cy="54" r="2" stroke-width="1.8" /></g>`,
  },
  {
    id: "tool-magnifier", cat: "hand", nameFr: "loupe à main", nameEn: "magnifying glass",
    ink: "var(--ink-steel)", wrapClass: "acc-group da-mag-scan", lookAt: { dx: 0.75, dy: -0.1 },
    settleFace: { eyes: "wide", mouth: "o", brows: "raise" },
    fills: [
      { tag: "circle", attrs: { cx: 112, cy: 46, r: 11 }, style: "fill:var(--lens-steel)" },
      { tag: "circle", attrs: { cx: 98.5, cy: 63.5, r: 4.4 }, style: "fill:var(--surface)" },
    ],
    strokes: [
      { d: "M101 46 a11 11 0 1 0 22 0 a11 11 0 1 0 -22 0", cls: "trait-steel", w: 2.8 },
      { d: "M104 54 l-9 13", cls: "trait-ink", w: 3.4 },
      { d: "M94.1 63.5 a4.4 4.4 0 1 0 8.8 0 a4.4 4.4 0 1 0 -8.8 0", cls: "trait-ink", w: 2.5 },
    ],
    extras: `<path class="trait-steel da-glint" d="M107 41 q4 -3 8 0" stroke-width="1.9" />`,
  },
  {
    id: "tool-calculator", cat: "hand", nameFr: "calculette de poche", nameEn: "pocket calculator",
    ink: "var(--ink-forest)", wrapClass: "acc-group da-calc-tap", lookAt: { dx: 0.75, dy: 0.15 },
    settleFace: { eyes: "neutral", mouth: "hmm", brows: "focus" },
    fills: [
      { tag: "rect", attrs: { x: 99, y: 42, width: 20, height: 26, rx: 4 }, style: "fill:var(--surface)" },
      { tag: "rect", attrs: { x: 102.5, y: 45.5, width: 13, height: 5.5, rx: 1.5 }, style: "fill:var(--lens-forest)" },
      { tag: "circle", attrs: { cx: 98.5, cy: 63.5, r: 4.4 }, style: "fill:var(--surface)" },
    ],
    strokes: [
      { d: "M103 42 h12 a4 4 0 0 1 4 4 v18 a4 4 0 0 1 -4 4 h-12 a4 4 0 0 1 -4 -4 v-18 a4 4 0 0 1 4 -4 z", cls: "trait-ink", w: 2.6 },
      { d: "M102.5 45.5 h13 v5.5 h-13 z", cls: "trait-forest", w: 1.9 },
      { d: "M94.1 63.5 a4.4 4.4 0 1 0 8.8 0 a4.4 4.4 0 1 0 -8.8 0", cls: "trait-ink", w: 2.5 },
    ],
    extras: `<g fill="var(--fg)"><circle cx="104" cy="56" r="1.4" /><circle cx="109" cy="56" r="1.4" /><circle cx="114" cy="56" r="1.4" /><circle cx="104" cy="61.5" r="1.4" /><circle cx="109" cy="61.5" r="1.4" /></g><circle class="trait-amber-fill" cx="114" cy="61.5" r="1.6" /><path class="trait-forest da-calc-cursor" d="M112 48.2 h1.8" stroke-width="1.8" />`,
  },
  {
    id: "tool-flag", cat: "hand", nameFr: "drapeau jalon", nameEn: "milestone flag",
    ink: "var(--ink-sienna)", wrapClass: "acc-group", lookAt: { dx: 0.7, dy: -0.2 },
    settleFace: { eyes: "happy", mouth: "grin", brows: "none" },
    fills: [
      { tag: "path", attrs: { d: "M104 30 l22 7.5 l-22 7.5 z" }, style: "fill:var(--ink-sienna);opacity:0.22" },
      { tag: "circle", attrs: { cx: 104, cy: 61, r: 4.8 }, style: "fill:var(--surface)" },
    ],
    strokes: [
      { d: "M104 71 v-42", cls: "trait-ink", w: 2.8 },
      { d: "M104 30 l22 7.5 l-22 7.5", cls: "trait-sienna", w: 2.7 },
      { d: "M99.2 61 a4.8 4.8 0 1 0 9.6 0 a4.8 4.8 0 1 0 -9.6 0", cls: "trait-ink", w: 2.5 },
    ],
    extras: `<path class="trait-sienna da-flag-wave" d="M104 30 l22 7.5 l-22 7.5 z" fill="var(--ink-sienna)" fill-opacity="0.18" stroke="none" />`,
  },
  {
    id: "tool-lamp", cat: "hand", nameFr: "petite lampe d’atelier", nameEn: "studio flashlight",
    ink: "var(--ink-amber)", wrapClass: "acc-group", lookAt: { dx: 0.8, dy: -0.15 },
    settleFace: { eyes: "wide", mouth: "smile", brows: "raise" },
    fills: [
      { tag: "path", attrs: { d: "M97 56 l13 -7 l4 7 l-13 7 z" }, style: "fill:var(--surface)" },
      { tag: "path", attrs: { d: "M110 49 l5 -4 l5 10 l-6 1 z" }, style: "fill:var(--surface)" },
      { tag: "circle", attrs: { cx: 100.5, cy: 61.5, r: 4.4 }, style: "fill:var(--surface)" },
    ],
    strokes: [
      { d: "M97 56 l13 -7 l4 7 l-13 7 z", cls: "trait-ink", w: 2.6 },
      { d: "M110 49 l5 -4 l5 10 l-6 1", cls: "trait-amber", w: 2.6 },
      { d: "M96.1 61.5 a4.4 4.4 0 1 0 8.8 0 a4.4 4.4 0 1 0 -8.8 0", cls: "trait-ink", w: 2.5 },
    ],
    extras: `<g class="da-lamp-beam"><path d="M116 45 l18 -9 l6 22 l-20 -3 z" fill="var(--lens-amber)" /><path class="trait-amber" d="M119 46 l11 -5 M121 51 l12 -1 M121 55 l10 3" stroke-width="1.9" /></g>`,
  },
];
