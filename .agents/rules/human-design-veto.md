---
trigger: always_on
---

# Human Design Veto Gate (Slow Burn — Non-Negotiable)

Any **single** violation below is a **critical defect**: cap the verdict at `<= 11/15` and `<= 85/100`, **block merge** to `contest/burn-the-chat`, and fix before shipping. Never award `15/15` or `>= 95/100` while any veto fails visually or functionally.

1. **Zero Floating Occlusion (`0 px`):** Floating chrome (dock, quick pills, banners, toasts) MUST NEVER overlap, dim, or clip any slider, checkbox, radio, chart handle, or action button at `1440×900`, `1280×800` (MacBook 14"), or `420×844` (mobile), at rest or scrolled. Enforce geometrically in `scripts/verify-live.py`.
2. **Visual Column Balance & Zero Orphan Tiles:** In 2-column layouts (`SectionGrid("2")`), both columns must carry comparable visual weight (no `>30%` dead empty void beside active content). At `420px`, 3-item metric strips must never leave an awkward orphan half-row gap.
3. **One Intent, One Control (Zero Duplicates):** Never place two buttons with the same purpose on one surface (e.g. `Copy` in header AND `Copy` in footer). Maximum one primary CTA (`--accent`) per surface.
4. **Anti-Bloat Calm Chrome:** Keep `TopBar` minimal and editorial. Never add hackathon demo gimmicks (such as a `vs Chat Wall` toggle) or raw internal engine telemetry to the primary chrome. Only expose secondary modals (e.g. Compare) when relevant.
5. **Tactile Honesty & Synchronized Controls:** Every control must visibly change what sits beside it at `0 ms`. Neighboring controls for the same model (e.g. priority presets and weight sliders) MUST stay synchronized — never ship decorative or disconnected widgets.
6. **Slow Burn Persistence & Cross-Screen Continuity:** User additions and edits (`+ Add option`, added/renamed tasks, inline numeric edits) MUST survive tab switches AND full `page.reload()` via persisted `$state` or `mergeStatements` (never volatile local state). Chained `@ToAssistant` screens MUST inherit live user numbers rather than resetting to hardcoded defaults.
7. **Free-Prompt Honesty & Synced Contracts:** Never ignore custom user prompts/numbers in Instant mode, never let Rust (`engine-rs/src/scenarios/`) and TS fallback (`src/engine/programs/`) diverge, and always run `node scripts/sync-openui-prompts.mjs` after any `formaLibrary` component change. Zero private endpoints, keys, or personal paths in code, UI, or docs.
8. **Meaningful Calm Motion (Real Wow, Zero Slop):** Follow `.agents/skills/kinetic-morph-da/SKILL.md` (MANDATORY) and `.agents/skills/burn-the-chat-design/SKILL.md` — silky continuous morph glide (`cubic-bezier(0.45, 0, 0.15, 1)`), layered rim-lit glass, elevation-coupled shadows, mask-line text reveals, smooth FLIP GPU reorder when a matrix leader changes, subtle brief spotlight ONLY on blocks changed by `mergeStatements`, zero hard cuts, zero bounce, zero neon/particles/glows, full `prefers-reduced-motion` parity.

## Mandatory Injection Into DeepSeek / Muse Ember Worker Briefs

OpenCode CLI workers do NOT read global Antigravity skills. Whenever a worker touches `src/openui/`, `src/components/`, `src/styles/`, `src/engine/`, or `engine-rs/src/scenarios/`, paste these 8 vetoes plus the core rules of `.agents/skills/kinetic-morph-da/SKILL.md` directly into its brief and inspect real screenshots (`1440×900`, `1280×800`, `420×844`, Light & Dark) before judging.
