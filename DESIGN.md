# DESIGN.md — Forma Visual & Motion Identity

## 1. Aesthetic Direction: Calm Apple Editorial ("Slow Burn")

Forma treats every AI answer as a **calm, tactile, single-purpose instrument**, never a wall of chat bubbles and never flashy "AI neon" decoration.

- **Clarity in 2 seconds:** Clear typographic hierarchy, generous whitespace, scannable metrics, immediate interactive handles.
- **Zero AI Slop:** No purple/cyan neon glows, no gradient headline text, no decorative sparkle badges, no unnecessary subtitles under headings or cards, no box-inside-box borders.
- **Direct Manipulation First:** Every generated surface invites immediate clicking, dragging, filtering, toggling, and chaining into the next surface without retyping.

---

## 2. Semantic Color Tokens (Light & Dark WCAG AA)

Never hardcode `#ffffff`, `#000000`, `bg-white`, or `#1D1D1F` inside components. Use CSS variables exclusively:

| Token | Light Mode | Dark Mode | Usage |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#F7F7F5` | `#0F1012` | Application canvas |
| `--surface` | `#FFFFFF` | `#16181C` | Primary elevated workspace cards & surfaces |
| `--surface-alt` | `#F1F1EE` | `#1E2127` | Nested tonal wells (replaces nested borders) |
| `--surface-hover` | `#EAEAE6` | `#262A32` | Interactive hover fill |
| `--fg` | `#141517` | `#F3F4F6` | Primary text & active headings |
| `--fg-muted` | `#5C6069` | `#9CA3AF` | Secondary metadata & labels |
| `--line` | `rgba(20, 21, 23, 0.09)` | `rgba(255, 255, 255, 0.09)` | Single-contour 1px hairline border |
| `--line-strong` | `rgba(20, 21, 23, 0.16)` | `rgba(255, 255, 255, 0.16)` | Interactive input / focus edge |
| `--accent` | `#141517` | `#F3F4F6` | Primary monochrome high-contrast CTA |
| `--accent-fg` | `#FFFFFF` | `#111214` | Text on primary monochrome CTA |
| `--signal` | `#C85524` | `#EB7340` | Subtle warm ember accent (sliders, active indicators, Burn The Chat nod — restrained, never neon) |
| `--positive` | `#16794B` | `#34D399` | Positive deltas / completed progress |
| `--warning` | `#B45309` | `#FBBF24` | Cautions / trade-offs |

---

## 3. Geometry, Concentric Radii & Anti-Bloat Rules

- **Concentric Formula:** `outerRadius = innerRadius + padding`.
  - Surface shell: `rounded-[22px] p-5` -> inner tonal well: `rounded-[14px] p-3.5` -> inner chip/control: `rounded-[8px]`.
  - Floating command bar: `rounded-full p-1.5` -> pill buttons: `rounded-full`.
- **Single Contour:** Maximum 1 border per logical unit. Inside a bordered card, use `bg-[var(--surface-alt)]` or `divide-y divide-[var(--line)]`, never nested bordered cards.
- **Ghost Toolbars:** Secondary top-bar and card header buttons are borderless ghost controls (`h-8`, `h-8 w-8` icon targets) separated by slim `h-3.5 w-px bg-[var(--line)]` dividers.
- **Optical Precision:**
  - `font-variant-numeric: tabular-nums` on every number, slider value, currency, percentage, latency metric, and progress counter.
  - Icon-side padding `-2px` (`ps-2.5 pe-3.5` for leading icon).
  - Prose reading measure capped at `max-w-[68ch]`.
  - `overscroll-contain` on every scrollable container.

---

## 4. Calm, Original Streaming Motion System

- **Primary Curve (`--ease-out`):** `cubic-bezier(0.22, 0.61, 0.36, 1)` — smooth deceleration, **zero bounce, zero elastic overshoot**.
- **Calibrated Durations:**
  - Tactile press: `150ms`, `scale(0.97)`
  - Hover color/surface shifts: `180ms`
  - Segmented pill glide & popovers: `220ms` in / `150ms` out
  - Streaming OpenUI block emergence: `360ms` gentle upward glide (`8px -> 0`) + opacity (`0 -> 1`) + subtle blur-clear (`2px -> 0` or pure opacity/transform GPU-only) — **zero layout jump, zero twitchy re-animation on stream updates**.
  - Surface transition: `340ms` calm spatial crossfade.
- **GPU-Only Guardrails:** Animate ONLY `transform`, `opacity`, `clip-path`, or CSS Grid `0fr <-> 1fr`. Never animate `height: auto`, `width`, `box-shadow`, or `layoutId` across heavy lists.
- **Accessibility:** Full `@media (prefers-reduced-motion: reduce)` disablement, `@media (hover: hover)` hover scoping, `-webkit-tap-highlight-color: transparent`, visible `:focus-visible` ring (`2px solid var(--signal)`).
