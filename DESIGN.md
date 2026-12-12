# DESIGN.md — Forma Visual & Motion Identity

## 1. Aesthetic Direction: Pure Monochrome + Liquid Glass ("Slow Burn", LOT 12)

Forma treats every AI answer as a **calm, tactile, single-purpose instrument**, never a wall of chat bubbles and never flashy "AI neon" decoration.

- **Clarity in 2 seconds:** Clear typographic hierarchy, generous whitespace, scannable metrics, immediate interactive handles.
- **Zero AI Slop:** No neon purple/blue gradients, no blue-on-blue AI slop in dark mode, no gradient headline text, no decorative sparkle badges, no bounce, no neon glows, no unnecessary subtitles under headings or cards, no box-inside-box borders.
- **Direct Manipulation First:** Every generated surface invites immediate clicking, dragging, filtering, toggling, and chaining into the next surface without retyping.
- **Studio Typography:** Geist (primary) + Plus Jakarta Sans for UI/prose and **all** numbers; JetBrains Mono reserved strictly for OpenUI Lang in `</>` and the CLI command. Served locally from Fontsource variable packages; consumed only through `--font-sans` / `--font-mono` in `tokens.css`.

---

## 2. Pure Monochrome Semantic Colour Tokens (Light & Dark WCAG AA)

Never hardcode `#ffffff`, `#000000`, `bg-white`, or raw hexes inside components. Use CSS variables exclusively. Raw values live only in `src/styles/tokens.css` (and the SVG data-URI favicon in `index.html`).

**Dark mode is pure monochrome black — ZERO blue-on-blue anywhere:** `#000000` canvas, `#0a0a0b` surface, `#121214` alt, `#1a1a1e` hover, `#ffffff` fg/accent/signal, `#e4e4e7` signal-ink, `#a1a1aa` muted, `#22c55e` positive, `#f97316` prism-warm at `<= 3%` of any surface (pivot node, patch halo, patched lines only — never a fill wash over content), `#fbbf24` warning. **Light mode stays crisp Architectural White** (`#f8fafc` canvas, `#ffffff` surface) with its cobalt signal reserved for small accents so code tokens clear AA.

| Token | Light Mode | Dark Mode (Pure Monochrome) | Usage |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#f8fafc` | `#000000` | Application canvas (architectural white / OLED pure black) |
| `--surface` | `#ffffff` | `#0a0a0b` | Primary elevated workspace cards & surfaces |
| `--surface-alt` | `#f1f5f9` | `#121214` | Nested tonal wells (replaces nested borders) |
| `--surface-hover` | `#e2e8f0` | `#1a1a1e` | Interactive hover fill |
| `--fg` | `#090d16` | `#ffffff` | Primary text & active headings |
| `--fg-muted` | `#475569` | `#a1a1aa` | Secondary metadata & labels |
| `--line` | `rgba(9, 13, 22, 0.09)` | `rgba(255, 255, 255, 0.09)` | Single-contour 1px hairline border |
| `--line-strong` | `rgba(9, 13, 22, 0.17)` | `rgba(255, 255, 255, 0.17)` | Interactive input / focus edge |
| `--accent` | `#090d16` | `#ffffff` | Primary monochrome high-contrast CTA |
| `--accent-fg` | `#ffffff` | `#000000` | Text on primary monochrome CTA |
| `--signal` | `#2563eb` | `#ffffff` | Trajectory (sliders, active indicators, streaming caret); pure white in dark — zero blue |
| `--signal-ink` | `#1d4ed8` | `#e4e4e7` | Signal reserved for small text so tokens clear AA |
| `--signal-soft` | `rgba(37, 99, 235, 0.12)` | `rgba(255, 255, 255, 0.10)` | Signal wash backgrounds |
| `--positive` | `#047857` | `#22c55e` | Signed gains and compact confirmations |
| `--positive-soft` | `rgba(4, 120, 87, 0.12)` | `rgba(34, 197, 94, 0.13)` | Small confirmation backgrounds |
| `--prism-warm` | `#c2410c` | `#f97316` | Surgical mergeStatements patch halo, patched lines/badges, and discreet pre-crossing whisper (`<= 3%`) |
| `--prism-warm-soft` | `rgba(194, 65, 12, 0.12)` | `rgba(249, 115, 22, 0.14)` | Warm prism wash |
| `--warning` | `#b45309` | `#fbbf24` | Cautions / trade-offs |
| `--warning-soft` | `rgba(180, 83, 9, 0.12)` | `rgba(251, 191, 36, 0.14)` | Warning wash |
| `--scrim` | `rgba(5, 6, 9, 0.48)` | `rgba(0, 0, 0, 0.78)` | Modal scrim (dark in both themes) |
| `--chart-*` | Cobalt area at 0.22 | White curve and neutral shading after break-even | Projection area and crossover shading |
| `--allocation-secondary` | `#94a3b8` | `#65656e` | Secondary allocation segments |
| `--glass-surface` / `--glass-lens` / `--glass-capsule` | `rgba(255,255,255,0.86)` / `0.94` / `0.56` | `rgba(12,12,14,0.84)` / `rgba(255,255,255,0.12)` / `0.16` | Rim-lit liquid glass (see §5) |
| `--shadow-card` | soft layered neutral drops | specular top hairline + deep OLED drops (no colour tint) | Elevation-coupled shadows |
| `--shadow-z2` / `--shadow-z3` / `--shadow-lens` | inset rim + `0 0 0 1px` hairline ring | inset rim `0.14–0.24` white + hairline ring `0.08–0.10` | Popover `z2`; modal/tooltip `z3`; travel lens |

