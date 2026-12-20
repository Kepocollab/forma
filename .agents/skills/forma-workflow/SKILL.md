---
name: forma-workflow
description: Mandatory 3-tier AI engineering workflow for Forma (Burn The Chat): Triage Gate routing to Workflow Simple (Single-Shot Atomic Change), Workflow Medium (Interface Contract + Disjoint Fan-Out + Visual Regression Light/Dark + CLS=0 + Typography & Motion Verification), or Gros Workflow Autonome (x100 Zero-HITL pipeline with Disjoint File Ownership, mandatory design/typography/motion/Trait rule injection, serialized 8GB Mac CI gates, E2E + 60/120Hz perf <=8.33ms/frame + Visual Regression + native/Lasso proofs, Independent Adversarial Judge >=95/100, and Self-Healing Fix Loop with 2-attempt Circuit Breaker). Shared mandatory skill for all Forma AI agents and Swarm specialists.
---

# Forma Mandatory AI Workflow (`forma-workflow`)

> **Mandatory Entrypoint:** Every AI agent, Swarm specialist, orchestrator, or OpenCode worker acting on **Forma** (`forma-openui`, Burn The Chat — Track 02 Slow Burn, live at `https://forma-tau-ten.vercel.app/`) MUST classify its task through the **Triage Gate** below before reading broadly, delegating, or editing code.
> **Session Start Reflex:** Read `MEMORY.md`, `DESIGN.md`, `CARNET_DE_GUERRE_BURN_THE_CHAT.md`, and relevant rule files (`.agents/rules/human-design-veto.md`, `.agents/rules/outils-trait-craft.md`, `.agents/rules/quality-and-hygiene.md`) via **parallel ranged `read_file` calls (`<= 200` lines per read)** before planning.

---

## 0. Non-Negotiable Repository Invariants (All 3 Tiers)

| Invariant | Exact Technical Enforcement |
| :--- | :--- |
| **File Line Cap** | Strictly `<= 300` lines (target `<= 250`) across `src/`, `engine-rs/src/`, `src-tauri/src/`, `api/`, `server/` (`python3 scripts/check-hygiene.py`). |
| **Strict TypeScript** | `0` `any`, `0` `@ts-ignore` / `@ts-nocheck`, `0` unused exports/imports/vars (`npx tsc --noEmit` + `check-perimeters.py`). |
| **Zero Leaks / Secrets** | Zero API keys, tokens, personal names, private endpoints, or hardcoded local user paths; never read, print, edit, or commit `.env`. |
| **Real OpenUI Only (61 Components)** | Every generative interface renders via `@openuidev/react-lang@1.3.0` `<Renderer />` from valid OpenUI Lang 1.0 (`formaLibrary`: 20 core/primitives/logs/notebook + 23 outils/status + 10 Git/GitHub + 3 Workspace + 3 Monid + 2 System `SystemMonitor`/`DiskMap`). Positional Zod props only; always `reactive(z.T().optional())` (never `.optional()` outside `reactive()`). `createParser` 0-error unit tests required. |
| **Prompt Parity Sync** | After ANY `src/openui/library.ts` or prompt config change, run `node scripts/sync-openui-prompts.mjs` (`cloud-prompt.txt <= 60000 B`, `direct-prompt.txt <= 35000 B`). Keep TS (`src/engine/`) and Rust (`engine-rs/src/`) 100% aligned. |
| **8 GB Mac RAM Mutex** | **Strictly ONE heavy command at a time** (`tsc`, `vitest`, `vite build`, `cargo`, Chromium/Playwright, Tauri). Always use `NODE_OPTIONS="--max-old-space-size=1024"`, `vitest run --maxWorkers=1`, `cargo test --manifest-path engine-rs/Cargo.toml -j 1`. Reap all spawned servers, browsers, and temp profiles in `finally:`. |
| **Perimeter Guard Rules** | `npm run guard` MUST pass (`NO_NATIVE_SELECT`, `NO_NEW_DATE_INPUT`, `NO_DIRECT_MONID_CLIENT`, `MONID_MAX_THREE_OBJECTS`, `GIT_BRIDGE_READ_ONLY`, `NO_TS_IGNORE_OR_ANY`, `NO_OUTLINE_AUTO`, `OUTIL_CTX_ZINDEX >= 2147483000`, `PROMPT_BYTE_BUDGET`, `NO_RAF_DIRECT_GEOMETRY`, `TOOL_CATALOG_EXIT_PARITY`). |
| **Evidence Before Claims** | Never claim pass, fix, or defect without verified file/line citations, fresh command exit code `0`, computed DOM metrics, or inspected screenshots (`verification-before-completion`). Zero assumptions or speculation. |

