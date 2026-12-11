# DESIGN.md — Forma Visual & Motion Identity

## 1. Aesthetic Direction: Obsidian Prism ("Slow Burn")

Forma treats every AI answer as a **calm, tactile, single-purpose instrument**, never a wall of chat bubbles and never flashy "AI neon" decoration.

- **Clarity in 2 seconds:** Clear typographic hierarchy, generous whitespace, scannable metrics, immediate interactive handles.
- **Zero AI Slop:** No neon purple gradients, no gradient headline text, no decorative sparkle badges, no bounce, no unnecessary subtitles under headings or cards, no box-inside-box borders.
- **Direct Manipulation First:** Every generated surface invites immediate clicking, dragging, filtering, toggling, and chaining into the next surface without retyping.
- **Studio Typography:** Plus Jakarta Sans for UI/prose, JetBrains Mono for OpenUI Lang, numbers and code. Loaded via Google Fonts in `index.html`; consumed only through `--font-sans` / `--font-mono` in `tokens.css`.

---

## 2. Obsidian Prism Semantic Colour Tokens (Light & Dark WCAG AA)

Never hardcode `#ffffff`, `#000000`, `bg-white`, or `#1D1D1F` inside components. Use CSS variables exclusively. Raw values live only in `src/styles/tokens.css` (and the SVG data-URI favicon in `index.html`).

| Token | Light Mode | Dark Mode | Usage |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#f8fafc` | `#050609` | Application canvas (pure architectural white / true deep obsidian ink, no beige, no grey slate) |
| `--surface` | `#ffffff` | `#0c0f16` | Primary elevated workspace cards & surfaces |
| `--surface-alt` | `#f1f5f9` | `#131824` | Nested tonal wells (replaces nested borders) |
| `--surface-hover` | `#e2e8f0` | `#1a2131` | Interactive hover fill |
| `--fg` | `#090d16` | `#f8fafc` | Primary text & active headings |
| `--fg-muted` | `#475569` | `#94a3b8` | Secondary metadata & labels |
| `--line` | `rgba(9, 13, 22, 0.09)` | `rgba(255, 255, 255, 0.09)` | Single-contour 1px hairline border |
| `--line-strong` | `rgba(9, 13, 22, 0.17)` | `rgba(255, 255, 255, 0.17)` | Interactive input / focus edge |
| `--accent` | `#090d16` | `#f8fafc` | Primary monochrome high-contrast CTA |
| `--accent-fg` | `#ffffff` | `#050609` | Text on primary monochrome CTA |
| `--signal` | `#2563eb` | `#3b82f6` | Cobalt decision trajectory (sliders, active indicators, streaming caret) |
| `--signal-ink` | `#1d4ed8` | `#60a5fa` | Cobalt reserved for small text so code tokens clear AA |
| `--signal-soft` | `rgba(37, 99, 235, 0.12)` | `rgba(59, 130, 246, 0.18)` | Cobalt wash backgrounds |
| `--positive` | `#047857` | `#34d399` | Positive deltas / completed progress |
| `--positive-soft` | `rgba(4, 120, 87, 0.12)` | `rgba(52, 211, 153, 0.16)` | Positive wash |
| `--prism-warm` | `#c2410c` | `#fb923c` | Warm prism pivot only: logo node, live patch halo, patched lines/badges (restrained, never neon) |
| `--prism-warm-soft` | `rgba(194, 65, 12, 0.12)` | `rgba(251, 146, 60, 0.18)` | Warm prism wash |
| `--warning` | `#b45309` | `#fbbf24` | Cautions / trade-offs |
| `--warning-soft` | `rgba(180, 83, 9, 0.12)` | `rgba(251, 191, 36, 0.16)` | Warning wash |
| `--scrim` | `rgba(5, 6, 9, 0.48)` | `rgba(2, 3, 6, 0.72)` | Modal scrim (dark in both themes) |
| `--shadow-card` (dark) | — | `0 1px 0 rgba(255, 255, 255, 0.10) inset, 0 14px 36px -18px rgba(0, 0, 0, 0.85)` | Specular top hairline + deep drop on obsidian |
| `--shadow-dock` (dark) | — | `0 1px 0 rgba(255, 255, 255, 0.08) inset, 0 18px 44px -12px rgba(0, 0, 0, 0.82)` | Specular top hairline + deep dock drop |

