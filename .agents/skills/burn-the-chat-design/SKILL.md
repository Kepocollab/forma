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
- **Generous Breathing Room.** Leave at least 12 px between the monochrome completion counter and list. Keep the ring beside the count. Avoid full-width progress stripes and coloured frames.

### Law 3 — Action Economy (*One Intent, One Control — Zero Chrome Bloat*)
- **Zero Duplicate Actions or Preset-App Clutter:** One copy/export action per surface — never repeat `Copy` in both `SurfaceHeader` and `ActionStrip`. NEVER glue a permanent 6-preset `ScenarioRibbon` at the bottom of active workspaces (starters belong ONLY on the clean `"What are you deciding?"` home / `+ New` canvas). NEVER stack a saved-workspace jump row above `CommandDock`, NEVER show `+N` / `Patched live · N` badges in `WorkspaceBar`, and NEVER style `+ Note` like a giant white-bordered prompt bar.
- **Single Primary Focus:** At most **one** high-contrast monochrome primary CTA (`--accent`) per surface. Secondary actions stay tonal (`--surface-alt`) or ghost; tab utility icons (`Duplicate`, `Lock`, `Rename`) stay subtle until hovered.
- **Calm Editorial Chrome (`TopBar`):** Keep the top bar sparse (bespoke brand mark — never a generic stock/AI icon — plus quiet ghost icon actions separated by `1px` hairlines). **ZERO status indicator dots/pastilles** (`●`) next to labels, and **ZERO visible "AI mode" / `AI · Live` / `Instant | Live` / `Demo` badges or toggles** in the primary chrome — intelligence stays invisible and native (tuck any optional provider/key settings behind a quiet icon only). Never add novelty/demo gimmicks or internal telemetry noise to the primary chrome.
- **Strict `<= 4` Text Elements Per Visual Zone & Ultra-Clean Settings:** Never stack more than **4 distinct text elements** (title, value, label, action/meta) inside a single card, header, strip, or visual zone. Let numbers, proportions, and whitespace speak; strip filler subtitles and micro-captions ruthlessly. **Settings panels, modals, and forms MUST stay ultra-minimal**: ZERO explanatory paragraphs under titles, ZERO helper subtitles under every setting row, ZERO walls of technical disclaimers/URLs/info clutter — let a crisp 1–2 word label + direct control carry the meaning on its own.

### Law 4 — Tactile Honesty (*Direct Manipulation Truth*)
- **Every Control Must Matter:** Every slider, radio, segmented bar, and inline edit must visibly recalculate numbers, charts, or rankings at `0 ms`. Never place two controls for the same model that do not stay synchronized.
- **True "Open Again Tomorrow" Persistence:** Every user-created item (`+ Add option`, added/renamed tasks, inline edited figures) MUST persist in workspace state (`$state` or `mergeStatements`) and survive both tab switching and `page.reload()`.
- **Cross-Screen Continuity:** Chained `@ToAssistant` screens MUST receive the user's live values (never drop back to hardcoded defaults).