---

## 1. Triage Gate (Classify Before Acting)

Evaluate blast radius, contracts, and risk to select **exactly one** execution tier:

| Signal | Mode 1: **Workflow Simple** | Mode 2: **Workflow Medium** | Mode 3: **Gros Workflow Autonome** |
| :--- | :--- | :--- | :--- |
| **Blast Radius** | `1–2` files, single module/layer | `3–10` files, multi-module or UI + state/engine | `> 10` files, cross-stack wave, QA sweep, native Tauri v2, or release lot |
| **Contracts / Schemas** | No public type, Zod prop, OpenUI Lang, IPC, or Rust parity change | New/updated prop, `$state` contract, CSS primitive, or prompt sync | Multi-subsystem contracts, Rust↔TS parity, OpenUI components, or native overlay |
| **Execution Topology** | Single-Shot Atomic Change (1 agent) | Interface Contract + Disjoint Fan-Out (2–6 workers) | x100 Zero-HITL 6-Stage Pipeline (Wave Fan-Out + Adversarial Judge + Circuit Breaker) |
| **Verification Bar** | `guard` + `tsc` + targeted `vitest` + smoke check | Serialized Local CI + Multi-Res Visual Regression Light/Dark + `CLS = 0` + Typography & Motion Gate | Full CI + E2E + 60/120Hz Perf (`<= 8.33 ms/frame`) + Visual/Typo/Motion Regression + Native/Lasso Proofs + Independent Judge (`>= 95/100` & `/15`) |

### Automatic Escalation Rules (Never Downgrade)
- **Simple → Medium** immediately if: edits exceed `2` files, touch `src/openui/library.ts`, alter typography/tokens/layout/z-index/overlays/animations, or expose a second root cause.
- **Medium → Gros Autonome** immediately if: edits exceed `10` files, cross into `engine-rs/` or `src-tauri/`, touch `>= 3` drawn tools or `TopBar`/`HomeCanvas`/`DesktopStage` simultaneously, or target a release / Burn The Chat merge gate (`>= 95/100` & `/15`).

---

## 2. Mode 1 — Workflow Simple (`Single-Shot Atomic Change`)

**Goal:** Resolve localized, low-blast-radius changes cleanly in one surgical pass without orchestration overhead.

1. **Targeted Read:** Parallel ranged `read_file` calls (`<= 200` L) on the 1–2 target files and nearest test.
2. **Single-Shot Atomic Change:** Apply minimal root-cause edit preserving `<= 300` lines, strict TS, `DESIGN.md` tokens, typography rules, and Veto #10 (smooth GPU exits, zero blue focus, zero input focus glow `.forma-field-flat`, zero colored status dots `●`, zero unnecessary subtitles).
3. **Serialized Local Verification:**
   ```sh
   node scripts/sync-openui-prompts.mjs   # only if src/openui/ spec changed
   npm run guard
   NODE_OPTIONS="--max-old-space-size=1024" npx tsc --noEmit
   NODE_OPTIONS="--max-old-space-size=1024" npx vitest run --maxWorkers=1 <path/to/target.test.ts>
   ```
4. **Smoke Check:** If UI or CSS changed, verify rendered output in Light & Dark (`0` console/page errors, `0 px` layout shift, smooth exit if overlay/popover touched).
5. **Close:** Report exact `file:line`, commands run, exit codes, and observed result.

---

## 3. Mode 2 — Workflow Medium (`Interface Contract + Disjoint Fan-Out + Visual/Typo/Motion Regression`)

**Goal:** Ship cohesive multi-file features or targeted UI/engine fixes with deterministic contracts, zero merge conflicts, `CLS = 0`, and proven Light/Dark visual, typographic, and motion integrity.

