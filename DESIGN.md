# DESIGN.md — Forma Visual & Motion Identity

## 1. Current Lock: Luminous Kinetic Studio (Forma)

Web design is art. **Forma** pairs deep obsidian black (`#06070B`) in Dark mode (default) and crisp porcelain white (`#F8FAFC`) in Light mode as museum-grade, high-contrast stages so saturated luminous accents, optical rim-lit glass, filled glowing charts, and living motion pop unmistakably — with zero fake affordances and 120 Hz tactile precision.

- **Clarity in 2 Seconds:** Clear typographic hierarchy (`Plus Jakarta Sans` display + `Geist` body & `tabular-nums`), generous whitespace, saturated data anchors, and immediate interactive handles.
- **Tactile Affordance Truth:** Non-clickable KPI cards (`MetricTile`, read-only summary cells) MUST NEVER hover-lift or pretend to be buttons. Reserve lift, luminance bloom, magnetic focus glows (never sharp Windows XP outline boxes), `360deg` arrow spin-and-return on Send, and breathing Stop squares strictly for real interactive controls.
- **Zero AI Slop:** No cluttered text walls, no decorative sparkle badges, no bounce/overshoot, no unnecessary subtitles under headings/cards, and no box-inside-box borders.
- **Direct Manipulation First:** Every generated surface invites immediate clicking, dragging, filtering, toggling, and chaining into the next surface without retyping.
- **Typography:** `Plus Jakarta Sans` (`--font-display`) for hero/section titles; `Geist` (`--font-sans`) for UI/prose and **all** numbers (`tabular-nums`, `-0.025em` on hero figures); `ui-monospace` (`--font-mono`) reserved strictly for OpenUI Lang in `</>` and CLI snippets — never for KPIs or currency.

---

## 2. Luminous Palette & Semantic Tokens

Never hardcode `#ffffff`, `#000000`, `bg-white`, or raw hexes inside components. Use CSS variables exclusively from `src/styles/tokens.css` (and the SVG favicon in `index.html`).

### Workspace Inks (`--ink-*`)
Each workspace anchors its primary curve, radar fill, active rail, and preview thumbnail to a consistent saturated ink family preserved across edits, renames, view changes, and reloads:

| Workspace | Ink | Light | Dark |
| :--- | :--- | :--- | :--- |
| Day, available time | Solar Amber | `#B45309` (`--warning`: `#D97706`) | `#FBBF24` |
| Accounts, spending | Electric Cyan / Steel | `#0284C7` | `#38BDF8` |
| Projects, plans, films | Luminous Violet / Iris | `#7C3AED` | `#C084FC` (`--violet`: `#A855F7`) |
| Quotes, comparisons | Signal Emerald / Teal | `#059669` | `#2DD4BF` |
| Variance, overrun, patch | Vivid Coral | `#E11D48` | `#FB7185` |

### Core Stage & Signal Tokens (`src/styles/tokens.css`)

| Token | Light Mode | Dark Mode (Default) | Usage |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#F8FAFC` | `#06070B` | Porcelain white / deep obsidian application stage |
| `--surface` | `#FFFFFF` | `#0E1118` | Elevated workspace cards & primary panels |
| `--surface-alt` | `#EEF2F7` | `#151A24` | Nested tonal wells (replaces nested borders) |
| `--surface-hover` | `#E2E8F0` | `#1E2534` | Interactive hover fill |
| `--fg` | `#06070B` | `#F8FAFC` | Primary text & active headings |
| `--fg-muted` | `#475569` | `#94A3B8` | Secondary metadata & axis labels |
| `--line` | `rgba(15, 23, 42, 0.09)` | `rgba(248, 250, 252, 0.09)` | Single-contour `1px` hairline border |
| `--line-strong` | `rgba(15, 23, 42, 0.18)` | `rgba(248, 250, 252, 0.18)` | Interactive input & active rim edge |
| `--control-edge` | `#64748B` | `#7A8699` | AA-contrasted control edges (`>= 3:1` across all surfaces) |
| `--accent` / `--accent-fg` | `#06070B` / `#F8FAFC` | `#F8FAFC` / `#06070B` | Primary high-contrast CTA pair |
| `--signal` / `--signal-ink` | `#0284C7` / `#0369A1` | `#38BDF8` / `#7DD3FC` | Focus glow, active controls, Electric Cyan highlights |
| `--signal-soft` | `rgba(2, 132, 199, 0.12)` | `rgba(56, 189, 248, 0.16)` | Signal wash backgrounds |
| `--positive` / `--positive-soft` | `#059669` / `rgba(5, 150, 105, 0.12)` | `#34D399` / `rgba(52, 211, 153, 0.16)` | Signal Emerald gains & confirmations |
| `--warning` / `--warning-soft` | `#D97706` / `rgba(217, 119, 6, 0.12)` | `#FBBF24` / `rgba(251, 191, 36, 0.16)` | Solar Amber cautions & trade-offs |
| `--prism-warm` / `--prism-warm-soft` | `#E11D48` / `rgba(225, 29, 72, 0.12)` | `#FB7185` / `rgba(251, 113, 133, 0.16)` | Vivid Coral `mergeStatements` patch halo & divergence shading |
| `--violet` / `--violet-soft` | `#7C3AED` / `rgba(124, 58, 237, 0.12)` | `#A855F7` / `rgba(168, 85, 247, 0.16)` | Luminous Violet secondary series & prismatic lattice bloom |
| `--chart-area-op` / `--chart-win-*` | `0.24` / `0.22 -> 0.02` | `0.36` / `0.28 -> 0.02` | Multi-stop vertical chart area gradient opacities |
| `--chart-pre-op` | `0.12` | `0.16` | Pre-crossing / divergence region shading |
| `--glass-surface` / `--glass-modal` | `rgba(255,255,255,0.82)` / `0.90` | `rgba(14,17,24,0.78)` / `0.88` | Optical rim-lit frosted glass surfaces |
| `--glass-capsule` / `--glass-lens` | `rgba(255,255,255,0.72)` / `0.92` | `rgba(21,26,36,0.72)` / `rgba(255,255,255,0.12)` | Command capsule & Travel Lens glass |
| `--shadow-card` / `--shadow-z2` / `--shadow-z3` | Soft layered neutral drops + top rim | Deep obsidian elevation + specular rim | Real elevation-coupled depth |
| `--capsule-shadow` / `--capsule-orb-shadow` | Crisp capsule lift + cyan orb glow | Deep obsidian capsule + cyan orb glow | Floating command dock & Send orb elevation |

