---
name: kinetic-morph-da
description: Mandatory Art Direction & Fluid Motion Craft skill for Forma — enforces silky continuous morph transitions (cubic-bezier(0.45, 0, 0.15, 1)), iOS-grade rim-lit glass, elevation-coupled shadows, Geist typography, clip-mask text reveals, live chart choreography, and zero-cut visual continuity for both live UI and 60fps product launch videos.
---

# Kinetic Morph Art Direction & Fluid Motion Craft (MANDATORY)

> **North Star:** *Nothing abruptly cuts or pops out of nowhere. Every state grows smoothly out of the previous shape, surface, or number — with optical glass depth, crisp Geist typography, and zero bounce, zero neon glow, zero visual noise.*

---

## 1. Signature Motion Curve & Physics

- **Primary Morph Curve (Hero & Spatial Transitions):** `cubic-bezier(0.45, 0, 0.15, 1)` — silky symmetric-decelerated glide where acceleration feels intentional and landing feels weightless.
  - Hero morphs / panel expansions / modal & island transitions: `360ms–650ms` (live UI) · `750ms–800ms` (launch video).
  - FLIP list/rank reorders & chart break-even glides: `260ms–340ms`.
  - Micro tactile response (press, check pop, hover shift): `140ms–220ms` (`cubic-bezier(0.22, 0.61, 0.36, 1)`).
- **Strict Continuity Law (No Hard Cuts):** Never snap-swap two views when one element can morph its `transform`, `border-radius`, scale, or clip mask into the next state (e.g., pill -> input, chip -> expanded panel, tab -> active surface, card reorder via FLIP).
- **Mask-Line Typography Rolls:** Headline and status swaps glide vertically through a clean `overflow: hidden` / `clip-path` mask line (`translate3d(0, 100%, 0) -> 0`) instead of static text replacement or opacity-only flicker.
- **Zero-Jump Discipline:** Audit transitions for single-frame jumps, alpha pops, or layout jitter. Always use `tabular-nums` on every counting/changing figure so digits never smear or dance horizontally.

---

## 2. Visual Material System (Optical Glass, Depth & Typography)

- **Typography:** **`Geist`** (or `Plus Jakarta Sans` / `SF Pro Display` fallback) for ALL headlines, UI copy, **and ALL user-facing numbers, KPIs, prices, currency totals, scores, and chart readouts** with `font-variant-numeric: tabular-nums` (tight display tracking `-0.025em` on hero figures so digits align cleanly with zero jitter while keeping refined editorial geometry).
  - **STRICT BAN on Monospace for KPIs & Currency:** NEVER use coding monospace fonts (`ui-monospace`, `SF Mono`, `Menlo`, `JetBrains Mono`, `Geist Mono`, `.forma-mono`) on KPI tiles, money amounts, percentages, scores, badges, or chart totals — monospace looks clunky and terminal-like. Reserve monospace **exclusively** for raw OpenUI Lang source code inside the `</>` Inspector (and technical hex/bezier snippets).
  - **Zero Cropped Type:** Never clip ascenders, descenders, badges, or pills. Minimum `12px` for any readable label, axis, or metadata.
- **True Layered Glass (Popovers, Floating Tooltips, Modals, Command Bar):**
  - Translucent frosted backdrop (`backdrop-filter: blur(16px) saturate(140%)`),
  - Restrained chromatic surface tint (never muddy gray),
  - **Directional Rim Light:** crisp `1px` specular gradient edge (`rgba(255,255,255,0.16)` top-left fading to `rgba(255,255,255,0.05)` bottom-right in dark mode; crisp hairline in light mode).
- **Elevation-Coupled Soft Shadows:** Shadow blur, spread, and vertical offset scale proportionally with each surface's physical height:
  - Resting surface (`z0/z1`): crisp hairline + whisper shadow.
  - Lifted controls / active pills (`z2`): medium diffuse shadow.
  - Floating tooltips / modals / command dock (`z3`): deep layered ambient shadow + top rim light.
