---
name: kinetic-morph-da
description: Mandatory Art Direction & Fluid Motion Craft skill for Forma — enforces silky continuous morph transitions (cubic-bezier(0.45, 0, 0.15, 1)), Luminous Kinetic Studio optical rim-lit glass, elevation-coupled shadows, Geist typography, clip-mask text reveals, glowing 120Hz rAF charts, and zero-cut visual continuity for both live UI and 60fps product launch videos.
---

# Kinetic Morph Art Direction & Fluid Motion Craft (MANDATORY)

> **North Star:** *Nothing abruptly cuts or pops out of nowhere. Every state grows smoothly out of the previous shape, surface, or number — with optical glass depth, saturated luminous signal on deep obsidian/porcelain stages, crisp Geist typography, and zero bounce or layout stutter.*

See [luminous-kinetic-craft](../luminous-kinetic-craft/SKILL.md) for the full chromatic palette, living atmosphere, and 44-component specification.

---

## 1. Signature Motion Curve & Physics

- **Primary Morph Curve (Hero & Spatial Transitions):** `cubic-bezier(0.45, 0, 0.15, 1)` (`--ease-morph`) — silky symmetric-decelerated glide where acceleration feels intentional and landing feels weightless.
  - Hero morphs / panel expansions / modal & island transitions: `240ms–440ms` (live UI) · `750ms–800ms` (launch video).
  - FLIP list/rank reorders & chart break-even glides: `260ms–340ms`.
  - Micro tactile response (press, check pop, hover shift): `140ms–200ms` (`cubic-bezier(0.22, 0.61, 0.36, 1)`).
- **Strict Continuity Law (No Hard Cuts or Remount Exit Kills):** Never snap-swap two views or instantaneously unmount an open modal/menu/popover/tab when one element can animate its exit (`140–200ms`) or morph `transform`, `scale`, or clip mask smoothly into the next state.
- **Mask-Line Typography Rolls:** Headline and status swaps glide vertically through a clean `overflow: hidden` / `clip-path` mask line (`translate3d(0, 100%, 0) -> 0`) instead of static text replacement.
- **Zero-Jump Discipline:** Audit transitions for single-frame jumps, alpha pops, or layout jitter. Always use `tabular-nums` on every counting/changing figure so digits never smear horizontally.

---

## 2. Visual Material System (Luminous Kinetic Studio)

- **Typography:** **`Plus Jakarta Sans`** (`--font-display`) for headlines and **`Geist`** (`--font-sans`) for ALL UI copy and ALL user-facing numbers, KPIs, prices, currency totals, scores, and chart readouts with `font-variant-numeric: tabular-nums` (`-0.025em` on hero figures).
  - **STRICT BAN on Monospace for KPIs & Currency:** NEVER use coding monospace fonts on KPI tiles, money amounts, percentages, scores, or chart totals. Reserve monospace (`--font-mono`) strictly for OpenUI Lang source code in `</>` and CLI snippets.
  - **Minimum `12px` Floor:** Never clip ascenders, descenders, badges, or pills. Minimum `12px` for any readable label, axis, or metadata.
- **True Layered Rim-Lit Glass & Real Elevation Shadows:**
  - Floating surfaces (`--glass-surface`, `--glass-modal`, `--glass-capsule`, `--glass-lens`) pair translucent frosted blur (`backdrop-filter: blur(16px) saturate(140%)`) with crisp directional rim highlights (`inset 0 1px 0 rgba(255,255,255,0.14–0.95)`) and elevation-coupled shadows (`--shadow-card`, `--shadow-z2`, `--shadow-z3`, `--capsule-shadow`, `--capsule-orb-shadow`).
- **Deep Obsidian Dark Stage (Default) & Crisp Porcelain Light Stage:**
  - **Dark (`#06070B` canvas):** `#0E1118` surface, `#151A24` tonal well, `#1E2534` hover, `#F8FAFC` ink, `#94A3B8` muted slate.
  - **Light (`#F8FAFC` canvas):** `#FFFFFF` surface, `#EEF2F7` tonal well, `#E2E8F0` hover, `#06070B` ink, `#475569` muted slate.
  - **Saturated Luminous Signal Palette:** Electric Cyan (`#38BDF8` / `#0284C7`), Luminous Violet (`#A855F7` / `#7C3AED`), Signal Emerald (`#34D399` / `#059669`), Vivid Coral (`#FB7185` / `#E11D48`), Solar Amber (`#FBBF24` / `#B45309`). Keep workspace ink consistent across home preview, open instrument, edits, and reload.
