---
name: burn-the-chat-design
description: Enforces Forma's human-grade Apple Editorial Slow Burn visual craft, composition balance, zero occlusion, tactile honesty, meaningful motion choreography, anti-bloat discipline, and WCAG AA light/dark parity.
---

# Burn The Chat — Human Design & Slow Burn Craft

> **North Star:** *"Every answer is a calm, tactile, single-purpose instrument you actually want to reopen tomorrow — never a chat wall, never a cluttered AI dashboard, never a hackathon gimmick."*

---

## 1. The 6 Laws of Human Design (Apple / Linear Standard)

### Law 1 — Above-the-Fold Clarity (`1280×800` & `1440×900`)
- On a MacBook 14" (`1280×800` and `1440×900`), the title, key metrics, signature visual instrument, and first interactive handle must read cleanly in **under 3 seconds**.
- **Zero Occlusion (`0 px`):** The command dock, quick scenario pills, and toast notices MUST NEVER sit on top of, fade out, or clip sliders, checkboxes, chart handles, or primary action buttons — neither on wide screens nor on `420×844` mobile.

### Law 2 — Visual Weight & Composition Balance
- **Balanced Columns:** Every `SectionGrid("2")` row must carry comparable height and visual density on left and right. Never leave a tall dead empty void beside an active board or list.
- **Clean Mobile Rhythm (`420×844`):** Never leave an orphan half-width KPI tile next to an empty gap (use full-span lead tile or clean 1-column/3-column rhythm). Never truncate headings, tab labels, or button copy illegibly.
- **Generous Breathing Room:** Use calm vertical rhythm (`gap-4` inside `Surface`, `gap-3` inside `ControlPanel`) so every block feels deliberate, never cramped.

### Law 3 — Action Economy (*One Intent, One Control*)
- **Zero Duplicate Actions:** One copy/export action per surface — never repeat `Copy` in both `SurfaceHeader` and `ActionStrip`.
- **Single Primary Focus:** At most **one** high-contrast monochrome primary CTA (`--accent`) per surface. Secondary actions stay tonal (`--surface-alt`) or ghost.
- **Calm Editorial Chrome (`TopBar`):** Keep the top bar sparse (brand mark, clean mode control, quiet ghost icon actions separated by `1px` hairlines). Never add novelty/demo gimmicks (like a `vs Chat Wall` button) or internal telemetry noise to the primary chrome.

### Law 4 — Tactile Honesty (*Direct Manipulation Truth*)
- **Every Control Must Matter:** Every slider, radio, segmented bar, and inline edit must visibly recalculate numbers, charts, or rankings at `0 ms`. Never place two controls for the same model that do not stay synchronized.
- **True "Open Again Tomorrow" Persistence:** Every user-created item (`+ Add option`, added/renamed tasks, inline edited figures) MUST persist in workspace state (`$state` or `mergeStatements`) and survive both tab switching and `page.reload()`.
- **Cross-Screen Continuity:** Chained `@ToAssistant` screens MUST receive the user's live values (never drop back to hardcoded defaults).

### Law 5 — Meaningful Motion Choreography (*Physics That Explains*)
- **Motion Personality (*Premium / Deliberate Only*):** `cubic-bezier(0.22, 0.61, 0.36, 1)` smooth deceleration — **never linear for spatial movement**, **never playful/bouncy springs**, **never error shakes**, and **never continuous ambient background loops**.
- **Micro-Narrative (`Setup → Action → Resolution`):** Every key interaction tells a crisp 3-beat story (intent → visible physical transformation → calm settled state) instead of an abrupt silent swap or noisy flash.
- **No Opacity-Only Critical State Feedback:** Pair opacity with a subtle spatial cue (`4–8px` glide or `0.985 -> 1` settle, never traveling far across the viewport) so the eye naturally tracks what just changed.
- **Calibrated Timing Budgets:** tooltips/chips `90–150ms`, tactile press `150ms`, hover `180ms`, FLIP rank glide & drawers `220–280ms`, single-shot streaming emergence `340ms` (`opacity: 0 -> 1`, `translate3d(0, 8px, 0) -> 0`, gentle `30–50ms` cadence, zero re-trigger on stream ticks), surgical `mergeStatements` ember spotlight `--signal-soft` fade `~900ms` (ONLY on patched blocks). Exits stay brisker than entrances.
- **Strict GPU & A11y Guardrails:** Animate ONLY `transform`, `opacity`, `clip-path`, or CSS Grid `0fr <-> 1fr`. Gate hover styles with `@media (hover: hover)`, include full `@media (prefers-reduced-motion: reduce)` parity, and show crisp `:focus-visible` rings (`2px solid var(--signal)`).

### Law 6 — Editorial Restraint & Optical Craft (*Zero AI Slop*)
- **Concentric Radii (`outer = inner + padding`):** `22px` surface shell (`p-5`) -> `14px` tonal well (`p-3.5`) -> `8px` controls (`rounded-full` for pills/docks).
- **Single Contour:** Maximum `1` visible `1px` hairline border (`var(--line)`) per logical unit; use tonal wells (`var(--surface-alt)`) or `divide-y` inside bordered cards — never nested bordered boxes.
- **Semantic Tokens Only (`DESIGN.md`):** Never hardcode hex/Tailwind white or black inside components. Guarantee WCAG AA contrast in both Light (`#F7F7F5`) and Dark (`#0F1012`).
- **Optical Precision:** `font-variant-numeric: tabular-nums` on every number, currency, slider value, score, and counter; `overscroll-contain` on scrollable panels; `max-w-[68ch]` prose cap; crisp factual copy with zero filler subtitles, zero emoji/sparkles, and zero neon gradients.

---

## 2. Real Slow Burn Wow vs Fake Hackathon Wow

| Wins 1st Place (Real Tactile Wow) | Loses Points (Fake Hackathon Slop) |
| :--- | :--- |
| Free prompt streams a custom live tool pre-filled with the user's own numbers within 3 seconds | Generic static template ignoring user numbers, or cold `.env` dead-end wall |
| Dragging a weight smoothly FLIP-reorders candidates while a live comparison panel updates beside them | Static row order, disconnected priority buttons, or a huge empty column |
| Clicking an action patches 2 blocks in place with a brief ember spotlight + live diff in `</>` | Full-screen flash reload or silent change nobody notices |
| Adding your own option/task, chaining to the next screen with live numbers, reloading — everything stays | Hardcoded toy calculator whose edits vanish on reload |
| Calm sparse chrome that feels like an Apple / Linear instrument | Crowded toolbar with demo gimmick buttons (`vs Chat Wall`), glowing badges, or duplicate `Copy` buttons |

---

## 3. Mandatory Visual Audit Matrix (Before Scoring Any Lot)

Inspect real screenshots — never trust code or console logs alone — across:
- **Viewports:** `1440×900` (desktop), `1280×800` (MacBook 14"), `420×844` (narrow/mobile).
- **Themes:** Light AND Dark mode.
- **Live States:** Initial stream, after slider drag + FLIP reorder, after `mergeStatements` patch, after `+ Add option` / task edit + `page.reload()`, and open `</>` inspector.
- Apply all 8 vetoes in `.agents/rules/human-design-veto.md` before giving any score.