- **True Pure Black Dark Canvas & Anti-Halation Craft (ZERO Blue-on-Blue AI Palette):**
  - Canvas: pure deep OLED black `#000000` (or `#030304`), Surface card: neutral obsidian `#0A0A0B`, Tonal well: neutral carbon `#121214`, Hover: `#1A1A1E`.
  - **Anti-Halation Primary Ink:** Use crisp optical off-white **`#F4F4F5` / `#FAFAFA`** for primary text & active lines on `#000000`/`#0A0A0B` (kills retinal halation/glare while reading as pure white), paired with APCA-legible neutral silver **`#A1A1AA`** for secondary metadata.
  - **Tonal & Hairline Elevation on Black:** Since dark drop shadows vanish on `#000000`, communicate depth via **tonal surface steps** (`#000000 -> #0A0A0B -> #121214 -> #1A1A1E`) plus razor-sharp `1px` specular hairlines (`rgba(255,255,255,0.10)` border + `inset 0 1px 0 rgba(255,255,255,0.16)` top-left rim light).
  - **STRICT BAN on Blue-on-Blue / Blue-to-Emerald AI Slop:** NEVER tint dark backgrounds navy-blue (`#0C0F16`/`#131824`), NEVER paint section labels/sliders/curves in electric blue + emerald gradients on dark blue surfaces. Keep dark mode **95% pure monochrome black & crisp white** (Leica / Vercel / Apple Pro precision): white primary curves/sliders/active states, quiet clinical green (`#22C55E`) ONLY for positive gains / `Break-even` / `✓` locks, and restrained warm amber-coral (`#F97316`, <= 3% of surface) ONLY for surgical `mergeStatements` patch pulses.
  - Light mode stays architectural crisp white (`#F8FAFC` canvas, `#FFFFFF` card, `#F1F5F9` well, `#09090B` ink, `#475569` muted).

---

## 3. Living Generation Choreography (*Make the Process Part of the Experience*)

Never hide AI/OpenUI generation behind a dead spinner, blank box, or fake linear progress bar. Turn creation itself into calm, spatial visual theater:
- **Subtle Blueprint Canvas:** During surface creation, reveal a restrained architectural dot-grid / hairline scaffold (`opacity <= 0.12` neutral, zero neon) that signals active spatial construction.
- **3-Stage Progressive Crystallization:**
  1. **Intent Handoff (`0–180ms`):** Prompt pill transitions cleanly while exact, factual micro-status text updates from the real stream state (*"Parsing inputs…" → "Mapping trajectories…" → "Assembling live controls…"* — NEVER generic `"Loading…"`) with a quiet **clipped text luminance sheen** (`-webkit-background-clip: text`, `background-position: 100% 0 -> 0% 0`) that stops cleanly the instant the surface locks.
  2. **Staged Domino Blueprint (`180–450ms`):** Structural slots emerge sequentially (Header → Key Metrics → Primary Visual → Controls) with gentle `35–50ms` stagger on `cubic-bezier(0.45, 0, 0.15, 1)` — never all pulsing simultaneously.
  3. **In-Slot Crystallization:** Real OpenUI components materialize smoothly INTO their exact slot ONCE (zero layout jump, zero twitchy re-animation on later stream ticks, numbers settling cleanly in `tabular-nums`, curves drawing along their path).
- **Zero-CLS Single-Mount Architecture:** Reserve predictable bounding height via a single-mount container shell (`useTransition` for non-blocking stream updates) so incoming OpenUI components crystallize into their exact slot with `0` layout shift and NEVER re-trigger mount animations on subsequent SSE chunks.
- **Graceful Stop:** Interrupting a stream immediately locks all cleanly rendered blocks in place instead of wiping the canvas.

---

## 4. Data-Viz & Micro-Interaction Choreography