### Signature Forma Mark (Monochrome)

The Forma mark is an F on a 24×24 grid. A curved ribbon in `--fg` frames a smaller stroke in `--fg-muted`. Keep both paths aligned with `public/favicon.svg`. The top bar uses a static mark at rest. A subtle opacity shift runs while streaming and respects reduced motion.

---

## 3. Typography Scale & Floor

- **Families:** `--font-sans: "Geist Variable", "Plus Jakarta Sans Variable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;` · `--font-mono: "JetBrains Mono Variable", ui-monospace, "SF Mono", Menlo, Consolas, monospace;`
- **Strict monospace ban:** JetBrains Mono is **never** used for user-facing numbers, KPIs, currency, percentages, slider values, or metrics — **zero exceptions**. All numerals render in Geist / Plus Jakarta Sans with `font-variant-numeric: tabular-nums`. Hero amounts add `-0.025em` tracking. JetBrains Mono is reserved strictly for OpenUI Lang in `</>` and the CLI command.
- **Floor: zero text smaller than `12px` anywhere.** Micro-labels and badges sit at `12px`; controls and inputs at `12–13px`; body copy at `13px`+; headings at `14px`+.
- **Optical precision:** `tabular-nums` on every number; prose reading measure capped at `max-w-[68ch]`; `overscroll-contain` on every scrollable container.

---

## 4. Geometry, Concentric Radii & Anti-Bloat Rules

- **Concentric Formula:** `outerRadius = innerRadius + padding`.
  - Surface shell: `rounded-[22px] p-5` -> inner tonal well: `rounded-[14px] p-3.5` -> inner chip/control: `rounded-[8px]`.
  - Floating command bar: `rounded-full p-1.5` -> pill buttons: `rounded-full`.
- **Single Contour:** Maximum 1 border per logical unit. Inside a bordered card, use `bg-[var(--surface-alt)]` or `divide-y divide-[var(--line)]`, never nested bordered cards.
- **First visit.** Offer four entry points for the day, monthly spending, a project and quotes. Keep examples collapsed. A free-text field accepts typed requests and files. Show the processing mode next to that field.
- **Returning home.** Place the current spaces directly below the field. Each card pairs a name with a useful value and a small chart drawn from its live state. Prefer the actual next action, pending work or a save warning over a generic subtitle.
- **One header.** Forma returns home. The space title opens the switcher and renaming control. The overflow menu holds secondary actions and settings. The save label describes actual storage state. The bottom prompt names the current task. Essential actions must remain usable without keyboard shortcuts.
- **Direct edits.** Make manual changes available in the tool. A proposed source change stays separate until the user applies it. Return to the updated value and keep undo within reach. In narrow project views stack branches below a named root and keep the view picker on screen.
- **0px Occlusion:** No fixed overlay may cover workspace content at 1440×900, 1280×800 or 420×844.

---

## 5. Calm Motion & Liquid Glass System

**Progress.** Timelines and checklists show one monochrome ring next to the rolling count. Leave at least 12 px before the list. Numeric ratios use a 3 px muted rail that keeps its colour at 100%. Reserve the warm overrun cue for exceeded limits. Checks, toggles, guide lines and selection cues stay neutral.

- **Primary Morph Curve (`--ease-morph` / `--ease-out`):** `cubic-bezier(0.45, 0, 0.15, 1)` — silky continuous morph, **zero bounce, zero elastic overshoot**. **Secondary Tactile Curve (`--ease-tactile`):** `cubic-bezier(0.22, 0.61, 0.36, 1)` for press feedback (`forma-press`) only.
- **Calibrated Durations:**
  - Tactile press: `150ms`, `scale(0.97)` (`--ease-tactile`)
  - Hover color/surface shifts: `180ms`
  - Segmented pill / Travel Lens glide, drawer, liquid expand: `280ms var(--ease-morph)` (drawer uses `--dur-surface` morph; break-even glide `280ms`)
  - Modal enter: `260ms var(--ease-morph)`; lock confirm `280ms`; merge check `260ms`; mask-line roll `320ms`; optical wave `420–560ms` (hold-sensitive)
  - Streaming OpenUI block emergence: `360ms` gentle upward glide (`10px -> 0`, `scale(0.992 -> 1)`) + opacity (`0 -> 1`) — **zero layout jump, zero twitchy re-animation on stream updates**.
  - Surface transition: `340ms` calm spatial crossfade.