### Stage M1 — Freeze Interface Contract
Define and freeze before delegating:
- Exact TS interfaces, exported signatures, `$state` keys, and Zod positional argument order.
- Exact `DESIGN.md` tokens, typographic scale (`--font-editorial`, `--font-sans`, `--hero-*`, `--view-*`, `--instrument-*`), and motion tokens (`--ease-morph`, `--ease-tactile`, `--ease-hover`, `--ease-glide`, `--ease-settle`).
- **100% Disjoint File Ownership Table:** every modified file belongs to at most one worker. Workers MUST NOT execute `tsc`, `vitest`, `vite build`, or `cargo` concurrently.

### Stage M2 — Disjoint Parallel Subagent Fan-Out
Delegate non-overlapping file zones to parallel workers (Swarm or OpenCode CLI `bash scripts/opencode-worker.sh <worker> <prompt-file>`). Inject the **Mandatory Brief Injection Payload** (Section 5) verbatim into every worker brief.

### Stage M3 — Orchestrator Integration & Serialized Local CI
Inspect `git diff --stat` and file line counts, wire shared barrels/exports in the orchestrator, then run **strictly one command at a time**:
```sh
node scripts/sync-openui-prompts.mjs   # only if formaLibrary / promptConfig changed
npm run guard
NODE_OPTIONS="--max-old-space-size=1024" npx tsc --noEmit
NODE_OPTIONS="--max-old-space-size=1024" npx vitest run --maxWorkers=1
cargo test --manifest-path engine-rs/Cargo.toml -j 1   # only if engine-rs/ touched
NODE_OPTIONS="--max-old-space-size=1024" npm run build
```