- **Living Atmosphere:**
  - Cursor-reactive RGB micro-pixel lattice (always gently visible, prismatic RGB ignition around pointer) on entry/loading screens.
  - Generative domain-tailored ambient meshes (`pointer-events: none`) behind every active workspace.

---

## 3. Living Generation Choreography (*Progressive Crystallization*)

Never hide AI/OpenUI generation behind a dead spinner, blank box, or EOF pop-in wall:
- **Staged Entry & Extension:** Home elements mount sequentially via `.forma-home-stagger` / `.forma-home-in`; prompt bars extend smoothly via `.forma-input-extend`; Send orbs perform a `360deg` arrow spin-and-return on enabled hover (`.forma-send-spin`); streaming Stop squares breathe gently (`.forma-stop-breathe`).
- **True Block-by-Block Crystallization:** As OpenUI statements stream in, newly ready blocks mount smoothly into their exact slot via `.forma-stream-block` / `.forma-reveal` (`--slot-index` domino stagger) without re-animating previously mounted blocks and with `0px` layout shift.
- **Graceful Stop:** Interrupting a stream immediately locks all cleanly rendered blocks in place instead of wiping the canvas.

---

## 4. Data-Viz & Micro-Interaction Choreography

- **Luminous Glowing Curves & Continuous `rAF` Interpolation (MANDATORY):**
  1. **Thick Vivid Trace + Glow + Vertical Gradient:** `ProjectionChart` renders `3px` rounded curves in saturated workspace ink (`--ink-data, var(--signal)`) with soft SVG glow and multi-stop vertical gradient fill (`--chart-area-op`, `--chart-win-from`, `--chart-win-to`), dashed neutral baseline, and Vivid Coral divergence wash (`--prism-warm` at `--chart-pre-op`).
  2. **Continuous `rAF` Exponential Damping:** Whenever sliders move or `mergeStatements` patches update data, damp rendered coordinates, Y-axis bounds, `Break-even` coordinates, and `SpotlightRadar` polygon vertices via `requestAnimationFrame` (`factor = 1 - Math.exp(-dt * 18)`), halting automatically at `< 0.1px` (`0%` idle CPU) and snapping under `prefers-reduced-motion`.
  3. **SVG Draw-In Gotcha (Critical):** Always animate a `<rect>` inside an SVG `<clipPath>` via `transform: scaleX(0 -> 1)` with `transform-box: fill-box; transform-origin: left center` (never CSS `clip-path: inset(...)` on an SVG `<g>`).
  4. **HTML Floating Tooltip over SVG:** Render hover/scrub readouts as an edge-clamped frosted-glass `<div>` positioned via GPU `transform` (never SVG `<foreignObject>`).
- **Zero-Reset Pointer-Capture & Pixel-Smooth Sliders:** `SliderControl`, `DayMeasure`, and `ProjectionChart` scrubbers track pointer-capture position at `0ms` via GPU `translate3d` without resetting mid-drag, morphing into `40×22px` translucent `Hold-to-Lens` glass capsules (`--glass-capsule`).
- **Tactile Affordance Truth & Magnetic Focus:** Non-clickable KPI tiles NEVER hover-lift. Real interactive controls use `.forma-focus-glow` (`var(--focus-ring-glow)` — never sharp Windows XP outline boxes), asymmetric `Travel Lens` glides, `.forma-optical-wave` confirmation rings, `.forma-select-menu` + `.forma-menu-highlight`, and delayed checklist choreography (`.forma-tick-pop` -> `.forma-tick-draw` -> `.forma-strike-text`).
- **Zero-Jump In-Place Patching (`0 px` Vertical Layout Shift):** Modified blocks pulse once with `.forma-patch-pulse` / `.forma-patch-pulse-b` (`--prism-warm` rim) while untouched blocks remain rock-steady.