- **Chart Emergence & Continuous Live Morphing (Browser-Safe SVG Engineering — ZERO Frame-to-Frame Snapping):**
  1. Primary metric counts up smoothly (`tabular-nums`, sans-serif) on reveal / state jump.
  2. **Continuous rAF Path & Radar Interpolation (MANDATORY):** When sliders move, presets toggle, or `mergeStatements` patches change series data, **NEVER snap `<path d="...">`, Y-axis domains, `Break-even` coordinates, or `SpotlightRadar` polygon vertices in a single raw jump!** Smoothly damp rendered point coordinates and domain bounds toward target values in a lightweight `requestAnimationFrame` loop (`factor = 1 - Math.exp(-dt * 18)` — silky liquid deformation at 60–120 fps, settling cleanly to exact targets within `< 0.1px` and stopping the rAF loop completely when settled so idle CPU is `0%`, instant snap under `prefers-reduced-motion`).
  3. **SVG Draw-In Gotcha (Critical):** NEVER animate CSS `clip-path: inset(...)` directly on an SVG `<g>` element (fails/clips to `0px` in Chrome/WebKit). Always animate a `<rect>` inside an SVG `<clipPath>` via `transform: scaleX(0 -> 1)` with `transform-box: fill-box; transform-origin: left center` on `cubic-bezier(0.45, 0, 0.15, 1)`.
  4. **True Dual-Zone Crossover Fill:** Use Fritsch-Carlson monotone cubic splines (zero overshoot) + exact mathematical intersection point + clean two-region fill polygons (soft warm coral before break-even, clinical emerald after break-even) + non-color series differentiation (solid vs dashed stroke).
  5. **HTML Floating Tooltip over SVG:** Render hover/scrub readouts as an edge-clamped HTML frosted-glass `<div>` positioned via GPU `transform` (never SVG `<foreignObject>`), paired with `pointer-events: none` crosshair lines, `ArrowLeft`/`ArrowRight` keyboard scrub, and `aria-live="polite"`.
