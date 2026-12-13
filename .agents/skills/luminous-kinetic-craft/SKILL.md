---
name: luminous-kinetic-craft
description: Master Visual, Chromatic, Kinetic, and Micro-Detail Craft skill for Forma's Luminous Kinetic Studio — defines obsidian/porcelain high-contrast stages, saturated luminous accents, cursor-reactive RGB lattice & generative ambient meshes, tactile affordance truth, glowing 120Hz rAF data-viz, universal mount/exit choreography, and concrete specs for all 44 formaLibrary components.
---

# Luminous Kinetic Craft — Master Art Direction & Motion Specification

> **North Star:** *Web design is art. Deep obsidian black (`#06070B`) and crisp porcelain white (`#F8FAFC`) act as museum-grade high-contrast stages so saturated vivid accents, optical rim-lit glass, filled glowing charts, and living motion POP unmistakably — with zero fake affordances, zero layout stutter, and 120 Hz tactile precision.*

---

## 1. Luminous Kinetic Studio DNA

1. **High-Contrast Stage + Saturated Signal:**
   - **Dark Stage (Default):** Deep obsidian `#06070B` canvas (`--bg-canvas`), elevated `#0E1118` surface (`--surface`), `#151A24` tonal well (`--surface-alt`), `#1E2534` hover (`--surface-hover`), crisp `#F8FAFC` primary ink (`--fg`), and `#94A3B8` muted slate (`--fg-muted`).
   - **Light Stage:** Crisp porcelain `#F8FAFC` canvas, pure `#FFFFFF` card (`--surface`), `#EEF2F7` tonal well (`--surface-alt`), `#E2E8F0` hover (`--surface-hover`), `#06070B` primary ink, and `#475569` muted slate.
   - **Saturated Luminous Palette:**
     - **Electric Cyan (`--signal`):** Dark `#38BDF8` (`#22D3EE` peak highlights, `--signal-ink: #7DD3FC`, `--signal-soft: rgba(56,189,248,0.16)`) · Light `#0284C7` (`--signal-ink: #0369A1`, `--signal-soft: rgba(2,132,199,0.12)`).
     - **Luminous Violet (`--violet` / `--ink-iris`):** Dark `#A855F7` / `#C084FC` · Light `#7C3AED`.
     - **Signal Emerald (`--positive` / `--ink-teal`):** Dark `#34D399` / `#2DD4BF` (`--positive-soft: rgba(52,211,153,0.16)`) · Light `#059669` (`--positive-soft: rgba(5,150,105,0.12)`).
     - **Vivid Coral (`--prism-warm` / `--ink-coral`):** Dark `#FB7185` (`--prism-warm-soft: rgba(251,113,133,0.16)`) · Light `#E11D48` (`--prism-warm-soft: rgba(225,29,72,0.12)`).
     - **Solar Amber (`--warning` / `--ink-amber`):** Dark `#FBBF24` (`--warning-soft: rgba(251,191,36,0.16)`) · Light `#D97706` (`--ink-amber: #B45309` for `>=3:1` on hover wells, `--warning-soft: rgba(217,119,6,0.12)`).
2. **Optical Rim-Lit Glass & Layered Elevation:**
   - Floating panels, modals, command capsules, and hover tooltips use true translucent frosted glass (`--glass-surface`, `--glass-modal`, `--glass-capsule`, `--glass-lens`) with top specular rim highlights (`inset 0 1px 0 rgba(255,255,255,0.14–0.95)`) and elevation-coupled shadows (`--shadow-card`, `--shadow-z2`, `--shadow-z3`, `--capsule-shadow`, `--capsule-orb-shadow`).
   - Isolate `backdrop-filter` strictly to floating/overlay surfaces and active dragged capsules — never wrap high-frequency animating SVG charts inside a blurred parent.