---

## 5. Absolute Banned List (Zero Tolerance)

NEVER ship any of the following in UI or video:
- **Fake hover-lift or pointer cursor on non-clickable KPI cards/readouts.**
- **Sharp Windows XP focus outline boxes** instead of smooth `.forma-focus-glow` rings.
- **Hard pop-ins or remount exit kills** on menus, popovers, modals, docks, or comparison panels.
- **Slider/dial mid-drag resets** or frame-to-frame chart/radar snapping without `rAF` damping.
- **Status dots / colored pastilles** (`●`), **visible "AI mode" chrome/badges** (`AI · Live`, `Instant | Live`), **`> 4` text elements per zone**, or **bloated settings subtitles**.
- **Bouncy / elastic springs**, **twitchy rapid pops**, **copy-pasted SaaS `fadeInUp` cascades**, **cropped typography**, **sub-`12px` labels**, or **monospace fonts on KPIs/currency**.
- **Dead holds > 1 second** in product demos or launch videos.

---

## 6. Launch Video & Demo Cinema Standard (60 fps)

When scripting, recording, or rendering Forma’s launch video, preserve the active workspace ink and luminous dark/light craft across thumbnail, opening, gesture, and return:
- **One Continuous Narrative Flow:** Connect scenes seamlessly via cursor intent, morphing surfaces, or restrained `0.35s` dissolves — avoid jarring hard cuts.
- **Native `16:9` HiDPI Framing (Zero Cropping):** Capture strictly at `1280×720 @ 2x` (`2560×1440`) or `1440×810 @ 2x` (`2880×1620`), keeping outer studio padding `0–36px` (`>= 92%` active UI area).
- **Codex / Screen Studio Bold Cursor Spec (`36–40px` @ `1080p`):** Solid `#000000` interior core + `2.2–2.8px` `#FFFFFF` outer contour with **`paint-order="stroke fill"`**, `drop-shadow(0 2px 4px rgba(0,0,0,0.38))`, hotspot-anchored `scale(0.88–0.90)` press, subtle `±7°` max travel tilt.
- **Minimum-Jerk Quintic + Curved Bézier Arc Physics (`1.0x` Playback Law):** Move along `s(tau) = 10*tau^3 - 15*tau^4 + 6*tau^5` with lateral Quadratic Bézier arc `±clamp(0.04 * D, 6px, 28px)`, demo-paced Fitts duration `360–900ms` (peak `<= 1900 px/s` at 60fps), `300–450ms` pre-click hover dwell, and `500–850ms` smooth slider drags.
- **Zero-Freeze True 60fps Proof:** Capture via macOS `ScreenCaptureKit` / Screen Studio, Chrome 153+ `Page.startScreenRecording`, or deterministic virtual-time PNG stepping (never CDP `Page.startScreencast`), and verify `0` freezes `>=150ms` + `-14 LUFS` `ebur128`.

---

## 7. Accessibility & 120 Hz GPU Engineering Guardrails (`8.33ms` Frame Budget)

- **Strictly GPU-Composited Properties:** Animate ONLY `transform`, `opacity`, `clip-path` (on HTML or SVG `<clipPath><rect>`), `background-size`/`background-position`, or CSS Grid `0fr <-> 1fr`. Slider thumbs MUST move via `transform: translate3d(...)`, NEVER `left`.
- **120 Hz `backdrop-filter` Isolation:** NEVER place high-frequency animating children inside a blurred `backdrop-filter` parent. Isolate `backdrop-filter` strictly to modals, popovers, `Travel Lens`, `CommandDock` glass, and active `Hold-to-Lens` thumbs.
- **Zero-Jank React 19 FLIP & Stable Observers:** Batch all `getBoundingClientRect()` reads BEFORE writing any styles in `useLayoutEffect`.
- **Reduced Motion & Pointer Scoping:** Gate hover effects with `@media (hover: hover)` and provide full `@media (prefers-reduced-motion: reduce)` parity (including `matchMedia` guards before WAAPI `el.animate()`).
