---
name: burn-the-chat-design
description: Enforces Forma's Apple Editorial Slow Burn visual and streaming motion craft: zero walls of text, direct manipulation, concentric radii, single-contour surfaces, tabular-nums, GPU-safe streaming reveals, and WCAG AA light/dark parity.
---

# Burn The Chat — Slow Burn Visual & Motion Craft

## Core Ethos: "Every Answer Is a Live Instrument"

1. **Zero Chat Wall:** Render one calm, spacious, directly manipulable OpenUI surface front and center — never bury widgets inside tiny scrollable chat bubbles.
2. **Instant 10-Second Judge Comprehension:** On first load, the workspace must look intentional, crisp, and alive, with 1-click scenarios that immediately stream real interactive OpenUI components within < 150ms.
3. **Concentric Radii & Single Contour:**
   - `outerRadius = innerRadius + padding` (`22px` shell + `20px` padding -> `14px` well + `14px` padding -> `8px` control).
   - Maximum 1 visible hairline border per logical unit; use tonal contrast (`var(--surface-alt)`) inside bordered surfaces.
   - Ghost toolbar controls (`h-8`), zero duplicate headers, zero superfluous subtitles, zero neon/gradient AI slop.
4. **Original Streaming Motion:**
   - Calibrated `cubic-bezier(0.22, 0.61, 0.36, 1)` deceleration, zero bounce, brisker exits.
   - Components materialize smoothly (`opacity: 0 -> 1`, `translate3d(0, 8px, 0) -> none`, `340ms`) ONCE on mount — never re-trigger animation on subsequent streaming ticks.
   - Strict GPU-only properties (`transform`, `opacity`, `clip-path`, CSS Grid `0fr <-> 1fr`). Respect `prefers-reduced-motion` and `@media (hover: hover)`.
5. **Optical & Theme Perfection:**
   - Semantic CSS tokens only (`DESIGN.md`) — tested in BOTH Light and Dark mode at wide (`1440px`) and narrow (`420px`) viewports.
   - `tabular-nums` on every numeric value, KPI, slider readout, timer, and comparison cell.
   - `overscroll-contain` on all scrollable panels; visible `:focus-visible` keyboard focus rings.