### Living Atmosphere
- **Entry & Loading Screens:** Subtle cursor-reactive RGB micro-pixel lattice (always gently visible, igniting in prismatic RGB `#22D3EE` / `#A855F7` / `#FB7185` / `#34D399` around the pointer; static grid under `prefers-reduced-motion`).
- **Active Workspaces:** Generative domain-tailored ambient meshes keyed softly to the workspace's dominant ink behind the stage (never blank dead voids, `pointer-events: none`, full AA legibility).

---

## 3. Typography Scale & Floor

- **Families:** `--font-display: "Plus Jakarta Sans Variable", var(--font-sans);` · `--font-sans: "Geist Variable", system-ui, sans-serif;` · `--font-mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;`
- **Strict Monospace Ban on Numerals:** Never use monospace fonts for user-facing numbers, KPIs, currency, percentages, or slider values.
- **Scale Across `<640` / `640–1099` / `>=1100px`:**
  - Hero: `40/40`, `56/55`, `78/74` (`font-weight: 700`, `-0.04em` to `-0.065em`).
  - View title: `28/32`, `34/38`, `44/47` (`font-weight: 650`, `-0.04em`).
  - Instrument title: `19/23`, `21/25`, `24/29` (`font-weight: 650`, `-0.025em`).
  - Body `16/24`; labels `13/18`; **strict `12px` floor** everywhere.
- **Layout Measure:** Home `1040px` max, Tool `1280px` max, prose `65–68ch` max; `overscroll-contain` on scrollable panels.

---

## 4. Geometry, Concentric Radii & Anti-Bloat Rules

- **Concentric Formula:** `outerRadius = innerRadius + padding` (`22px` surface shell `p-5` → `14px` tonal well `p-3.5` → `8–10px` control; `rounded-full` for pills/docks).
- **Single Contour:** Maximum 1 border per logical unit; use tonal wells (`--surface-alt`) and `divide-y` inside cards rather than nested bordered boxes.
- **Zone Density:** Max `4` distinct text elements per visual zone (card, header, row, strip). Zero filler subtitles, zero status pastilles (`●`), zero `"AI Mode"` / `"AI · Live"` chrome pills, zero duplicate `Copy` buttons, and at most `1` primary CTA per surface.
- **0px Occlusion:** Floating dock, tooltips, and banners MUST NEVER cover sliders, buttons, or chart handles at `1440×900`, `1280×800`, or `420×844`.

---

## 5. Luminous Data-Viz & Kinetic Motion System

- **Primary Morph Curve (`--ease-morph`):** `cubic-bezier(0.45, 0, 0.15, 1)` — silky continuous morph, zero bounce/elastic overshoot.
- **Secondary Tactile Curve (`--ease-tactile`):** `cubic-bezier(0.22, 0.61, 0.36, 1)` for `150ms` press feedback (`forma-press`).
- **Luminous Charts & Bars:**
  - `ProjectionChart` uses thick `3px` vivid strokes with soft glow filter, multi-stop vertical gradient fill (`--chart-area-op` / `--chart-win-*`), and `rAF` exponential damping (`1 - Math.exp(-dt * 18)`) on curves, break-even markers, and `SpotlightRadar` polygons (`0%` idle CPU when settled).
  - `SparkBar` & `BudgetSplit` use sculpted `10–12px` pill tracks with vivid saturated fills.
- **Universal Choreography Primitives (`motion.css`, `glass.css`, `affect.css`):**
  - `.forma-home-stagger` / `.forma-home-in` & `.forma-input-extend`: staged mount entrance & smooth prompt bar extension.
  - `.forma-focus-glow`: smooth magnetic focus glow (`box-shadow: var(--focus-ring-glow)`) replacing harsh boxy outlines.
  - `.forma-send-spin`: `360deg` arrow spin-and-return on enabled Send orb hover.
  - `.forma-stop-breathe`: gentle organic breathing on the streaming Stop square.
  - `.forma-stream-block` / `.forma-reveal`: true progressive block-by-block crystallization (`--slot-index` stagger, zero-CLS single mount).
  - `.forma-modal-sheet` + `.forma-backdrop-scrim`: synced `240ms`/`200ms` enter/exit with backdrop blur; `.forma-select-menu`, `.forma-tab-enter`, `.forma-drawer-enter`, `.forma-liquid-expand` ensure smooth open AND close transitions on every overlay.
  - `Hold-to-Lens` sliders, `Travel Lens` segmented glides, `DayMeasure` pointer-capture physics (zero mid-drag reset), and `Confirmation Optical Wave` (`.forma-optical-wave`).
- **GPU & Accessibility Guardrails:** Animate ONLY `transform`, `opacity`, `clip-path`, or CSS Grid `0fr <-> 1fr` within an `8.33ms` (120 Hz) budget; isolate `backdrop-filter` away from high-frequency animating children; full `@media (prefers-reduced-motion: reduce)` parity and `@media (hover: hover)` scoping.
