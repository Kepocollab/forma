import type { AccessoryDef } from "./types";

/** 8 Eye accessories anchored on .trait-eyes-layer (follow 4.2x gaze parallax). */
export const EYE_ACCESSORIES: readonly AccessoryDef[] = [
  {
    id: "glasses-round", cat: "eyes", nameFr: "lunettes rondes d’atelier", nameEn: "round studio glasses",
    ink: "var(--fg)", wrapClass: "acc-group", lookAt: { dx: 0, dy: 0.1 },
    settleFace: { eyes: "neutral", mouth: "smile", brows: "none" },
    fills: [
      { tag: "circle", attrs: { cx: 40, cy: 45.5, r: 8.8 }, style: "fill:var(--surface);opacity:0.35" },
      { tag: "circle", attrs: { cx: 60, cy: 45.5, r: 8.8 }, style: "fill:var(--surface);opacity:0.35" },
    ],
    strokes: [
      { d: "M31.2 45.5 a8.8 8.8 0 1 0 17.6 0 a8.8 8.8 0 1 0 -17.6 0", cls: "trait-ink", w: 2.5 },
      { d: "M48.8 45.2 q1.2 -2.2 2.4 0", cls: "trait-ink", w: 2.4 },
      { d: "M51.2 45.5 a8.8 8.8 0 1 0 17.6 0 a8.8 8.8 0 1 0 -17.6 0", cls: "trait-ink", w: 2.5 },
      { d: "M31.2 44.5 l-7 -2.2", cls: "trait-ink", w: 2.1 },
      { d: "M68.8 44.5 l7 -2.2", cls: "trait-ink", w: 2.1 },
    ],
    extras: `<path class="trait-ink da-glint" d="M36 41.5 l3.2 -2.8 M56 41.5 l3.2 -2.8" stroke-width="1.6" />`,
  },
  {
    id: "loupe-watchmaker", cat: "eyes", nameFr: "loupe d’horloger", nameEn: "watchmaker loupe",
    ink: "var(--ink-amber)", wrapClass: "acc-group", lookAt: { dx: 0.35, dy: -0.05 },
    settleFace: { eyes: "neutral", mouth: "hmm", brows: "focus" },
    fills: [{ tag: "circle", attrs: { cx: 59, cy: 45.5, r: 9.8 }, style: "fill:var(--lens-amber)" }],
    strokes: [
      { d: "M49.2 45.5 a9.8 9.8 0 1 0 19.6 0 a9.8 9.8 0 1 0 -19.6 0", cls: "trait-amber", w: 3.1 },
      { d: "M52.4 45.5 a6.6 6.6 0 1 0 13.2 0 a6.6 6.6 0 1 0 -13.2 0", cls: "trait-ink", w: 1.7 },
      { d: "M68.8 44 l11 -2.5", cls: "trait-ink", w: 2.0 },
      { d: "M49.5 41.5 q-10 -4 -22 -1", cls: "trait-ink", w: 1.8 },
    ],
    extras: `<path class="trait-amber da-glint" d="M55 40.5 q3.5 -2 6.5 0.5" stroke-width="1.8" />`,
  },
  {
    id: "glasses-halfmoon", cat: "eyes", nameFr: "demi-lunes de relecture", nameEn: "half-moon reading glasses",
    ink: "var(--ink-steel)", wrapClass: "acc-group", lookAt: { dx: 0, dy: 0.35 },
    settleFace: { eyes: "neutral", mouth: "smirk", brows: "raise" },
    fills: [
      { tag: "path", attrs: { d: "M31.5 46.5 h16.5 a8.2 7.5 0 0 1 -16.5 0 z" }, style: "fill:var(--lens-steel)" },
      { tag: "path", attrs: { d: "M52 46.5 h16.5 a8.2 7.5 0 0 1 -16.5 0 z" }, style: "fill:var(--lens-steel)" },
    ],
    strokes: [
      { d: "M31.5 46.5 h16.5 a8.2 7.5 0 0 1 -16.5 0 z", cls: "trait-steel", w: 2.5 },
      { d: "M48 46.8 q2 -1.6 4 0", cls: "trait-steel", w: 2.4 },
      { d: "M52 46.5 h16.5 a8.2 7.5 0 0 1 -16.5 0 z", cls: "trait-steel", w: 2.5 },
      { d: "M31.5 46.5 l-6 -1.5", cls: "trait-steel", w: 2.0 },
      { d: "M68.5 46.5 l6 -1.5", cls: "trait-steel", w: 2.0 },
    ],
    extras: `<path class="trait-steel da-glint" d="M35.5 50.5 l4 -2.2 M56 50.5 l4 -2.2" stroke-width="1.5" />`,
  },
  {
    id: "sunglasses-day", cat: "eyes", nameFr: "solaires d’architecte", nameEn: "architect sunglasses",
    ink: "var(--fg)", wrapClass: "acc-group", lookAt: { dx: 0.15, dy: -0.1 },
    settleFace: { eyes: "neutral", mouth: "smirk", brows: "none" },
    fills: [
      { tag: "path", attrs: { d: "M30 40 h18 l-1.8 11.5 q-7.2 2 -14.4 0 z" }, style: "fill:var(--lens-dark)" },
      { tag: "path", attrs: { d: "M52 40 h18 l-1.8 11.5 q-7.2 2 -14.4 0 z" }, style: "fill:var(--lens-dark)" },
    ],
    strokes: [
      { d: "M28 40 h44", cls: "trait-ink", w: 2.9 },
      { d: "M30 40 h18 l-1.8 11.5 q-7.2 2 -14.4 0 z", cls: "trait-ink", w: 2.5 },
      { d: "M52 40 h18 l-1.8 11.5 q-7.2 2 -14.4 0 z", cls: "trait-ink", w: 2.5 },
      { d: "M29 41 l-6 -1", cls: "trait-ink", w: 2.2 },
      { d: "M71 41 l6 -1", cls: "trait-ink", w: 2.2 },
    ],
    extras: `<path class="da-glint" d="M34 42.5 l-2.2 6.5 M56 42.5 l-2.2 6.5" fill="none" stroke="var(--accent-fg)" stroke-width="2" stroke-linecap="round" />`,
  },
  {
    id: "monocle-chain", cat: "eyes", nameFr: "monocle et sa chaînette", nameEn: "monocle with chain",
    ink: "var(--ink-amber)", wrapClass: "acc-group", lookAt: { dx: 0.3, dy: 0.1 },
    settleFace: { eyes: "neutral", mouth: "smirk", brows: "raise" },
    fills: [{ tag: "circle", attrs: { cx: 59, cy: 45.5, r: 9.2 }, style: "fill:var(--surface);opacity:0.25" }],
    strokes: [
      { d: "M49.8 45.5 a9.2 9.2 0 1 0 18.4 0 a9.2 9.2 0 1 0 -18.4 0", cls: "trait-amber", w: 2.6 },
    ],
    extras: `<g class="da-chain-sway"><path class="trait-amber" d="M68.4 47 c5 7 7 18 4 30" stroke-width="1.9" /><circle class="trait-amber-fill" cx="72.4" cy="77.5" r="2.1" /></g><path class="trait-amber da-glint" d="M55.5 41 l3.5 -2.2" stroke-width="1.6" />`,
  },
  {
    id: "sleep-mask", cat: "eyes", nameFr: "masque de repos", nameEn: "sleep mask",
    ink: "var(--ink-steel)", wrapClass: "acc-group da-mask-flip", lookAt: { dx: 0, dy: 0.25 },
    settleFace: { eyes: "neutral", mouth: "smile", brows: "none" },
    fills: [{ tag: "path", attrs: { d: "M27 42 c0 -7 11 -9 23 -6 c12 -3 23 -1 23 6 c0 7 -8 12 -16 11 c-4 -0.5 -5 -3 -7 -3 c-2 0 -3 2.5 -7 3 c-8 1 -16 -4 -16 -11 z" }, style: "fill:var(--surface)" }],
    strokes: [
      { d: "M27 42 c0 -7 11 -9 23 -6 c12 -3 23 -1 23 6 c0 7 -8 12 -16 11 c-4 -0.5 -5 -3 -7 -3 c-2 0 -3 2.5 -7 3 c-8 1 -16 -4 -16 -11 z", cls: "trait-steel", w: 2.7 },
      { d: "M35 45 q4 3.2 8 0", cls: "trait-steel", w: 2.1 },
      { d: "M57 45 q4 3.2 8 0", cls: "trait-steel", w: 2.1 },
      { d: "M27 43 l-14 -1.5", cls: "trait-steel", w: 1.9 },
      { d: "M73 43 l14 -1.5", cls: "trait-steel", w: 1.9 },
    ],
    extras: `<path class="trait-steel da-sleep-z" d="M78 24 h7 l-7 8 h7" stroke-width="2" />`,
  },
  {
    id: "architect-visor", cat: "eyes", nameFr: "viseur de précision", nameEn: "architect precision visor",
    ink: "var(--ink-steel)", wrapClass: "acc-group", lookAt: { dx: -0.25, dy: 0 },
    settleFace: { eyes: "neutral", mouth: "flat", brows: "focus" },
    fills: [{ tag: "rect", attrs: { x: 29, y: 37.5, width: 24, height: 16, rx: 4 }, style: "fill:var(--lens-steel)" }],
    strokes: [
      { d: "M33 37.5 h16 a4 4 0 0 1 4 4 v8 a4 4 0 0 1 -4 4 h-16 a4 4 0 0 1 -4 -4 v-8 a4 4 0 0 1 4 -4 z", cls: "trait-steel", w: 2.4 },
      { d: "M53 43 h24", cls: "trait-steel", w: 2.1 },
      { d: "M29 43 h-10", cls: "trait-steel", w: 2.1 },
    ],
    extras: `<g class="da-visor-scan"><path class="trait-steel" d="M41 34.5 v3 M41 53.5 v3 M26 45.5 h3 M53 45.5 h3" stroke-width="1.8" /></g>`,
  },
  {
    id: "glasses-amber", cat: "eyes", nameFr: "verres filtre ambre", nameEn: "amber night glasses",
    ink: "var(--ink-amber)", wrapClass: "acc-group", lookAt: { dx: 0, dy: 0 },
    settleFace: { eyes: "neutral", mouth: "smile", brows: "none" },
    fills: [
      { tag: "rect", attrs: { x: 30, y: 38.5, width: 18, height: 13.5, rx: 4 }, style: "fill:var(--lens-amber)" },
      { tag: "rect", attrs: { x: 52, y: 38.5, width: 18, height: 13.5, rx: 4 }, style: "fill:var(--lens-amber)" },
    ],
    strokes: [
      { d: "M34 38.5 h10 a4 4 0 0 1 4 4 v5.5 a4 4 0 0 1 -4 4 h-10 a4 4 0 0 1 -4 -4 v-5.5 a4 4 0 0 1 4 -4 z", cls: "trait-amber", w: 2.5 },
      { d: "M48 44.5 h4", cls: "trait-amber", w: 2.4 },
      { d: "M56 38.5 h10 a4 4 0 0 1 4 4 v5.5 a4 4 0 0 1 -4 4 h-10 a4 4 0 0 1 -4 -4 v-5.5 a4 4 0 0 1 4 -4 z", cls: "trait-amber", w: 2.5 },
      { d: "M30 43 l-7 -1.5", cls: "trait-amber", w: 2.0 },
      { d: "M70 43 l7 -1.5", cls: "trait-amber", w: 2.0 },
    ],
    extras: `<path class="trait-amber da-glint" d="M33.5 41.5 h6 M55.5 41.5 h6" stroke-width="1.6" />`,
  },
];
