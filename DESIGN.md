# DESIGN.md — TRAIT (Forma) Visual & Motion Identity

## 1. Current Lock: Warm Watchmaker & Architect Atelier

Forma is a warm, calibrated instrument: **vellum paper by day, watchmaker bench by night**. The stage no longer reads as cold generic dark-mode SaaS. Light mode is the default; dark mode is one warm charcoal click away.

- **Warm Vellum Paper (Light, default):** `#FAF7F2` canvas, `#FFFFFF` paper, warm graphite ink `#181613`.
- **Warm Charcoal Bench (Dark):** `#12110F` espresso-obsidian canvas, `#1A1815` bench paper, warm ivory ink `#F5F1E9`.
- **Zero purple / violet / neon:** no violet or iris inks, no neon cyan, no RGB rainbow lattice, no glow halos. Prussian ink, amber pencil, terracotta, forest ink and warm vermilion only.
- **Craft over decoration:** one semantic edge, one primary action, no floating chrome, no status dots, no "AI mode" badges.

---

## 2. Typography

| Role | Family | Rules |
| :--- | :--- | :--- |
| Editorial display — morning sentence, blank-home hero, section anthems | `Newsreader Variable` (`--font-editorial`, `"Iowan Old Style"`, Georgia fallback) | Weight `450–520`, optical tracking `-0.022em` to `-0.028em`, line-height `1.2–1.22`. Warmth comes from the serif, never from decoration. |
| UI, instruments, controls, prose | `Geist Variable` (`--font-sans` / `--font-display`) | Weight `500–650`, tracking `-0.025em` to `-0.035em`. |
| **All numerals** — KPIs, currency, percentages, axes, slider values, tables | `Geist Variable` + `font-variant-numeric: tabular-nums` | **Monospace is banned on user-facing numbers.** `--font-mono` is reserved for OpenUI Lang in `</>` and CLI snippets. |
| Keycaps | Geist, `12px` floor | `.forma-kbd`: 20px key, `--surface-alt`, 1px `--line-strong` bottom shadow. |

- **12px floor everywhere**, including metadata and keycaps. No 11.5px compromises.
- Scale across `<640` / `640–1099` / `>=1100px`: hero `40/40` `56/55` `78/74`; view `28/32` `34/38` `44/47`; instrument `19/23` `21/25` `24/29`.
- Layout measure: home `1040px`, tool `1280px`, prose `65–68ch`.

---

## 3. Palette — Light (Warm Vellum, Default)

| Token | Value | Usage |
| :--- | :--- | :--- |
| `--bg-canvas` | `#FAF7F2` (`--forma-ink`) | Vellum application stage |
| `--surface` | `#FFFFFF` | Paper cards, ledger panels |
| `--surface-alt` | `#F3EEE5` | Tonal wells, keycaps, chips |
| `--surface-hover` | `#EAE3D7` | Warm tactile hover fill |
| `--fg` | `#181613` (`--forma-graphite`) | Graphite ink text — 16.9:1 on vellum |
| `--fg-muted` | `#5C554C` | Metadata — 6.87:1 on vellum, 7.35:1 on paper |
| `--line` / `--line-strong` | `rgba(24,22,19,.09)` / `.17` | Single contour hairlines |
| `--control-edge` | `#6E665C` | 5.29:1 edge, 4.89:1 in tonal wells |
| `--accent` / `--accent-fg` | `#181613` / `#FAF7F2` | High-contrast primary pair |
| `--signal` / `--signal-ink` | `#1E5A78` / `#174963` | Prussian drafting ink, active control (never focus ring) |
| `--positive` | `#1D6B52` | Forest ink gains |
| `--warning` | `#B45309` | Amber pencil cautions |
| `--prism-warm` | `#B8333A` | Warm vermilion patch halo / divergence |
| `--violet` | `#5C554C` | Warm neutral graphite (legacy name, zero purple) |
| `--cyan` | `#1E5A78` | Prussian alias for gradients |

## 4. Palette — Dark (Warm Charcoal Bench)

| Token | Value | Usage |
| :--- | :--- | :--- |
| `--bg-canvas` | `#12110F` | Warm espresso obsidian |
| `--surface` / `--surface-alt` / `--surface-hover` | `#1A1815` / `#23201C` / `#2C2823` | Bench paper, wells, tactile hover |
| `--fg` | `#F5F1E9` | Warm ivory — 16.75:1 on canvas |
| `--fg-muted` | `#A9A094` | 7.32:1 canvas, 6.87:1 surface, 6.29:1 wells |
| `--line` / `--line-strong` | `rgba(245,241,233,.09)` / `.17` | Warm hairlines |
| `--control-edge` | `#8C8377` | 5.06:1 canvas, 4.75:1 surface |
| `--signal` / `--signal-ink` | `#6CB4D9` / `#8CC9E8` | Lamplight Prussian blue |
| `--positive` / `--warning` / `--prism-warm` | `#57B894` / `#E9A84C` / `#E87478` | Botanical, lamp amber, warm vermilion |
| `--violet` | `#A9A094` | Warm neutral (never purple) |