3. **Typography & Precision:**
   - `Plus Jakarta Sans` (`--font-display`) for hero/section display headings; `Geist` (`--font-sans`) for all UI copy, labels, controls, and **every** user-facing number with `font-variant-numeric: tabular-nums`.
   - Reserve monospace (`--font-mono` / `.forma-mono`) strictly for OpenUI Lang code in `</>` and CLI commands — never for KPIs, currency, or metrics.
   - Strict `>= 12px` floor for all readable text, axis labels, and metadata.

---

## 2. Living Atmosphere (Zero Dead Canvases)

1. **Cursor-Reactive RGB Micro-Pixel Lattice (Entry & Loading Screens):**
   - Always subtly visible at rest across the stage (`opacity` calibrated cleanly so foreground typography keeps `>= 4.5:1` contrast), igniting in a smooth prismatic RGB bloom (`#22D3EE` → `#A855F7` → `#FB7185` → `#34D399`) around the pointer position via GPU-friendly canvas/transforms.
   - During active generation/loading, pulse gently with directional momentum along the active stage without strobe or jitter.
   - Under `@media (prefers-reduced-motion: reduce)`, render a calm static low-contrast micro-grid with zero pointer tracking loops.
2. **Generative Domain-Tailored Ambient Meshes (Active Workspaces):**
   - Every open workspace renders a subtle, multi-stop radial/conic ambient mesh behind the stage, keyed deterministically to the workspace's dominant ink/domain (`--ink-data`, `--signal`, `--violet`, `--positive`, `--prism-warm`) so no active instrument ever sits in a sterile dead void.
   - Mesh luminance stays strictly bounded (`pointer-events: none`) so every card, hairline, and label retains full WCAG AA legibility in both Dark and Light modes.

---

## 3. Tactile Affordance Truth

1. **Honest Static Readouts vs. Interactive Controls:**
   - **Non-clickable KPI cards/readouts (`MetricTile`, read-only summary pills, static totals) MUST NEVER hover-lift (`hover:-translate-y-*`), show pointer cursors, or pulse like buttons.** Only an explicit clickable source trigger inside a tile may show hover feedback.
   - Reserve elevation lift, luminance bloom, cursor changes, and active press compression (`scale(0.97)`) strictly for real interactive controls.