### Signature Forma Mark

An original 24×24 geometric monogram (`viewBox="0 0 24 24"` in `TopBar.tsx`, mirrored as the `index.html` favicon): a rounded architectural prism frame, two clean intersecting trajectory arcs crossing at the centre pivot `(12, 12)` — a muted counter-trajectory under a primary cobalt ascending trajectory — and a warm prism pivot node (soft glow ring + crisp core). The favicon uses the deep-obsidian background `#0C0F16`, cobalt `#3B82F6` and counter-arc `#94A3B8` so it stays razor-sharp at 16px.

---

## 3. Typography Scale & Floor

- **Families:** `--font-sans: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;` · `--font-mono: "JetBrains Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace;`
- **Floor: zero text smaller than `12px` anywhere.** Micro-labels and badges sit at `12px`; controls and inputs at `12–13px`; body copy at `13px`+; headings at `14px`+.
- **Optical precision:** `font-variant-numeric: tabular-nums` on every number, slider value, currency, percentage and metric; prose reading measure capped at `max-w-[68ch]`; `overscroll-contain` on every scrollable container.

---

## 4. Geometry, Concentric Radii & Anti-Bloat Rules

- **Concentric Formula:** `outerRadius = innerRadius + padding`.
  - Surface shell: `rounded-[22px] p-5` -> inner tonal well: `rounded-[14px] p-3.5` -> inner chip/control: `rounded-[8px]`.
  - Floating command bar: `rounded-full p-1.5` -> pill buttons: `rounded-full`.
- **Single Contour:** Maximum 1 border per logical unit. Inside a bordered card, use `bg-[var(--surface-alt)]` or `divide-y divide-[var(--line)]`, never nested bordered cards.
- **Ghost Toolbars:** Secondary top-bar and card header buttons are borderless ghost controls (`h-8`, `h-8 w-8` icon targets) separated by slim `h-3.5 w-px bg-[var(--line)]` dividers. `WorkspaceBar` stays a single crisp `h-7`/`h-8` row (zero wrap, zero overflow at 420px & 1280px).
- **0px Occlusion:** No fixed overlay may cover workspace content at 1440×900, 1280×800 or 420×844.

---

## 5. Calm, Original Streaming Motion System

- **Primary Curve (`--ease-out`):** `cubic-bezier(0.22, 0.61, 0.36, 1)` — smooth deceleration, **zero bounce, zero elastic overshoot**.
- **Calibrated Durations:**
  - Tactile press: `150ms`, `scale(0.97)`
  - Hover color/surface shifts: `180ms`
  - Segmented pill glide & popovers: `220ms` in / `150ms` out
  - Streaming OpenUI block emergence: `360ms` gentle upward glide (`8px -> 0`) + opacity (`0 -> 1`) — **zero layout jump, zero twitchy re-animation on stream updates**.
  - Surface transition: `340ms` calm spatial crossfade.
- **Patching & Charts (in `motion.css`, the single source — no inline `<style>` patch CSS):**
  - `.forma-patch-pulse` / `.forma-patch-pulse-b` alternate keyframe names so repeated `mergeStatements` patches replay cleanly; halo uses `--prism-warm-soft` wash with a `--prism-warm` inset ring.
  - `.forma-line-patched` uses `--prism-warm-soft` background and `inset 2px 0 0 var(--prism-warm)`.
  - `.forma-chart-draw` reveals via `clip-path: inset(0 100% 0 0)` -> `inset(0 0 0 0)` over `640ms var(--ease-out) 60ms both`.
  - `.forma-curve-glow` adds subtle dark-mode optical depth (`drop-shadow`) on active curves only.
- **GPU-Only Guardrails:** Animate ONLY `transform`, `opacity`, `clip-path`, or CSS Grid `0fr <-> 1fr`. Never animate `height: auto`, `width`, `box-shadow`, or `layoutId` across heavy lists.
- **Accessibility:** Full `@media (prefers-reduced-motion: reduce)` disablement covering `.forma-patch-pulse`, `.forma-patch-pulse-b`, `.forma-chart-draw`, `.forma-breakeven-glide`, `.forma-modal-enter` and `.forma-verdict-chip`, `@media (hover: hover)` hover scoping, `-webkit-tap-highlight-color: transparent`, visible `:focus-visible` ring (`2px solid var(--signal)`).