- **4 GPU-Light Liquid Glass Gestures (in `glass.css`, imported at line 1 of `motion.css`):**
  1. **Travel Lens (`.forma-travel-lens`, `useTravelLens.ts`):** a rim-lit glass pill (`--glass-lens`, `blur(12px) saturate(140%)`, `--shadow-lens`) that glides behind the active tab/item at `280ms var(--ease-morph)`; first measurement snaps with `transition: none` (`ready=false`), later switches glide. Pointer-events none, zero occlusion.
  2. **Hold-to-Lens Slider (`.forma-range-*`):** native invisible `<input type="range">` (keyboard + AT honest, thumb tracks pointer at `0 ms` — ZERO transition on `left`) over a drawn track/fill/thumb; at rest the thumb is a crisp pure-white circular precision thumb (`--thumb-bg` / `--thumb-border`) against the dark carbon well, morphing smoothly into a `40×22px` liquid-glass capsule (`--glass-capsule`, `blur(4px)`, `--shadow-z2`) when held.
  3. **Merge Action & Liquid Expand (`.forma-liquid-expand`, `.forma-lock-confirm`, `.forma-merge-check`):** confirmation areas expand via CSS Grid `0fr <-> 1fr` at `280ms var(--ease-morph)` (never `height: auto`); lock/merge icons settle once with a calm scale/translate (`0.82→1` / `0.75→1`, zero bounce). **Mask-Line Roll (`.forma-mask-clip` / `.forma-mask-roll`)** rolls changed text up inside a clipped line at `320ms`. **Rim-lit glass surfaces:** `.forma-glass-popover` (`z2`, blur `16px`), `.forma-glass-modal` / `.forma-glass-tooltip` (`z3`, blur `16px`/`14px`) — elevation-coupled shadows `z1 -> z3`, no colour tint.
  4. **Confirmation Optical Wave (`.forma-optical-wave`, `useOpticalWave.ts`) — Anticipation + Hold-Sensitive Concentric Ring:** strictly reserved for deliberate confirmation gestures (`Lock decision`, checklist/timeline check-off, `Copy` / `Patch` submit — never hover or slider drags). Press gives tactile anticipation (`.forma-wave-host:active` `scale(0.975)`; `.forma-wave-row:active .forma-check-glyph` `scale(0.92)`, zero row jitter), and release emits a crisp concentric ring from the exact pointer origin (keyboard falls back to centre): `scale(0.2 -> 2.4–3.3)`, `opacity 0.65 -> 0`, `420–560ms var(--ease-morph)`, growing with press hold duration (`0–600ms`). Tones map through tokens only (`signal` -> `--signal`, `positive` -> `--positive`, `warm` -> `--prism-warm`; on primary accent buttons all three — `signal`/`positive`/`warm` — remap to `--accent-fg` via `.forma-wave-on-accent` for `>= 12:1` wave contrast in both themes), balanced on pure-black dark and architectural-white light; GPU-only `transform` + `opacity`, zero React state churn, wave node auto-cleans on `animationend` plus a safety timer, and zero waves are emitted under `prefers-reduced-motion`.
- **Patching & Charts (in `motion.css`, the single source — no inline `<style>` patch CSS):**
  - `.forma-patch-pulse` / `.forma-patch-pulse-b` alternate keyframe names so repeated `mergeStatements` patches replay cleanly; halo uses `--prism-warm-soft` wash with a `--prism-warm` inset ring.
  - `.forma-line-patched` uses `--prism-warm-soft` background and `inset 2px 0 0 var(--prism-warm)`.
  - `.forma-chart-draw` reveals via `clip-path: inset(0 100% 0 0)` -> `inset(0 0 0 0)` over `640ms var(--ease-out) 60ms both`.
  - `.forma-curve-glow` in dark mode is pure optical white/silver: `drop-shadow(0 0 5px rgba(255, 255, 255, 0.24))` — **ZERO blue**.
- **GPU-Only Guardrails:** Animate ONLY `transform`, `opacity`, `clip-path`, or CSS Grid `0fr <-> 1fr` (travel-lens `width`/`height` are the sole measured-geometry exception, driven by `useTravelLens`). Never animate `height: auto` or `layoutId` across heavy lists.
- **Accessibility:** Full `@media (prefers-reduced-motion: reduce)` parity in both `motion.css` and `glass.css` — travel lens, thumb capsule, liquid expand (snaps cleanly via `data-open`), lock/merge/mask/optical-wave animations all disabled (zero waves emitted) with resting visual state intact; `@media (hover: hover)` hover scoping, `-webkit-tap-highlight-color: transparent`, visible `:focus-visible` ring (`2px solid var(--signal)`).