Glass stays warm in both modes: `--glass-surface` `rgba(255,253,249,.86)` / `rgba(24,22,19,.84)`; `--glass-modal` `.97` / `.94`; `--glass-capsule` `rgba(255,252,247,.84)` / `rgba(28,25,21,.84)`; `--lattice-dot` warm graphite / warm ivory; focus uses neutral warm ink (`--focus-ring-edge` / `--focus-ring-glow` on controls, flat border `.forma-field-flat` with zero outer glow on text inputs/textareas).

---

## 5. Workspace Inks (`--ink-*`)

Each workspace keeps one ink family across preview, open view, edits, renames and reloads. One ink per space — never a wash, never a purple.

| Workspace | Ink | Light | Dark |
| :--- | :--- | :--- | :--- |
| Day, available time | Amber pencil | `#B45309` | `#E9A84C` |
| Accounts, spending | Prussian steel | `#1E5A78` | `#6CB4D9` |
| Projects, plans, films | **Burnt sienna / terracotta** (replaces iris violet) | `#B84A27` | `#E2825E` |
| Quotes, comparisons | Deep forest | `#1D6B52` | `#57B894` |
| Variance, overrun, patch | Warm vermilion | `#B8333A` | `#E87478` |

All inks clear 4.5:1 as text and 3:1 as graphics on canvas, paper, wells and hover. `--ink-data` is resolved by `[data-ink]` in `src/openui/encres.css`; shell chrome stays neutral.

---

## 6. Cards, Desk Spread & Ink Edge

- **Balanced studio desk:** a `.fs-collection` of exactly **3** spaces spreads into `repeat(3, minmax(0,1fr))` at `>=960px` (`:has(:nth-child(3)):not(:has(:nth-child(4)))`), so *Today*, *Monthly spending* and *Product launch* form one museum-grade row with **zero orphan tile**. Two or 4+ cards keep two columns; mobile keeps one.
- **Ink hair-bar:** every `.fs-work-item` carries `border-top: 2.5px solid var(--ink-data, var(--line-strong))`, so a space is recognizable by its warm ink family across the room. Hover keeps the ink edge while warming the paper (`--surface-alt`) and tightening to `--line-strong`.
- **Ledger card:** `.today-loops` is one paper card (`--surface`, 1px `--line`, 16px radius, 12×16px, `--shadow-card`) with hairline-separated rows, 44px targets and one action per row.
- **One contour:** never nest a bordered box inside a bordered card; use `--surface-alt` wells and `divide-y` hairlines.
- **0px occlusion** at `1440×900`, `1280×800`, `420×844`: dock, tooltips and banners never cover a control or a handle.

---

## 7. Anti-Bloat & Tactile Truth

- **One intent, one control:** max 1 primary CTA per surface; secondary actions stay tonal.
- **Max 4 text elements per zone.** No filler subtitles, no duplicate copy buttons, no status dots (`●`), no "AI mode" pills.
- **Tactile affordance honesty:** read-only KPIs and static facts never hover-lift; only real controls press, glide or glow.
- **Hover motion is calm:** 180–220ms color/edge transitions, no bounce, no overshoot, no scale games.
- **Slow Burn continuity:** a space keeps its ink, its data and its scroll context across tabs and reloads.

---

## 8. Motion & Data-Viz (unchanged craft layer)

- **Curves:** `--ease-morph` `cubic-bezier(.45,0,.15,1)` for morphs; `--ease-tactile` `cubic-bezier(.22,.61,.36,1)` for 150ms press feedback.
- **120Hz budget:** animate only `transform`, `opacity`, `clip-path` or CSS Grid `0fr <-> 1fr`; isolate `backdrop-filter` from high-frequency children; charts, radars and sliders settle to 0 rAF when idle.
- **Charts in ink:** 3px ink strokes, warm multi-stop fills (`--chart-*`), no neon glow halos. Break-even markers and patched regions use `--ink-data` and `--prism-warm`.
- **Reduced motion parity:** every transition, reveal, waveform and parallax is skipped — not shortened — under `prefers-reduced-motion: reduce`, and hover-only motion is scoped to `@media (hover: hover)`.
- **Living atmosphere:** the lattice samples only warm drafting inks (amber pencil, burnt sienna, Prussian blue, botanical sage) at gentle opacity on calibrated dot paper.

---

## 9. Accessibility Contract

- Body text `>= 4.5:1`; metadata `>= 6.2:1`; control edges and ink graphics `>= 3:1` on every surface in both themes.
- Focus uses calm neutral warm ink (`--focus-ring-edge` / `--focus-ring-glow` on controls; flat border with zero glow on inputs), never blue or boxy native outlines.
- 44px touch targets on coarse pointers; 12px type floor; `tabular-nums` on every number.
- Theme boot: `index.html` paints `#FAF7F2` (light, default) or `#12110F` (dark) before React, so there is zero white/black flash; `localStorage["forma-theme"]` persists the choice.