- **Zero-Jump In-Place Patching (`0 px` Vertical Layout Shift):** Clicking a local or live patch button (`Protect mornings only`, `Stress-test +1.5%`) MUST NEVER insert/remove a status bar above the card (`StreamingStatusPill`) or flash `CommandDock` state on instant patches — that causes violent vertical page stutter. Only patched blocks pulse subtly with a directional coral rim (`--prism-warm`), while list height changes animate cleanly without snapping the whole viewport.
- **Pixel-Smooth Sliders (Zero Coarse-Step Stutter):** During pointer drag on `FormaRange`, track the continuous sub-step pointer ratio visually on the thumb and fill (`transform: translate3d` + `scaleX` at 120 Hz) while snapping the emitted domain value to `step`, and smoothly glide (`140ms cubic-bezier(0.22, 1, 0.36, 1)`) on direct track clicks or keyboard steps — eliminating robotic step-stutter completely.
- **Tactile Check & State Confirmation:** Checkboxes, lock toggles, and winner shifts combine crisp color transition (emerald `--positive`) with a subtle spatial settle (`scale`/`translate3d`), never opacity-only.
- **Surgical In-Place Patching:** Only changed blocks pulse briefly with a directional rim highlight and gentle `3px` vertical settle (`--prism-warm`), while untouched blocks stay rock-steady.
- **Liquid Split / Merge Continuity:** When a summary splits into items or tabs collapse/expand (e.g., Dynamic Island / pill morphs / `+ Add option` inline expansion), animate height via GPU-safe Grid `0fr <-> 1fr` + transform/opacity settle so nothing teleports.
- **4 GPU-Light Tactile Signatures (Pure CSS/SVG — ZERO WebGL2 Overhead):**
  1. **Asymmetric Travel Lens (`ChoiceBar` & Segmented Toggles):** Active option uses a sliding translucent rim-lit glass lens with directional **asymmetric edge stretch** (leading edge arrives in `160ms`, trailing edge follows in `220ms` on `cubic-bezier(0.25, 0.9, 0.3, 1)`), subtle press dip (`scale: 0.97`, `120ms`), and optional pointer-capture drag-to-select — feels physically liquid with zero WebGL.
  2. **Hold-to-Lens Slider Thumb (`SliderControl`):** At rest, the thumb is a crisp precision handle; while pressed/dragged (`:active` / pointer capture), it smoothly morphs into an elongated translucent rim-lit glass capsule (`backdrop-filter: blur(4px)`) that lets the active track shine visibly through the glass. Position MUST move via GPU `transform: translate3d(...)`, NEVER `left`.
  3. **Merge & Width-Morph Action Button + Liquid Command Capsule (`CommandDock`):**
     - Stateful buttons (`Copy verdict` → `Copied`, `Lock decision` → `Locked`, `Stress-test` → `Patched`) morph width smoothly via WAAPI (`el.animate([{ width: from }, { width }], { duration: 280, easing: "cubic-bezier(0.45, 0, 0.15, 1)" })`, `overflow: clip`) with micro-blur label swap (`blur(2px)`) and optional clipped text sheen while busy.
     - Floating `CommandDock` Capsule (approved v4): draggable with magnetic edge snapping (`transform: translate3d`, `0 px` resting occlusion), retracts into a clean compact Liquid Glass pill (`Ask or refine… ⌘K`) when an active workspace is open (with ZERO permanent bottom preset ribbon!); on the clean `"What are you deciding?"` home / `+ New` view, the Liquid Glass input + detached `+8px` circular Send orb sit centered and ready with 4 quiet 1-click starter chips below; on send or retract, the transient SVG liquid merge layer (`feGaussianBlur` + `feColorMatrix`) activates ONLY during the ~240ms contact/merge as the orb glides back into the bar, retracting smoothly into `[ Patching… ◌ ]` → `[ ✓ N patched ]` (subtle `scale(1.035)` glass swell + self-drawing SVG checkmark) → calm retracted pill. Zero WebGL2, full `prefers-reduced-motion` fallback.
  4. **Confirmation Optical Wave (Validation Feedback — Anticipation + Concentric Ripple):** Strictly reserved for deliberate confirmation gestures (`Lock decision`, `CheckItem` / `TimelineItem` check-off, `Copy` / `Patch` submit — NEVER on hover or slider drags). Pressing down gives subtle tactile anticipation (`scale(0.975)`), and releasing emits a crisp concentric optical ring wave from the exact pointer origin (`transform: scale(0.2 -> 2.8)`, `opacity: 0.65 -> 0`, `420–560ms` on `cubic-bezier(0.45, 0, 0.15, 1)`, scaling subtly with press hold duration), balanced for both pure black dark mode and architectural light mode, 100% GPU-only, disabled under `prefers-reduced-motion`.
- **5 Zero-Dependency Studio Interaction Primitives (AffectUI Craft — Pure CSS / WAAPI / SVG):**
  1. **Gliding Menu Highlight & Smart-Flip Popovers (`SelectControl`, `ExportMenu`, Dropdowns):** Single `pointer-events: none` highlight pill gliding smoothly (`transform: translateY` + `height`, `180ms`) across hovered/focused rows (including variable-height 2-line rows), smart viewport flip (`transform-origin: top|bottom center`, `translateY(±4px) scale(0.98)`, `200ms`), `180deg` chevron rotation (`240ms`), and **SVG Checkmark Self-Draw** (`pathLength={1}`, `stroke-dasharray: 1`, `stroke-dashoffset: 1 -> 0`, `260ms`, `40ms` delay).
  2. **Delayed Tactile Checklist Choreography (`ChecklistBoard`, `TimelineBoard`):** On check-off, run a crisp 4-beat sequence: (a) circle pop (`scale 0.9 -> 1.06 -> 1`, `220ms`) + Optical Wave; (b) SVG tick self-draw (`240ms`, `40ms` delay); (c) smooth animated strikethrough via `background-size: 0% 1px -> 100% 1px` (`420ms`, `140ms` delay, zero reflow); (d) progress bar GPU `scaleX` + 1-pass key-remounted luminance sheen + rolling step counter (`translateY(60%) -> 0`).
  3. **Animated Scroll Edge Fade Masks (`@property --fade-l / --fade-r`) & Zero-JS Scroll Hairlines:** Smoothly animate horizontal `mask-image` edge fades (`0px <-> 24px`, `160ms ease`) on scrollable tab strips (`WorkspaceBar`, mobile docks) so tabs NEVER hard-clip mid-character; use zero-JS `local`/`scroll` gradient hairlines inside scrollable panels (`CompareModal`, `OpenUiInspector`).
  4. **Dialog Craft & Blocked-Backdrop Nudge:** Modal exits stay brisker than entrances (`150ms ease-in` vs `240ms ease-morph`), morph cleanly to a bottom sheet below `520px`, and give a subtle WAAPI nudge (`scale(1 -> 1.012 -> 1)`, `240ms`) if the user clicks outside while an async action is busy.
  5. **Asymmetric Row Hover & Blur-In Status Swaps:** Interactive list rows (`OptionRow`, `MatrixRows`, `ChecklistBoard`, menus) use snappy `90ms` hover-in and softer `140ms` hover-out; inline error/hint/status swaps remount cleanly with `opacity: 0; translateY(-3px); filter: blur(2px)` (`220ms`). Never apply slow 900ms digit odometers to dragged sliders (sliders must recalculate at `0ms`).