2. **Magnetic Focus Rings (Zero Windows XP Boxes):**
   - Replace sharp rectangular default outlines with smooth rounded focus glows (`.forma-focus-glow`: `box-shadow: var(--focus-ring-glow)` + crisp `1.5px` `--signal` border or rounded `outline-offset` matching the control's `border-radius`).
3. **Signature Control Micro-Interactions:**
   - **Send Orb (`.forma-send-spin`):** Hovering an enabled Send button performs a crisp `360deg` arrow spin-and-return (`cubic-bezier(0.45, 0, 0.15, 1)`) with subtle `--capsule-orb-shadow` luminance bloom; disabled state remains grounded and quiet.
   - **Streaming Stop Square (`.forma-stop-breathe`):** While streaming, the Stop square breathes organically (`scale` + subtle opacity/glow pulse) to signal live active computation, settling immediately on completion or user stop.
   - **Zero-Reset Pointer-Capture Physics:** Every dial, slider, range scrubber, and spatial handle (`SliderControl`, `DayMeasure`, `ProjectionChart` scrub, `SpatialBoard`) uses pointer capture with continuous sub-step visual tracking at `0ms` while emitting exact snapped domain values — never snapping back or resetting mid-drag on upstream re-renders.

---

## 4. Luminous Data-Viz & Fluidity

1. **Thick Vivid Curves & Multi-Stop Area Glows (`ProjectionChart`):**
   - Primary curve rendered at `3px` stroke (`strokeLinecap="round"`, `strokeLinejoin="round"`) in saturated workspace ink (`--ink-data, var(--signal)`) with a subtle matching SVG glow filter and rich multi-stop vertical gradient fill (`--chart-area-op`, `--chart-win-from` / `--chart-win-to`, `--chart-win-from-op` → `--chart-win-to-op`).
   - Comparison baseline stays crisp dashed neutral (`--fg-muted`); negative/warning divergence regions tint softly via `--prism-warm` at `--chart-pre-op`.
2. **Continuous `rAF` Exponential Damping:**
   - Curves, radars (`SpotlightRadar`), and distribution bars smoothly damp coordinates and domain bounds toward new targets via `requestAnimationFrame` exponential interpolation: `factor = 1 - Math.exp(-dt * 18)`.
   - The `rAF` loop halts automatically once delta `< 0.1px` (`0%` idle CPU) and snaps instantaneously under `prefers-reduced-motion: reduce`.
3. **Sculpted `10–12px` Horizon & Distribution Bars:**
   - `SparkBar`, `BudgetSplit`, and progress gauges use sculpted `10–12px` track height with rounded pill geometry, saturated multi-tone gradients/fills, subtle inner rim specular highlight, and instant `tabular-nums` readout synchronization.

---

## 5. Universal Choreography Law & Non-Negotiable Vetoes

1. **Staged Entrance Choreography:**
   - Home & hero surfaces enter via `.forma-home-stagger` / `.forma-home-in` (`--home-delay` staggered `40–60ms` steps, capped cleanly so total entry settles `< 500ms`).
   - Input capsules expand smoothly on focus/mount via `.forma-input-extend`.
2. **Smooth Open/Close & Sub-Page Morphs (No Hard Exit Kills):**
   - **EVERY** menu, popover, modal, drawer, dropdown, comparison panel, and tab view animates both enter AND exit smoothly (`.forma-modal-sheet` + `.forma-backdrop-scrim` synced `240ms`/`200ms` with backdrop blur; `.forma-select-menu`; `.forma-tab-enter` with `[data-closing="true"]`; `.forma-drawer-enter`; `.forma-liquid-expand` Grid `0fr <-> 1fr`). Never unmount a modal or popover before its exit transition finishes.
3. **True Progressive Block-by-Block Streaming Crystallization:**
   - As OpenUI statements stream in, each newly ready block mounts once into its slot via `.forma-stream-block` / `.forma-reveal` (`--slot-index` domino stagger, `transform` + `opacity` + subtle `blur(2px) -> 0`), with zero layout shift and zero re-triggering on already mounted blocks.
   - Surgical `mergeStatements` patches highlight ONLY modified blocks via `.forma-patch-pulse` / `.forma-patch-pulse-b` (`--prism-warm` rim) with `0px` vertical page jump.
4. **Hard Craft & Quality Vetoes:**
   - **0 px Occlusion:** Floating dock, tooltips, or banners NEVER cover interactive controls at `1440×900`, `1280×800`, or `420×844`.
   - **Affordance Honesty & `<= 4` Texts/Zone:** No clickable illusion on static KPI tiles; max `4` distinct text elements per visual zone; max `1` primary CTA per surface; zero duplicate `Copy` buttons; zero status pastilles (`●`) or `"AI Mode"` / `"AI · Live"` chrome pills.
   - **WCAG AA & Reduced Motion:** `>= 4.5:1` text contrast and `>= 3:1` control/chart mark contrast across both Dark and Light themes; full `@media (prefers-reduced-motion: reduce)` parity; 120 Hz (`<= 8.33ms`) GPU-only `transform`/`opacity`/`clip-path` motion.
   - **Engineering Hygiene:** Every source file strictly `<= 300` lines; zero secrets/personal paths; real-AI multi-resolution screenshot verification across Light & Dark.

---

## 6. 44-Component Extrapolation Matrix (`formaLibrary`)

| Component Family | Visual & Chromatic Standard | Affordance Truth | Animation & Physics |
| :--- | :--- | :--- | :--- |
| **`Surface`, `SurfaceHeader`, `ControlPanel`, `SectionGrid`, `Disclosure`** | Obsidian/porcelain stage + generative domain ambient mesh; `1px` `--line` hairlines, `rounded-[22px]` shells, tonal `--surface-alt` wells. | Header title & actions clearly separated; `Disclosure` chevron & summary row carry 44px hit target; containers never hover-lift. | `.forma-stream-block` progressive mount; `Disclosure` uses `0fr <-> 1fr` / `details::details-content` `280ms` morph; `SectionGrid("2")` keeps balanced column height. |
| **`MetricStrip`, `MetricTile`** | `2–4` column responsive grid (`3` col stays balanced on mobile or full-span lead); crisp `tabular-nums` Geist display figures; saturated delta tones (`--positive`, `--signal-ink`, `--warning`). | **Strictly non-clickable** (`cursor: default`, **zero** hover lift/glow). Only an explicit `↗` provenance button inside the tile is interactive. | Numbers smoothly count/cross-settle via `AnimatedValue` (`tabular-nums`); patched tiles pulse once via `.forma-patch-pulse`. |
| **`ProjectionChart`** | `3px` vivid trace (`--ink-data, var(--signal)`), soft SVG glow, multi-stop vertical gradient area (`--chart-area-op`), dashed neutral baseline, coral divergence wash (`--prism-warm`). | Interactive scrub (`cursor-crosshair`, `role="slider"`, `ArrowLeft`/`ArrowRight`) + optional `Sculpt` drag handle; frosted-glass HTML `ProjectionTip` never clipped at edges. | SVG `<clipPath><rect>` `scaleX` draw-in; continuous `rAF` damping (`1 - exp(-dt * 18)`) on curve, axis & break-even marker; `0ms` active scrub sync. |
| **`SparkBar`** | Sculpted `10–12px` pill track (`--surface-hover`) with vivid saturated fill (`--ink-data, var(--signal)`) or `--prism-warm` on over-cap warning; subtle inner specular highlight. | Read-only gauge by default (`zero` hover lift); optional target tick clearly labeled `>= 12px`. | `.forma-bar-grow` origin-left sweep on mount + smooth `transform: scaleX` transition on live state updates. |
| **`BudgetSplit`, `BudgetSlice`** | Sculpted `12px` multi-segment stacked bar using distinct luminous hues (`--signal`, `--violet`, `--positive`, `--warning`, `--prism-warm`) + clean legend rows with `>= 12px` clearance. | Interactive slice rows / inline steppers update allocation live; non-editable ratio readouts stay grounded. | Segment widths glide smoothly via `rAF` / GPU `scaleX`; active slice highlights its corresponding bar segment in sync. |
| **`SliderControl`, `DayMeasure`** | `44px` hit target, `4px–6px` sculpted track with luminous fill (`--ink-data, var(--signal)`), origin/target/tipping detent ticks, and vertical ruler trough on `DayMeasure`. | Pointer-capture drag + keyboard arrows; `Hold-to-Lens` thumb morphs into translucent `40×22px` rim-lit glass capsule (`--glass-capsule`) on press. | **Zero-reset pointer capture:** `0ms` GPU `translate3d` thumb tracking during drag; smooth `170ms` settle on track tap; zero coarse-step visual jitter. |
| **`WeightedMatrix`, `MatrixCriterion`, `MatrixCandidate`, `SpotlightRadar`** | Balanced 2-col layout (ranked candidate rows + luminous `SpotlightRadar` polygon with glowing translucent fill & `--signal`/`--violet` stroke). | Candidate rows click/keyboard-select (`aria-pressed`) to focus Spotlight; weight sliders & `+ Add option` mutate live `$state` & persist across reload. | FLIP GPU rank reorder (`260–340ms var(--ease-morph)`) when leader changes; `SpotlightRadar` vertices damp via `rAF` (`1 - exp(-dt * 18)`). |
| **`ComparisonBoard`, `OptionRow`** | Structured contrast rows with clear winner/chosen accent rail (`3px` `--ink-data`), crisp trade-off badges, and zero 2-line prose clutter. | Clicking an `OptionRow` toggles selection cleanly (`44px` min height) with tactile compression (`scale(0.985)`). | `.forma-row-hover` asymmetric hover (`110ms` in / `160ms` out); chosen highlight glides smoothly between options. |
| **`DataTable`, `TableRow`** | Clean sticky header, hairline horizontal dividers (`--line`), `tabular-nums` alignment, inline filter chip at `5+` rows, and left accent bar on selected row. | Clickable column headers sort with directional chevron; editable cells commit cleanly without losing focus; row selection stays distinct from action buttons. | FLIP or crisp row settle on sort; hover tint tracks cursor smoothly without border flicker. |
| **`TimelineBoard`, `TimelineItem`** | Crisp vertical rail (`--line-strong`) with luminous milestone nodes (`--signal`, `--positive`, `--warning`) and `>= 12px` clearance from title/time metadata. | Interactive status/check toggles (`44px` hit zone) and milestone expansion; static timestamps never pretend to be buttons. | Node fill + `.forma-optical-wave` confirmation ring on completion; smooth `0fr <-> 1fr` detail expand. |
| **`ChecklistBoard`, `CheckItem`** | Monochrome/luminous completion ring + rolling `done / total` counter separated by `>= 12px` from list rows; zero full-width noisy stripes. | Entire `44px+` check row triggers toggle with keyboard `Space`/`Enter` support; `+ Add item` persists in `$state`. | Delayed 3-beat choreography: `.forma-tick-pop` -> `.forma-tick-draw` SVG path -> `.forma-strike-text` ink sweep + `.forma-optical-wave`. |
| **`ProjectPlan`, `PlanTask`, `PlanIdea`** | Multi-view instrument (Diagram, Planning, Blocks, Kanban, Calendar, Mind Map) sharing one saturated workspace ink and crisp dependency connectors. | View picker uses `Travel Lens`; tasks support drag duration/reschedule, inline status, and dependency recalculation with Escape cancel. | `480ms` view-to-view FLIP morph between Diagram/Planning/Kanban cards (`14ms` stagger); `320ms` neighbor slot yield during drag. |
| **`DayPlanner`, `SpatialBoard`, `EnvelopeBoard`, `ReviewDeck`, `PlaceBoard`, `AssignmentBoard`, `EvidenceGrid`, `StoryBoard`, `StoryShot`, `MarkupBoard`, `QuoteDecision`, `MonthlyLedger`** | Domain-native canvases: proportional day ruler (`DayPlanner`), scaled floorplan grid (`SpatialBoard`), drag-drop lanes (`EnvelopeBoard`, `AssignmentBoard`), 3D flip cards (`ReviewDeck`), vector atlas (`PlaceBoard`), provenance cards (`EvidenceGrid`), shot strip (`StoryBoard`/`StoryShot`), pin overlay (`MarkupBoard`), quote diff matrix (`QuoteDecision`), monthly flow (`MonthlyLedger`). | Direct manipulation is native to each craft (pointer-capture drag/resize on `SpatialBoard` & `DayPlanner`, card flip on `ReviewDeck`, pin placement on `MarkupBoard`, lane drop on `EnvelopeBoard`, source inspection on `EvidenceGrid`/`QuoteDecision`); zero fake hover-lift on static summary cells. | Pointer drag at `0ms` GPU `translate3d`; `ReviewDeck` `perspective(900px) rotateY` flip (`320ms var(--ease-morph)`); `PlaceBoard` smooth pin focus pulse; `EnvelopeBoard` `280ms` lane settle; `StoryShot` timeline glide. |
| **`ActionStrip`, `ActionButton`, `ChoiceBar`, `SelectControl`, `ToggleSwitch`** | At most `1` primary CTA (`--accent`) per `ActionStrip`; `ChoiceBar` pill track (`--surface-alt`) with frosted `Travel Lens`; `SelectControl` frosted `--glass-modal` menu; `ToggleSwitch` pill track (`--signal` when checked). | Every control exposes `44px` touch target, `.forma-focus-glow` keyboard focus ring, and `aria-checked`/`aria-selected` parity. | `ActionButton`: WAAPI width morph (`280ms`) + `.forma-optical-wave`; `ChoiceBar`: asymmetric `Travel Lens` (`160ms`/`220ms`); `SelectControl`: `.forma-select-menu` + `.forma-menu-highlight`; `ToggleSwitch`: `.forma-switch-thumb` capsule stretch on press. |