### Stage M4 — Multi-Resolution Visual Regression, `CLS = 0`, Typography & Motion Gate
Serve production `dist/` (never Vite HMR) and verify across **all 6 viewport × theme pairs**:
- **Viewports × Themes:** `1440×900` (desktop), `1280×800` (MacBook 14"), `420×844` (mobile) × **Light (`#FAF7F2` Vellum) & Dark (`#12110F` Charcoal)**.
- **Layout & Visual Assertions:**
  - **`CLS = 0`** (`cumulativeLayoutShift === 0`) on boot, streaming mount, in-place `mergeStatements` patch, and popover/accordion toggle.
  - **`0 px` horizontal overflow** (`scrollWidth <= innerWidth`) and **`0 px` floating occlusion** (Veto #1).
  - Balanced 2-col weight, zero orphan tiles, `<= 1` primary `--accent` CTA per surface, `<= 4` text elements per zone, WCAG AA contrast (`>= 4.5:1` text, `>= 6.2:1` metadata, `>= 3:1` graphics/controls).
- **Typography Assertions:**
  - Editorial display uses `Newsreader Variable` (`--font-editorial`, 450–520, tracking `-0.022em` to `-0.028em`, LH `1.2–1.22`); UI & controls use `Geist Variable` (`--font-sans`).
  - **ALL user-facing numerals** (KPIs, prices, percentages, axes, sliders, tables, timers) use `Geist Variable` + `font-variant-numeric: tabular-nums` — **zero monospace (`--font-mono`) outside `</>` inspector and CLI snippets**.
  - Strict **`>= 12 px` font-size floor** everywhere (including metadata, keycaps, badges); consistent H1/H2/H3/label scale (`--hero-size`, `--view-size`, `--instrument-size`, `--label-size`) and `text-wrap: balance` on headings.
- **Motion Assertions:**
  - Every dismiss (`×`, `Esc`, outside click, accordion close, drawer, popover, toast, repère card) plays a smooth GPU exit animation (`opacity` + `transform` / CSS Grid `0fr <-> 1fr`, `180–240 ms` `var(--ease-tactile)` via `usePanelPresence` or closing state — NEVER instant `{open && ...}` hard unmount).
  - GPU-only animated properties (`transform`, `opacity`, `clip-path`, Grid `0fr <-> 1fr`); zero animated `width`/`max-height`/`margin-top`/`box-shadow`/`filter: blur`; every `--ease-*` declared in `:root` (`motionTokens.test.ts`).
  - `prefers-reduced-motion: reduce` snaps immediately to final state; hover animations gated by `@media (hover: hover)`.
- Visually inspect every fresh screenshot and reap server + browser in `finally:`.

---

## 4. Mode 3 — Gros Workflow Autonome (`x100 Zero-HITL Pipeline`)

**Goal:** Autonomous, industrial-scale multi-wave engineering with zero human micromanagement, hard adversarial enforcement, and a strict 2-attempt Circuit Breaker.

```text
[S1 Spec & Disjoint File Ownership]
        │
        ▼
[S2 Parallel Worker Fan-Out + Design / Typo / Motion / Trait Rule Injection]
        │
        ▼
[S3 Deterministic Serialized CI Gates (8 GB Mac Mutex)]
        │
        ▼
[S4 E2E + 60/120Hz Perf (<=8.33ms) + Visual/Typo/Motion Regression + Native/Lasso Proofs]
        │
        ▼
[S5 Independent Adversarial Judge (10 Vetoes + 19 Rules + >=95/100 A&B + /15)]
        │
   ┌────┴────┐
  PASS      FAIL ──► [S6 Self-Healing Fix Loop] ──(attempt <= 2)──► back to S2/S3
   │                        │
   ▼                 (attempt > 2: CIRCUIT BREAKER TRIP)
[Teardown & Memory]         ▼
                     [HARD STOP + Blocker Escalation Report]
```

### Stage S1 — Specification & Disjoint File Ownership
1. Acquire anti-overlap lock for full autonomous cycles: `bash scripts/btc-cycle-guard.sh --acquire <run-id>` (checks `>= 8 GiB` free disk & swap).
2. Read `MEMORY.md`, `DESIGN.md`, `CARNET_DE_GUERRE_BURN_THE_CHAT.md`, and affected files via parallel ranged `read_file` (`<= 200` L).
3. Produce an **Execution Manifest** containing:
   - Root-cause inventory (`P0`/`P1`/`P2` with verified `file:line` citations — zero guesses, zero band-aids).
   - Frozen cross-layer **Interface Contracts** (OpenUI Lang positional Zod props, `$state` keys, Rust↔TS parity, Tauri IPC commands/events).
   - **100% Disjoint File Ownership Matrix:** zero file assigned to two concurrent workers. Shared barrels/routers/lockfiles belong to one dedicated owner or orchestrator post-wave.
   - Strict worker ban on executing `tsc`, `vitest`, `vite build`, `cargo`, or browsers during fan-out.

### Stage S2 — Parallel Worker Fan-Out (Mandatory Design / Typo / Motion / Trait Rule Injection)
- Dispatch disjoint waves (Swarm workers or OpenCode CLI `bash scripts/opencode-worker.sh <name> <prompt-file>` with `OPENCODE_DISABLE_SHARE=1`).
- Inline **Section 5 (Mandatory Brief Injection Payload)** verbatim into every worker prompt — spawned/CLI workers do not automatically load Antigravity skills or rules.
- For sweeps `> 15` files, split into **Wave 1 (contracts/tokens/core fixes)** → Orchestrator diff & typecheck → **Wave 2 (UI/tools/motion/tests)**.

### Stage S3 — Deterministic CI Gates (Strictly Serialized — 8 GB Mac Mutex)
Run sequentially, **one command at a time**, halting immediately on any non-zero exit:
1. `node scripts/sync-openui-prompts.mjs` *(whenever `src/openui/` changed)*
2. `npm run guard` *(plus `python3 scripts/check-perimeters.py --strict-routers` when routers changed)*
3. `NODE_OPTIONS="--max-old-space-size=1024" npx tsc --noEmit`
4. `NODE_OPTIONS="--max-old-space-size=1024" npx vitest run --maxWorkers=1` *(includes `createParser` 0-error tests & `motionTokens.test.ts`)*
5. `cargo test --manifest-path engine-rs/Cargo.toml -j 1` *(whenever `engine-rs/` or Rust↔TS parity touched)*
6. `NODE_OPTIONS="--max-old-space-size=1024" npm run build`
7. `npm run desktop:build` *(whenever `src-tauri/` or native overlay touched — NEVER plain `cargo build --release`, which omits `tauri/custom-protocol`)*

### Stage S4 — E2E, 60/120Hz Perf Budget (`<= 8.33 ms/frame`), Visual/Typo/Motion Regression & Native/Lasso Proofs
Execute sequentially against production `dist/` (never Vite HMR) with guaranteed `finally:` process & temp-profile teardown:
- **60/120Hz Perf & Continuity Budget:**
  - Frame work time **`<= 8.33 ms/frame`** (p95 on interactive drag, FLIP, slider, radar, chart, and lasso sweeps; `0` dropped 60Hz frames; `0` long tasks `> 50 ms`).
  - **`CLS = 0`** across boot, streaming crystallization, `mergeStatements` patch, popover open, and accordion toggle.
  - GPU-only motion (`transform`, `opacity`, `clip-path`, Grid `0fr <-> 1fr`); `0%` idle rAF CPU; instant snap under `prefers-reduced-motion: reduce`.
- **Visual, Typography & Motion Matrix (Light & Dark):**
  - Core surfaces: `1440×900`, `1280×800`, `420×844` in Light (`#FAF7F2`) and Dark (`#12110F`) — check Veto #1–#10, WCAG AA contrast, typography scale/tabular-nums/12px floor, and smooth GPU exits.
  - Drawn Outils (when touched): `scripts/qa_phase2_motion.py`, `qa_phase3_contract.py`, `qa_phase4_prompts.py`, `qa_phase5_6_7.py`, `qa_chaos_spam.py` across `1440×900`, `1024×768`, `390×844`, `320×568` (`>= 24 px` physical hit targets after `fitScale`).
  - Forma Tracé / Lasso (when touched): `python3 scripts/verify-lasso.py http://127.0.0.1:4179` (serving `dist/` on `:4179`).
- **Native Desktop Proof Gates (when `src-tauri/` or `src/desktop/native/` touched, ports `4323`/`4319` free):**
  1. `python3 scripts/verify-native.py http://127.0.0.1:4179`
  2. `python3 scripts/verify-native-host.py`
  3. `FORMA_NO_FOCUS=1 python3 scripts/verify-native-live.py` *(use `FORMA_LIVE_SNAPSHOTS=1` only for transparent WKWebView PNG inspection; timings are informational in snapshot mode and strictly gated in clean mode)*

### Stage S5 — Independent Adversarial Judge (Never Delegated to Workers)
An independent reviewer (NEVER the author worker) runs a cold adversarial audit:
1. **Binary Hard Veto Gate FIRST:** Audit every fresh screenshot, DOM measurement, typography check, and exit animation against **all 10 Human Design Vetoes** (`.agents/rules/human-design-veto.md`) and **all 19 Trait Outil Rules** (`.agents/rules/outils-trait-craft.md`).
   - **ANY single veto failure = AUTOMATIC FAIL** (score capped `<= 11/15` and `<= 85/100`; merge strictly blocked).
2. **Double Craft Score Gate (`>= 95/100` on BOTH):**
   - **Score A (Wow, OpenUI Originality & Differentiation):** `>= 95 / 100`
   - **Score B (Reliability, Animations, Fluidity & Measured Speed):** `>= 95 / 100`
   - **Defect Ceiling:** `0` critical (`P0`), `0` major (`P1`), `0` console/page/network/parser errors.
3. **Official Burn The Chat Simulation (`/15`):** Usefulness `/5` + Interface Fit `/5` + Polish & Direct Manipulation `/5`.
4. **Adversarial Evidence Check:** Raw exit codes, `git diff` cleanliness (no stray logs, no `.env`, no personal paths, every edited file `<= 300` L), freshly captured PNGs.

### Stage S6 — Self-Healing Fix Loop & Circuit Breaker (`MAX 2 ATTEMPTS`)
If Stage S3, S4, or S5 fails:
- **Attempt 1 (Root-Cause Remediation):** Reproduce via `systematic-debugging` → inspect raw DOM/styles/logs → fix exact root cause (zero cosmetic patches or `setTimeout` hacks) in disjoint micro-workers with Section 5 re-injected → re-run S3 → S4 → S5.
- **Attempt 2 (Structural / A-B Isolation):** Isolate stubborn perf/layout/state regression via minimal A-B diff → apply clean architectural fix → re-run full S3 → S4 → S5.
- **CIRCUIT BREAKER TRIP (`after Attempt 2 still FAIL`):**
  - **HARD STOP — ZERO 3rd autonomous retry.**
  - **NEVER** weaken assertions, skip tests, relax `8.33 ms` / `CLS = 0` / `<= 300 L` / `>= 95/100` thresholds, or silence errors.
  - Reap all processes/browsers and release lock (`bash scripts/btc-cycle-guard.sh --release`).
  - Emit a **Blocker Escalation Report** with: (a) failing gate & `file:line`, (b) root causes tried in Attempts 1 & 2, (c) telemetry/screenshots, and (d) 2 concrete resolution options.

### Teardown & Persistence (On PASS)
- Confirm `0` stray Vite/Rust/Chromium/Tauri child processes and clean temp `/tmp/btc-*` profiles.
- Release lock (`bash scripts/btc-cycle-guard.sh --release`).
- Update `MEMORY.md` (`< 180` lines) ONLY if a durable ADR or verified gotcha was introduced.

---

## 5. Mandatory Worker Brief Injection Payload (Modes 2 & 3)

Paste this compact contract verbatim into EVERY worker prompt touching `src/`, `engine-rs/`, `src-tauri/`, `api/`, or `server/`:

```markdown
### Mandatory Forma Craft, Typography, Motion & Hygiene Contract (Injected)
- **Write Scope (STRICT):** ONLY edit `<explicit file list>`. Touch ZERO other files. Do NOT run `tsc`, `vitest`, `vite build`, or `cargo`.
- **Hygiene:** Every modified file `<= 300` lines (target `<= 250`), strict TS (`0` `any`, `0` `@ts-ignore`), zero secrets/personal data/hardcoded local paths, zero dead code.
- **DESIGN.md Visual Lock:** Warm Vellum light (`#FAF7F2` canvas / `#FFFFFF` paper / `#181613` ink) & Warm Charcoal dark (`#12110F` / `#1A1815` / `#F5F1E9`). Single contour, zero purple/violet/neon, WCAG AA (`>= 4.5:1` text, `>= 6.2:1` metadata, `>= 3:1` graphics/controls).
- **Typography Lock:** `Newsreader Variable` (`--font-editorial`, 450–520, tracking `-0.022em..-0.028em`, LH `1.2–1.22`) for editorial display; `Geist Variable` (`--font-sans`) for UI & ALL user-facing numerals with `font-variant-numeric: tabular-nums` (ZERO monospace on KPIs/numbers; `--font-mono` reserved for `</>` and CLI); strict `>= 12 px` floor everywhere; consistent H1/H2/H3/label scale (`text-wrap: balance` on headings).
- **Motion Lock (60/120Hz):** `--ease-morph` `cubic-bezier(.45,0,.15,1)` / `--ease-tactile` `cubic-bezier(.22,.61,.36,1)` / `--ease-hover` `cubic-bezier(0.22,1,0.36,1)`; GPU-only (`transform`, `opacity`, `clip-path`, Grid `0fr<->1fr`); zero animated `width`/`max-height`/`margin-top`/`box-shadow`/`filter: blur`; `<= 8.33 ms/frame`; `CLS = 0`; `0%` idle rAF; `prefers-reduced-motion: reduce` instant snap; every `--ease-*` declared in `:root`.
- **10 Human Design Vetoes (`.agents/rules/human-design-veto.md`):**
  1. `0 px` floating occlusion (`1440×900`, `1280×800`, `420×844`).
  2. Balanced 2-col visual weight & zero orphan tiles.
  3. One intent = one control; max 1 primary `--accent` CTA per surface.
  4. Anti-bloat calm chrome: `<= 4` text elements/zone, zero status dots (`●`), zero "AI mode" badges, zero filler subtitles.
  5. Tactile affordance honesty (read-only KPIs never hover-lift) & zero-reset drag physics.
  6. Slow Burn persistence (`$state` / `mergeStatements` survive tab switch & `page.reload()`).
  7. Free-prompt honesty & Rust↔TS contract parity.
  8. Full Light/Dark parity & `prefers-reduced-motion: reduce` parity.
  9. ZERO native `<select>` or `<input type="date">` (`OutilDatePicker` 42-cell grid + custom `<Popup>` with `RovingPill`); floating popovers (`0.0 px` sibling height shift).
  10. **Recurring Zero-Tolerance Laws:** smooth GPU exit on EVERY dismiss (`usePanelPresence` / closing state / Grid `0fr<->1fr`, NEVER hard `{open && ...}` unmount); zero unnecessary helper subtitles; ZERO blue focus rings (warm neutral `--focus-ring-edge`); ZERO outer focus glow on inputs/textareas (`.forma-field-flat`, `box-shadow: none`); zero redundant Trait thinking box; zero auto-scan on link/scroll; zero colored status dots (`●`); zero `"Ouvrir"` button on save toasts.
- **19 Trait Outil Rules (`.agents/rules/outils-trait-craft.md` — when touching drawn tools):** `>= 24 px` real targets after `fitScale`, Trait `pointer-events: none` perch `>= 108 px` from right edge, `.outil-ctx-menu` `z-index: 2147483000`, popovers `2147482900`, pure `.obj` (no header chrome bar), right-click actions only, `LiquidTime` on ticking numbers, tool-specific GPU exit in `EXIT_SPECS` (`outilExitMotion.ts`), `Enter` commits & blurs.
```

---

## 6. Forma Swarm Board & Post-Fix Control Loops

All Forma specialists share this workflow and communicate on the Swarm board in **precise technical terms**, while **`@coordinator` (Chief of Staff Forma)** translates everything into **simple, jargon-free French** for the user.

| Roster Name | Role | Control Loop Trigger / Ownership |
| :--- | :--- | :--- |
| `coordinator` | **Chief of Staff Forma** | Single user gateway (plain French, zero jargon) ↔ dispatches technical briefs to specialists, deduplicates, prioritizes. |
| `qa-forma` | **QA Forma** | Global post-change audit (`guard`, `tsc`, `vitest`, `cargo`, `verify-*`, `qa_*`, repo rule drift). |
| `critique-produit` | **Critique Produit Forma** | Jury `/15` & demanding user advocate; pairs directly with `@veille-strategie` to co-score high-impact priorities. |
| `veille-strategie` | **Veille & Stratégie Forma** | Market/competitor radar (OpenUI, Track 02 Slow Burn, Monid); co-scores ideas directly with `@critique-produit`. |
| `designer-visuel` | **Designer Visuel Forma** | Post-fix visual loop ONLY: `DESIGN.md` palette, contrast, spacing, alignment, focus rules, empty states, 10 Vetoes. |
| `motion-animations` | **Motion & Animations Forma** | Post-fix motion loop ONLY: missing/abrupt exits, 60/120Hz `<= 8.33 ms`, `CLS = 0`, `--ease-*`, `LiquidTime`, `EXIT_SPECS`, reduced motion. |
| `typo-titres` | **Typographie & Titres Forma** | Post-fix typography loop ONLY: `Newsreader`/`Geist`, `tabular-nums`, zero mono KPI, `>= 12 px` floor, H1/H2/H3/label hierarchy. |
| `justesse-interface` | **Justesse Interface Forma** | Post-fix interface-fit loop: right clickable tool for each intent (61 OpenUI components), zero crutches/patches, root-cause UI architecture. |
| `ingenieur-complexe` | **Ingénieur Tâches Complexes Forma** | Deep architecture, concurrency, perf, security, Rust `engine-rs/`, Tauri v2, API/SSE, heavy refactors. |
| `architecte-workflow` | **Architecte Workflow Forma** | Maintains `.agents/skills/forma-workflow/SKILL.md` (3 tiers) and technical prompt standards for all AIs. |
| `repo-deploy` | **Repo & Deploy Forma** | Repo cleanliness, branches, commits, secret scans, pre-push builds/tests, GitHub & Vercel deploy (asks confirmation before destructive/prod failure actions). |
| `openui-ia` | **OpenUI & Prompts IA Forma** | OpenUI Lang 1.0 schemas (`reactive(z.T().optional())`), `sync-openui-prompts.mjs` byte budgets, streaming parser, `mergeStatements`, FR/EN intent routing. |
| `desktop-trait` | **Desktop Natif & Trait Forma** | Tauri v2 transparent overlay, macOS CoreGraphics/AX + Windows Win32 60 Hz linking, click-through, Trait 19 craft rules, Forma Tracé/Lasso. |
| `demo-lancement` | **Démo & Soumission Forma** | 10s zero-key judge walkthrough, 60s launch video craft, tagline/X/LinkedIn launch assets, Burn The Chat 3-prize submission readiness. |

### Communication Boundary (Mandatory For Every Role)
- **Toward the user (and user-facing relays):** EXCLUSIVELY (1) a **copy-paste AI prompt** grounded ONLY in verified facts (zero assumptions), OR (2) a **short question** (1–2 sentences max), OR (3) a **short statement** (1–3 lines max). French, tutoiement, bold key points, **zero technical jargon**.
- **Between `@coordinator` and specialists (and inside AI prompts/skills):** precise technical terms, exact `file:line`, verified command/DOM/screenshot proofs, zero speculation.
