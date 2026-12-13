---
name: burn-the-chat-design
description: Enforces Forma's Luminous Kinetic Studio & Slow Burn human design vetoes — composition balance, zero occlusion, tactile affordance truth, meaningful motion choreography, anti-bloat discipline, and WCAG AA light/dark parity.
---

# Burn The Chat — Human Design & Slow Burn Craft

> **North Star:** *"Web design is art. Every answer is a luminous, tactile, single-purpose instrument you actually want to reopen tomorrow — never a chat wall, never a cluttered dashboard, never a fake-clickable card."*

Pair this checklist with [luminous-kinetic-craft](../luminous-kinetic-craft/SKILL.md) (master visual/chromatic/44-component spec) and [kinetic-morph-da](../kinetic-morph-da/SKILL.md) (motion & film).

---

## 1. The 6 Laws of Human Design

### Law 1 — Above-the-Fold Clarity (`1280×800` & `1440×900`)
- On a MacBook 14" (`1280×800` and `1440×900`), the title, key metrics, signature visual instrument, and first interactive handle must read cleanly in **under 3 seconds**.
- **Zero Occlusion (`0 px`):** The command dock, floating tooltips, and toast notices MUST NEVER sit on top of, fade out, or clip sliders, checkboxes, chart handles, or primary action buttons — neither on wide screens nor on `420×844` mobile.

### Law 2 — Visual Weight & Composition Balance
- **Balanced Columns:** Every `SectionGrid("2")` row must carry comparable height and visual density on left and right. Never leave a tall dead empty void beside an active board or list.
- **Clean Mobile Rhythm (`420×844`):** Never leave an orphan half-width KPI tile next to an empty gap (use balanced 1/2/3-column rhythm). Never truncate headings, tab labels, or button copy illegibly.
- **Generous Breathing Room:** Leave at least `12 px` between completion counters and lists, and avoid gluing progress bars onto headings.

### Law 3 — Action Economy (*One Intent, One Control — Zero Chrome Bloat*)
- **Zero Duplicate Actions or Preset-App Clutter:** One copy/export action per surface — never repeat `Copy` in both `SurfaceHeader` and `ActionStrip`. NEVER glue a permanent 6-preset `ScenarioRibbon` at the bottom of active workspaces (starters belong ONLY on the clean home / `+ New` canvas). NEVER stack a saved-workspace jump row above `CommandDock`.
- **Single Primary Focus:** At most **one** high-contrast primary CTA (`--accent`) per surface. Secondary actions stay tonal (`--surface-alt`) or ghost.
- **Calm Editorial Chrome (`TopBar`):** Keep the top bar sparse with a bespoke brand mark and quiet icon actions. **ZERO status indicator dots/pastilles** (`●`) next to labels, and **ZERO visible "AI mode" / `AI · Live` / `Instant | Live` / `Demo` badges or toggles** in the primary chrome.
- **Strict `<= 4` Text Elements Per Visual Zone & Ultra-Clean Settings:** Never stack more than **4 distinct text elements** inside a single card, header, strip, or visual zone. Keep settings panels strictly to crisp label + direct control without helper walls or disclaimers.

### Law 4 — Tactile Affordance Truth (*Direct Manipulation Honesty*)
- **No Fake Affordances:** Non-clickable KPI cards (`MetricTile`, read-only cells) MUST NEVER hover-lift or pretend to be buttons. Reserve lift, luminance bloom, `.forma-focus-glow`, `.forma-send-spin`, and `.forma-stop-breathe` strictly for real interactive controls.
- **Every Control Must Matter (Zero Slider/Dial Reset):** Every slider, dial, radio, segmented bar, and inline edit must track pointer-capture at `0 ms` with zero mid-drag resets and visibly recalculate numbers, charts, or rankings. Neighboring controls for the same model MUST stay synchronized.
- **True "Open Again Tomorrow" Persistence:** Every user-created item (`+ Add option`, added/renamed tasks, inline edited figures) MUST persist in workspace state (`$state` or `mergeStatements`) and survive both tab switching and `page.reload()`.
- **Cross-Screen Continuity:** Chained `@ToAssistant` screens MUST receive the user's live values (never drop back to hardcoded defaults).