### Law 5 — Meaningful Motion Choreography (*Physics That Explains*)
- **Motion Personality (*Premium / Deliberate Only — synced with `kinetic-morph-da`*):** `cubic-bezier(0.45, 0, 0.15, 1)` for hero morphs, FLIP rank glides, drawers, and Break-even transitions; `cubic-bezier(0.22, 0.61, 0.36, 1)` for crisp `150–180ms` tactile presses — **never linear for spatial movement**, **never playful/bouncy springs**, **never error shakes**, **never continuous ambient background loops**, and **never WebGL2 glass overhead**.
- **Micro-Narrative (`Setup → Action → Resolution`):** Every key interaction tells a crisp 3-beat story (intent → visible physical transformation → calm settled state) instead of an abrupt silent swap or noisy flash.
- **No Opacity-Only Critical State Feedback:** Pair opacity with a subtle spatial cue (`4–8px` glide, `0.985 -> 1` settle, or confirmation optical wave on deliberate lock/check actions) so the eye naturally tracks what just changed.
- **Calibrated Timing Budgets (`<= 8.33ms` 120 Hz work budget):** asymmetric hover `90ms` in / `140ms` out, tooltips/chips `90–150ms`, tactile press `140–160ms`, gliding menu highlight `180ms`, asymmetric Travel Lens `160ms` lead / `220ms` trail, FLIP rank glide & drawers `260–340ms`, delayed checklist choreography (`pop -> SVG tick -> strikethrough`), WAAPI stateful button width-morph `280ms`, single-shot streaming emergence `340–360ms` (with living blueprint dot-grid, clipped status sheen & zero-CLS crystallization), surgical `mergeStatements` coral rim spotlight fade `~900ms` (ONLY on patched blocks). Exits stay brisker than entrances (`150ms` vs `240ms` on modals).
- **Strict GPU & A11y Guardrails:** Animate ONLY `transform`, `opacity`, SVG `<clipPath><rect>` `scaleX`, SVG `stroke-dashoffset` (`pathLength={1}`), or CSS Grid `0fr <-> 1fr` (never `left` on slider thumbs; batch FLIP reads before writes; use `@property` horizontal scroll edge fade masks on `WorkspaceBar`). Isolate `backdrop-filter` away from high-frequency animating children. Gate hover styles with `@media (hover: hover)`, include full `@media (prefers-reduced-motion: reduce)` parity (including WAAPI `matchMedia` guards), and show crisp `:focus-visible` rings.

### Law 6 — Editorial Restraint & Optical Craft (*Zero AI Slop*)
- **Concentric Organic Radii (`outer = inner + padding` — Never Rigidly Straight):** Avoid stiff, boxy, right-angle straight-line layouts. Use generous concentric curvature (`22px–28px` surface shell `p-5` -> `14px–16px` tonal well `p-3.5` -> `10px–12px` controls, `rounded-full` for pills/docks) with disciplined 8pt/Gestalt spacing (tighter intra-group `8–12px`, clearly wider inter-group `24–36px`, generous breathing room) and bespoke brand geometry (zero generic icons/logos).
- **Calm, Non-Generic Motion:** Reject generic SaaS fade-up clichés and nervous/twitchy rapid animations; every motion must feel composed, deliberate, weighted, and continuous.
- **Single Contour & Tonal Layering:** Maximum `1` visible `1px` hairline border (`var(--line)`) per logical unit; use tonal surface steps (`#000000 -> #0A0A0B -> #121214` in dark, `#F8FAFC -> #FFFFFF -> #F1F5F9` in light) + top-left specular rim highlight, never nested bordered boxes.
- **Encres.** Apply [DESIGN.md §2](../../../DESIGN.md#2-encres) to every generated tool. Use amber for time, steel blue for spending, iris for plans and teal for comparisons. For a new use case, choose once by activity or stable space ID. Use semantic tokens for a single dominant ink on meaningful data marks. Keep text, controls, chrome, cards, checks and completion indicators neutral. Preserve independent status cues and distinguish series by shape and label.
- **Optical Precision & `>= 12px` Floor:** `font-variant-numeric: tabular-nums` in the clean sans-serif UI font (`Geist` / `Plus Jakarta Sans`) on every number, currency, KPI, slider value, score, and counter — **NEVER use coding monospace fonts (`SF Mono` / `Menlo` / `JetBrains Mono` / `.forma-mono`) on user-facing numbers/KPIs** (reserve monospace strictly for raw OpenUI Lang code in `</>`). Enforce a strict **`>= 12px` minimum** on all readable labels/axes/badges. `overscroll-contain` on scrollable panels; `max-w-[68ch]` prose cap; crisp factual copy with zero filler subtitles, zero emoji/sparkles, and zero neon gradients.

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
- **Themes.** Compare the same workspace in light and dark, from thumbnail to open view and after reload. Check the same ink family survives sorting and renaming. Verify 3:1 contrast for essential marks, 4.5:1 for normal text and legibility without colour.
- **Live States:** Initial stream, after slider drag + FLIP reorder, after `mergeStatements` patch, after `+ Add option` / task edit + `page.reload()`, and open `</>` inspector.
- Apply all 8 vetoes in `.agents/rules/human-design-veto.md` before giving any score.