---

## 5. Absolute Banned List (Zero Tolerance)

NEVER ship any of the following in UI or video:
- **Rigid, overly straight boxy geometry** (sharp sterile rectangles, stiff monotonous straight-edge grids instead of soft organic concentric curvature and sculptural rhythm).
- **Status dots / colored pastilles beside labels** (e.g. `●` green/amber/red circles next to `"AI · Live"`, `"Active"`, `"Online"` — ZERO status pastilles anywhere).
- **Visible "AI mode" chrome, pills, or toggles** (`AI · Live`, `AI Mode`, `Instant | Live`, `Powered by AI`, sparkles `✨`) — intelligence must stay native and invisible, never branded as a mode switch.
- **Overloaded text zones (`> 4` text elements per zone) & bloated settings panels:** Never exceed **4 text elements** inside any single card, header, strip, or visual zone; NEVER stuff settings pages, modals, or popovers with explanatory subtitles, helper text under every row, disclaimers, or info clutter — a short label + direct control must stand cleanly on its own. Enforce strict 8pt / Gestalt spacing and visual clarity everywhere.
- **Generic logos or stock AI marks** (crossed lines, sparkles, generic hexagons/cubes/globes/bolts/gradients) — always craft a bespoke, distinctive brand mark or custom-kerned wordmark.
- **Generic or nervous animations** (twitchy micro-bounces, jittery rapid pops, anxious fast transitions, copy-pasted SaaS `fadeInUp` cascades, frantic pulsing loaders) or **bouncy / elastic springs**.
- **Neon AI slop glows**, blurry rainbow blobs, gradient headline text, or gratuitous floating particles.
- **Flat muddy un-tinted grays** or cheap fake code-only rainbow backgrounds.
- **Hard cuts / instant teleports** between related states, or opacity-only swaps on critical feedback.
- **Cropped typography**, sub-`12px` unreadable labels, jittering non-tabular numbers, or **coding monospace fonts (`SF Mono` / `Menlo` / `JetBrains Mono` / `.forma-mono`) on KPI numbers, prices, or currency figures**.
- **Dead holds > 1 second** in product demos or launch videos.

---

## 6. Launch Video & Demo Cinema Standard (60 fps)