### Law 5 — Meaningful Motion Choreography & Living Atmosphere
- **Signature Morph Curve:** `cubic-bezier(0.45, 0, 0.15, 1)` (`--ease-morph`) for hero morphs, FLIP rank glides, drawers, and Break-even transitions; `cubic-bezier(0.22, 0.61, 0.36, 1)` (`--ease-tactile`) for `150ms` tactile presses — zero bounce, zero error shakes, zero WebGL2 bloat.
- **Living Atmosphere:** Cursor-reactive RGB micro-pixel lattice on entry/loading screens (subtly visible at rest, igniting around the pointer) and generative domain-tailored ambient meshes behind active workspaces (never blank empty voids).
- **Universal Enter/Exit Continuity:** Every menu, popover, modal, dock, and comparison panel animates smoothly on BOTH open and close (`.forma-modal-sheet` + `.forma-backdrop-scrim`, `.forma-select-menu`, `.forma-tab-enter`, `.forma-drawer-enter`, `.forma-liquid-expand`) — never hard pop-ins or remount exit kills.
- **True Progressive Streaming:** Blocks mount once smoothly as statements arrive (`.forma-stream-block` / `.forma-reveal`, `0px` CLS) while `ProjectionChart` (`3px` vivid glowing traces + multi-stop gradient area) and `SpotlightRadar` damp smoothly via `rAF` (`1 - Math.exp(-dt * 18)`).
- **Strict GPU & A11y Guardrails:** Animate ONLY `transform`, `opacity`, SVG `<clipPath><rect>` `scaleX`, SVG `stroke-dashoffset`, or CSS Grid `0fr <-> 1fr` within an `8.33ms` (120 Hz) budget; isolate `backdrop-filter` away from high-frequency animating children; full `@media (prefers-reduced-motion: reduce)` parity and `@media (hover: hover)` scoping.

### Law 6 — Luminous Contrast & Optical Craft (*Zero AI Slop*)
- **Stage + Saturated Signal:** Deep obsidian `#06070B` dark stage (default) and crisp porcelain `#F8FAFC` light stage let saturated cyan (`#38BDF8` / `#0284C7`), violet (`#A855F7` / `#7C3AED`), emerald (`#34D399` / `#059669`), coral (`#FB7185` / `#E11D48`), and amber (`#FBBF24` / `#B45309`) accents, optical rim-lit glass, and elevation shadows (`--shadow-card` / `--shadow-z2` / `--shadow-z3`) pop cleanly while clearing WCAG AA (`>= 4.5:1` text, `>= 3:1` graphics/controls).
- **Concentric Organic Radii & Single Contour:** `outer = inner + padding` (`22–24px` shell → `14px` well → `8–10px` control; `rounded-full` for pills/docks); maximum `1` visible `1px` border (`var(--line)`) per logical unit.
- **Typography & `>= 12px` Floor:** `Plus Jakarta Sans` display + `Geist` (`tabular-nums`) for all numbers, KPIs, and currency — **NEVER monospace on KPIs**. Enforce a strict `>= 12px` minimum everywhere.

---

## 2. Real Slow Burn Wow vs Fake Hackathon Wow

| Wins 1st Place (Real Tactile Wow) | Loses Points (Fake Hackathon Slop) |
| :--- | :--- |
| Free prompt streams a custom live tool block-by-block pre-filled with the user's own numbers | Generic static template ignoring user numbers, or pop-in flash at EOF |
| Dragging a weight smoothly FLIP-reorders candidates while `SpotlightRadar` morphs via `rAF` beside them | Static row order, jerky frame-to-frame snaps, or a huge empty column |
| Clicking an action patches blocks in place with a Vivid Coral rim + live diff in `</>` | Full-screen flash reload or silent change nobody notices |
| Deep obsidian/porcelain stage with glowing 3px charts, optical glass overlays, and cursor-reactive RGB lattice | Flat sterile gray boxes, fake hover-lift on static KPIs, or glowing status pastilles |

---

## 3. Mandatory Visual Audit Matrix (Before Scoring Any Lot)

Inspect real screenshots — never trust code or console logs alone — across:
- **Viewports:** `1440×900` (desktop), `1280×800` (MacBook 14"), `420×844` (narrow/mobile).
- **Themes:** Compare the same workspace in Dark (default) and Light, from home preview to open tool and after reload. Verify `>= 4.5:1` text and `>= 3:1` mark contrast.
- **Live States:** Entry lattice, real-AI progressive stream, after slider/dial drag + FLIP reorder, after `mergeStatements` patch, after modal/menu open & close, and open `</>` inspector.
- Apply all 8 vetoes in `.agents/rules/human-design-veto.md` before giving any score.