When scripting, recording, or rendering Forma's launch video:
- **One Continuous Narrative Flow:** Connect scenes seamlessly via cursor intent, morphing surfaces, or restrained `0.35s` dissolves — avoid jarring hard cuts.
- **Native `16:9` HiDPI Framing (Zero Cropping):** Capture strictly at `1280×720 @ 2x` (`2560×1440`) or `1440×810 @ 2x` (`2880×1620`) — NEVER cram `1440×900` (`16:10`) into `1920×1080`. Keep outer studio padding to `0–36px` (`>= 92%` active UI area) and verify `ActionStrip` bottom buttons sit 100% inside the viewport.
- **Codex / Screen Studio Bold Cursor Spec (`36–40px` @ `1080p`):** Solid `#000000` interior core + `2.2–2.8px` `#FFFFFF` outer contour with **`paint-order="stroke fill"`** (never thinning the black body), `drop-shadow(0 2px 4px rgba(0,0,0,0.38))`, hotspot-anchored `scale(0.88–0.90)` press, subtle `±7°` max travel tilt, restrained monochrome optical click ring (or omit when Forma's Optical Wave fires).
- **Minimum-Jerk Quintic + Curved Bézier Arc Physics (`1.0x` Playback Law):** Move along `s(tau) = 10*tau^3 - 15*tau^4 + 6*tau^5` with lateral Quadratic Bézier arc `±clamp(0.04 * D, 6px, 28px)`, demo-paced Fitts duration `360–900ms` (peak `<= 1900 px/s` at 60fps — NEVER `2.5x–3.2x` speed-ramp cursor moves!), `300–450ms` pre-click hover dwell, and `500–850ms` smooth slider drags.
- **Landmark-Safe Camera Zoom Clamping:** Limit hero zoom to `1.25x–1.45x` (`1.6x` max) inside an `overflow: hidden` window frame, clamped to `[0.5 - 0.5*(1 - 1/Z), 0.5 + 0.5*(1 - 1/Z)]`, pulling back cleanly to `1.0x` (`480–620ms`) before top-bar logos or bottom dock beats.
- **Zero-Freeze True 60fps Proof:** BAN Chrome CDP `Page.startScreencast` / Playwright `recordVideo` (collapses to 8–15 fps). Capture via macOS `ScreenCaptureKit` / Screen Studio, Chrome 153+ `Page.startScreenRecording`, or deterministic virtual-time PNG stepping, and pass `ffmpeg freezedetect` (`0` freezes `>=150ms` during motion) + two-pass `-14 LUFS` `ebur128` verification.
- **Silent-First Clarity:** Bold minimal mask-line text beats (`3–5 words`) + unmistakable native live generation, break-even rAF glide, FLIP rank swap, surgical patch rim light, and zero-flash `⌘R` reload persistence readable with sound muted on a `390px` phone screen.

---

## 7. Accessibility & 120 Hz GPU Engineering Guardrails (`8.33ms` Frame Budget)

- **Strictly GPU-Composited Properties:** Animate ONLY `transform`, `opacity`, `clip-path` (on HTML elements or SVG `<clipPath><rect>`), `background-size`/`background-position` (for non-reflow strikethrough/sheen), or CSS Grid `0fr <-> 1fr`. Never animate `top`/`left`/`width`/`height` in hot paths — **slider thumbs MUST move via GPU `transform: translate3d(...)` (never `left: calc(...)`)**, and parent components MUST pass stable callbacks so `memo(FormaRange)` never re-renders sibling sliders on pointer drag.
- **120 Hz `backdrop-filter` Isolation (Safari/Chrome Trap):** NEVER place high-frequency animating children (dragged sliders, pulsing charts) inside a blurred `backdrop-filter` parent — browsers re-sample the backdrop every frame and collapse to 30 fps. Isolate `backdrop-filter` strictly to small/floating glass layers (modals, tooltips, `Travel Lens`, active `Hold-to-Lens` thumb while dragging), always pair `-webkit-backdrop-filter` with `@supports (backdrop-filter: blur(12px))` solid fallbacks.
- **Zero-Jank React 19 FLIP & Stable Observers:** Measure ALL `First`/`Last` `getBoundingClientRect()` reads BEFORE writing ANY transform/style inside `useLayoutEffect` (NEVER read `offsetHeight` inside a write loop — causes O(N) layout thrashing!). Play via native WAAPI (`element.animate(...)`) or single GPU transform outside React's render cascade, and keep `ResizeObserver` / `document.fonts.ready` in mount-only effects (never tear down and recreate on tab switches).
- **Reduced Motion & Pointer Scoping:** Gate hover effects with `@media (hover: hover)` and provide full `@media (prefers-reduced-motion: reduce)` disablement (including `matchMedia` guards before WAAPI `el.animate()`) without losing clarity or state cues.
