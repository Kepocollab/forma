---
name: forma-workflow
description: Mandatory 3-tier AI engineering workflow for Forma (Burn The Chat): Triage Gate routing to Workflow Simple (Single-Shot Atomic Change), Workflow Medium (Interface Contract + Disjoint Fan-Out + Visual Regression Light/Dark + CLS=0), or Gros Workflow Autonome (x100 Zero-HITL pipeline with Disjoint File Ownership, mandatory design/Trait rule injection, serialized 8GB Mac CI gates, E2E + 120Hz perf <=8.33ms/frame + Visual Regression + native proofs, Independent Adversarial Judge >=95/100, and Self-Healing Fix Loop with 2-attempt Circuit Breaker).
---

# Forma Mandatory AI Workflow (`forma-workflow`)

> **Mandatory Entrypoint:** Every AI agent, orchestrator, or swarm worker modifying **Forma** (`forma-openui`, Burn The Chat — Track 02 Slow Burn) MUST classify its task through the **Triage Gate** below before reading broadly, delegating, or editing code.
> **Session Start Reflex:** Read `MEMORY.md`, `DESIGN.md`, and `CARNET_DE_GUERRE_BURN_THE_CHAT.md` (and relevant rule files) via **parallel ranged `read_file` calls (`<= 200` lines per read)** before planning.

---

## 0. Non-Negotiable Repository Invariants (All 3 Tiers)

| Invariant | Exact Enforcement |
| :--- | :--- |
| **File Line Cap** | Strictly `<= 300` lines (target `<= 250`) across `src/`, `engine-rs/src/`, `src-tauri/src/`, `api/`, `server/` (`python3 scripts/check-hygiene.py`). |
| **Strict TypeScript** | `0` `any`, `0` `@ts-ignore` / `@ts-nocheck`, `0` unused exports/imports/vars (`npx tsc --noEmit` + `check-perimeters.py`). |
| **Zero Leaks / Secrets** | Zero API keys, tokens, personal names, private endpoints, or hardcoded local paths; never read, print, edit, or commit `.env`. |
| **Real OpenUI Only** | Every generative UI renders via `@openuidev/react-lang` `<Renderer />` from valid OpenUI Lang 1.0 (`createParser` 0-error tests). Positional Zod props only; always `reactive(z.T().optional())` (never `.optional()` outside `reactive()`). |
| **Prompt Parity Sync** | After ANY `formaLibrary` / `src/openui/systemPrompt.ts` change, run `node scripts/sync-openui-prompts.mjs` (`cloud-prompt.txt <= 60000 B`, `direct-prompt.txt <= 35000 B`). Keep TS (`src/engine/`) and Rust (`engine-rs/src/`) 100% aligned. |
| **8 GB Mac RAM Discipline** | **Strictly ONE heavy command at a time** (`tsc`, `vitest`, `vite build`, `cargo`, Chromium/Playwright, Tauri). Always use `NODE_OPTIONS="--max-old-space-size=1024"`, `vitest run --maxWorkers=1`, `cargo test --manifest-path engine-rs/Cargo.toml -j 1`. Reap all spawned servers, browsers, and temp profiles in `finally:`. |
| **Perimeter Guard Rules** | `npm run guard` MUST pass (`NO_NATIVE_SELECT`, `NO_NEW_DATE_INPUT`, `NO_DIRECT_MONID_CLIENT`, `MONID_MAX_THREE_OBJECTS`, `GIT_BRIDGE_READ_ONLY`, `NO_OUTLINE_AUTO`, `OUTIL_CTX_ZINDEX >= 2147483000`, `PROMPT_BYTE_BUDGET`, `NO_RAF_DIRECT_GEOMETRY`, `TOOL_CATALOG_EXIT_PARITY`). |
| **Evidence Before Claims** | Never claim pass/fix without fresh command output, exit code `0`, and inspected screenshots (`verification-before-completion`). |

---

## 1. Triage Gate (Classify Before Acting)

Evaluate scope, blast radius, and surface risk to select **exactly one** tier:

| Signal | Mode 1: **Workflow Simple** | Mode 2: **Workflow Medium** | Mode 3: **Gros Workflow Autonome** |
| :--- | :--- | :--- | :--- |
| **Blast Radius** | `1–2` files, single module/layer | `3–10` files, multi-module or UI + state/engine | `> 10` files, cross-stack wave, QA defect sweep, native Tauri v2, or release lot |
| **Contracts / Schemas** | No public type, Zod prop, OpenUI Lang, IPC, or Rust parity change | New/updated prop, `$state` contract, CSS primitive, or prompt sync | Multi-subsystem contracts, Rust↔TS parity, OpenUI components, or native overlay |
| **Execution Topology** | Single-Shot Atomic Change (1 agent) | Interface Contract + Disjoint Fan-Out (2–6 workers) | Zero-HITL 6-Stage Pipeline (wave fan-out + Adversarial Judge + Circuit Breaker) |
| **Verification Bar** | `tsc` + targeted `vitest` + `guard` + smoke check | Full local CI + Multi-Res Visual Regression Light/Dark + `CLS = 0` | Full CI + E2E + 120Hz Perf (`<= 8.33 ms/frame`) + Visual Regression + Native Proofs + Independent Judge (`>= 95/100`) |

### Automatic Escalation Rules (Never Downgrade)
- **Simple → Medium** immediately if: edits exceed `2` files, touch `src/openui/library.ts`, alter layout/z-index/overlays/animations, or expose a second root cause.
- **Medium → Gros Autonome** immediately if: edits exceed `10` files, cross into `engine-rs/` or `src-tauri/`, touch `>= 3` drawn tools or `TopBar`/`HomeCanvas`/`DesktopStage` simultaneously, or target a contest/release merge gate (`>= 95/100` & `/15`).

---

## 2. Mode 1 — Workflow Simple (`Single-Shot Atomic Change`)

**Goal:** Resolve localized, low-blast-radius changes cleanly in one surgical pass without orchestration overhead.

1. **Targeted Read:** Parallel `read_file` slices (`<= 200` L) of the 1–2 target files and their nearest unit test.
2. **Single-Shot Atomic Change:** Apply exact minimal edits preserving `<= 300` lines, strict TS, `DESIGN.md` tokens, and Veto #10 (no blue focus, no input focus glow, no colored status dots, smooth GPU exit if overlay touched).
3. **Serialized Local Verification:**
   ```bash
   npm run guard
   NODE_OPTIONS="--max-old-space-size=1024" npx tsc --noEmit
   NODE_OPTIONS="--max-old-space-size=1024" npx vitest run --maxWorkers=1 <path/to/target.test.ts>
   ```
   *(If `src/openui/` spec changed, run `node scripts/sync-openui-prompts.mjs` before `npm run guard`.)*
4. **Smoke Check:** If any rendered UI or CSS changed, verify the affected interaction in the built app (light & dark sanity, `0` console/page errors, `0` layout jump).
5. **Close:** Report changed `file:line`, verification outputs, and exit codes.

---

## 3. Mode 2 — Workflow Medium (`Interface Contract + Disjoint Fan-Out + Visual Regression`)

**Goal:** Ship cohesive multi-file features or targeted UI/engine fixes with deterministic contracts, zero merge conflicts, and proven Light/Dark visual integrity.

### Stage M1 — Freeze Interface Contract
Before spawning workers, define and freeze in writing:
- Exact TS types, exported function signatures, `$state` keys, and Zod positional argument order.
- Exact CSS custom properties (`DESIGN.md` semantic tokens only) and motion curves (`--ease-morph`, `--ease-tactile`).
- **Disjoint File Ownership Table:** every editable file belongs to **at most one** worker. Workers MUST NOT run `tsc`, `vitest`, `vite build`, or `cargo` concurrently.

### Stage M2 — Disjoint Parallel Subagent Fan-Out
Delegate non-overlapping file zones to parallel workers (Swarm workers or OpenCode CLI via `bash scripts/opencode-worker.sh <worker> <prompt-file>`). Every worker touching UI, OpenUI, Desktop, or CSS MUST receive the **Mandatory Brief Injection Payload** (Section 5).

### Stage M3 — Orchestrator Integration & Serialized Local CI
Review `git diff --stat` and line counts, resolve any cross-file wiring in the orchestrator, then run **strictly one at a time**:
```bash
node scripts/sync-openui-prompts.mjs   # only if formaLibrary / systemPrompt changed
npm run guard
NODE_OPTIONS="--max-old-space-size=1024" npx tsc --noEmit
NODE_OPTIONS="--max-old-space-size=1024" npx vitest run --maxWorkers=1
cargo test --manifest-path engine-rs/Cargo.toml -j 1   # only if engine-rs/ touched
NODE_OPTIONS="--max-old-space-size=1024" npm run build
```

### Stage M4 — Multi-Resolution Visual Regression & `CLS = 0` Gate
Serve production `dist/` (never dev HMR) and verify across **all 6 viewport × theme combinations**:
- **Resolutions:** `1440×900` (desktop), `1280×800` (MacBook 14"), `420×844` (mobile) × **Light (`#FAF7F2`) & Dark (`#12110F`)**.
- **Hard Assertions:**
  - **`CLS = 0`** (`cumulativeLayoutShift === 0` on initial paint, streaming mount, `mergeStatements` patch, and popover/accordion open).
  - **`0 px` horizontal overflow** (`scrollWidth <= innerWidth`) and **`0 px` floating occlusion** (Veto #1).
  - **Veto #10 Compliance:** every dismiss (`×`, `Esc`, outside click, accordion close) plays a smooth GPU exit animation (`opacity` + `transform` / Grid `0fr <-> 1fr`, never `0 ms` hard unmount); zero blue focus rings; zero outer focus glow on inputs (`.forma-field-flat`); zero colored status dots (`●`); zero unnecessary subtitles.
  - **`0` console errors, `0` uncaught `pageerror`, `0` unexpected failed network requests.**
- Visually inspect every captured screenshot before marking done. Reap preview server & browser in `finally:`.

---

## 4. Mode 3 — Gros Workflow Autonome (`x100 Zero-HITL Pipeline`)

**Goal:** Autonomous, industrial-scale multi-wave engineering with zero human micromanagement, hard adversarial quality enforcement, and bounded self-healing.

```
[S1 Spec & Disjoint Ownership]
        │
        ▼
[S2 Parallel Worker Fan-Out + Mandatory Design/Trait Rule Injection]
        │
        ▼
[S3 Deterministic Serialized CI Gates (8 GB Mac Mutex)]
        │
        ▼
[S4 E2E + 120Hz Perf (<=8.33ms) + Visual Regression L/D + Native Proofs]
        │
        ▼
[S5 Independent Adversarial Judge (10 Vetos + 19 Rules + >=95/100 + /15)]
        │
   ┌────┴────┐
  PASS      FAIL ──► [S6 Self-Healing Fix Loop] ──(attempt <= 2)──► back to S2/S3
   │                        │
   ▼                 (attempt > 2: CIRCUIT BREAKER TRIP)
[Teardown & Memory]         ▼
                     [HARD STOP + Blocker Escalation Report]
```

### Stage S1 — Specification & Disjoint File Ownership
1. Acquire anti-overlap lock if running a full autonomous cycle: `bash scripts/btc-cycle-guard.sh --acquire <run-id>` (checks `>= 8 GiB` free disk & swap).
2. Read `MEMORY.md`, `DESIGN.md`, `CARNET_DE_GUERRE_BURN_THE_CHAT.md`, and affected files via parallel ranged `read_file` (`<= 200` L).
3. Produce an **Execution Manifest** containing:
   - Root-cause inventory (`P0`/`P1`/`P2` with exact `file:line` citations).
   - Frozen cross-layer **Interface Contracts** (OpenUI Lang positional args, `$state` hydration keys, Rust↔TS parity contracts, Tauri IPC events/commands).
   - **100% Disjoint File Ownership Matrix:** zero file appears in two concurrent workers. Shared barrels/routers/lockfiles are assigned to a single dedicated owner or integrated post-wave by the Orchestrator.
   - Explicit worker ban on executing `tsc`, `vitest`, `vite build`, `cargo`, or browsers during fan-out.

### Stage S2 — Parallel Worker Fan-Out (With Mandatory Rule Injection)
- Launch disjoint waves (Swarm workers via `swarm{action:"add"}` or OpenCode workers via `bash scripts/opencode-worker.sh <name> <prompt-file>` with `OPENCODE_DISABLE_SHARE=1`).
- **Every worker brief MUST inline the Mandatory Brief Injection Payload (Section 5)** verbatim — spawned/CLI workers do NOT read global Antigravity skills.
- For large sweeps (`> 15` files), split cleanly into **Wave 1 (foundations/tokens/contracts/core fixes)** → Orchestrator diff & typecheck → **Wave 2 (UI/overlay/motion/tests)** so downstream workers build on verified foundations.

### Stage S3 — Deterministic CI Gates (Strictly Serialized — 8 GB Mac Mutex)
Execute in exact order, **one command at a time**, stopping immediately on failure:
1. `node scripts/sync-openui-prompts.mjs` *(whenever `src/openui/` changed)*
2. `npm run guard` *(and `python3 scripts/check-perimeters.py --strict-routers` when routers changed)*
3. `NODE_OPTIONS="--max-old-space-size=1024" npx tsc --noEmit`
4. `NODE_OPTIONS="--max-old-space-size=1024" npx vitest run --maxWorkers=1` *(includes `createParser` 0-error tests & `motionTokens.test.ts`)*
5. `cargo test --manifest-path engine-rs/Cargo.toml -j 1` *(whenever `engine-rs/` or Rust↔TS parity touched)*
6. `NODE_OPTIONS="--max-old-space-size=1024" npm run build`
7. `npm run desktop:build` *(whenever `src-tauri/` or native overlay touched — NEVER plain `cargo build --release`, which omits `tauri/custom-protocol`)*

### Stage S4 — E2E, 120Hz Perf Budget (`<= 8.33 ms/frame`) & Visual Regression Light/Dark
Run sequentially against production `dist/` (never Vite HMR) with guaranteed `finally:` process/profile teardown:
- **120Hz Motion & Perf Budget:**
  - Frame work time **`<= 8.33 ms/frame`** (p95 on interactive drag/FLIP/slider/canvas sweeps, `0` dropped 60Hz frames).
  - **`CLS = 0`** across boot, streaming crystallization, in-place `mergeStatements`, popover open, and accordion expand/collapse.
  - GPU-only animated properties (`transform`, `opacity`, `clip-path`, CSS Grid `0fr <-> 1fr`); zero animated `filter: blur(...)` or `box-shadow` transitions; `0%` idle rAF CPU; complete `prefers-reduced-motion: reduce` instant snap parity.
- **Visual Regression Matrix (Light & Dark):**
  - Core surfaces: `1440×900`, `1280×800`, `420×844` in Light (`#FAF7F2`) and Dark (`#12110F`) — check contrast mid-transition (`Light ↔ Dark`), zero truncation, zero clipping, zero occlusion (`0 px`), balanced columns.
  - Drawn Outils (when touched): run targeted QA harnesses (`scripts/qa_phase2_motion.py`, `qa_phase3_contract.py`, `qa_phase4_prompts.py`, `qa_phase5_6_7.py`, `qa_chaos_spam.py`) verifying `1440×900`, `1024×768`, `390×844`, `320×568` (`>= 24 px` physical hit targets after `fitScale`).
- **Native Desktop Verification Gates (when `src-tauri/` or `src/desktop/native/` touched, ports `4323`/`4319` free):**
  1. `python3 scripts/verify-native.py http://127.0.0.1:4179` (serving `dist/` on `:4179`)
  2. `python3 scripts/verify-native-host.py` (CORS/CSRF 403 red-team, hostile payloads, 24-launch storm, click-through, watchdog)
  3. `FORMA_NO_FOCUS=1 python3 scripts/verify-native-live.py` (macOS real CoreGraphics/AX window linking + TextEdit proof; use `FORMA_LIVE_SNAPSHOTS=1` only for transparent WKWebView PNG inspection — timings are informational in snapshot mode and strictly gated in clean mode).

### Stage S5 — Independent Adversarial Judge (Never Delegated to Workers)
An independent reviewer (Orchestrator / dedicated Judge — **NEVER** the worker who wrote the code) executes a cold adversarial audit:
1. **Hard Veto Check FIRST (Binary Pass/Fail):** Audit every screenshot, DOM metric, and exit animation against **all 10 Vetoes** (`.agents/rules/human-design-veto.md`) and **all 19 Outil Craft Rules** (`.agents/rules/outils-trait-craft.md`).
   - **ANY single veto failure = AUTOMATIC FAIL** (verdict capped `<= 11/15` and `<= 85/100`; merge strictly blocked).
2. **Double Craft Score Gate (`>= 95/100` on BOTH):**
   - **Score A (Wow, OpenUI Originality & Differentiation):** `>= 95 / 100`
   - **Score B (Reliability, Animations, Fluidity & Measured Speed):** `>= 95 / 100`
   - **Defect Ceiling:** `0` critical (`P0`), `0` major (`P1`), `0` console/page/network/parser errors.
3. **Official Burn The Chat Simulation (`/15`):** Usefulness `/5` + Interface Fit `/5` + Polish & Direct Manipulation `/5`.
4. **Adversarial Evidence Check:** Verify raw command exit codes, `git diff` cleanliness (no stray debug logs, no `.env`, no personal paths, every modified file `<= 300` L), and freshly rendered PNGs (never stale artifacts).

### Stage S6 — Self-Healing Fix Loop & Circuit Breaker (`MAX 2 ATTEMPTS`)
If Stage S3, S4, or S5 fails:
- **Attempt 1 (Root-Cause Remediation):**
  1. Apply `systematic-debugging`: reproduce failure → inspect raw DOM/computed styles/logs → identify exact root cause (never cosmetic hacks or `setTimeout` papering).
  2. Partition fixes into strictly disjoint micro-workers, re-injecting Section 5 rules.
  3. Re-run Stage S3 → S4 → S5 cleanly.
- **Attempt 2 (Alternative Architecture / A-B Isolation):**
  1. If a defect or perf regression persists, isolate cause via minimal diff/A-B check (never guess).
  2. Apply clean structural fix, re-run full Stage S3 → S4 → S5 cleanly.
- **CIRCUIT BREAKER TRIP (`after Attempt 2 still FAIL`):**
  - **HARD STOP — ZERO 3rd autonomous retry.**
  - **NEVER** weaken assertions, skip tests, raise the `8.33 ms` / `CLS = 0` / `<= 300 L` / `>= 95/100` thresholds, or silence errors.
  - Reap all background processes/browsers and release lock (`bash scripts/btc-cycle-guard.sh --release`).
  - Emit a **Blocker Escalation Report** to the coordinator/user containing: (a) exact failing gate & `file:line`, (b) root-cause hypotheses & results from Attempts 1 and 2, (c) measured telemetry/screenshots, and (d) 2 concrete resolution options.

### Teardown & Persistence (On PASS)
- Confirm `0` stray Vite/Rust/Chromium/Tauri child processes and delete temp `/tmp/btc-*` profiles.
- Release lock (`bash scripts/btc-cycle-guard.sh --release`).
- Update `MEMORY.md` (`< 180` lines) ONLY if a durable ADR or newly verified gotcha was introduced.

---

## 5. Mandatory Worker Brief Injection Payload (Modes 2 & 3)

Paste this compact contract into EVERY worker prompt touching `src/`, `engine-rs/`, `src-tauri/`, or `api/`:

```markdown
### Mandatory Forma Craft & Hygiene Contract (Injected)
- **Write Scope (STRICT):** ONLY edit `<explicit file list>`. Touch ZERO other files. Do NOT run `tsc`, `vitest`, `vite build`, or `cargo`.
- **Hygiene:** Every modified file MUST stay `<= 300` lines (target `<= 250`), strict TS (`0` `any`, `0` `@ts-ignore`), zero secrets, personal data, or hardcoded local home paths, zero dead code.
- **DESIGN.md Lock:** Warm Vellum light (`#FAF7F2` canvas / `#FFFFFF` paper / `#181613` ink) & Warm Charcoal dark (`#12110F` / `#1A1815` / `#F5F1E9`). Newsreader serif display, Geist UI + `tabular-nums` on ALL user-facing numerals (zero monospace KPIs), `12px` floor, single contour, zero purple/violet/neon, WCAG AA (`>= 4.5:1` text, `>= 3:1` graphics/controls).
- **10 Human Design Vetoes (`.agents/rules/human-design-veto.md`):**
  1. `0 px` floating occlusion across `1440×900`, `1280×800`, `420×844`.
  2. Balanced 2-col visual weight & zero orphan tiles.
  3. One intent = one control; max 1 primary `--accent` CTA per surface.
  4. Anti-bloat calm chrome: `<= 4` text elements/zone, zero status dots (`●`), zero "AI mode" badges, zero filler subtitles.
  5. Tactile affordance honesty (read-only KPIs never hover-lift) & zero-reset 120Hz physics (`transform`/`opacity`/`clip-path`/Grid `0fr<->1fr` only; zero animated `filter: blur` or `box-shadow` transitions).
  6. Slow Burn persistence (`$state` / `mergeStatements` survive tab switch & `page.reload()`).
  7. Free-prompt honesty & Rust↔TS contract parity.
  8. Full Light/Dark parity & `prefers-reduced-motion: reduce` instant snap.
  9. ZERO native `<select>` or `<input type="date">` (`OutilDatePicker` 42-cell grid + custom `<Popup>` with `RovingPill`); floating popovers (`0.0 px` sibling height shift).
  10. **Recurring Zero-Tolerance Laws:** smooth GPU exit animation on EVERY dismiss (`usePanelPresence` / closing state / Grid `0fr<->1fr`, NEVER hard `{open && ...}` unmount); zero unnecessary helper subtitles; ZERO blue focus rings (warm neutral `--focus-ring-edge`); ZERO outer focus glow on inputs/textareas (`.forma-field-flat`, `box-shadow: none`); zero redundant Trait thinking box; zero auto-scan on link/scroll; zero colored status dots (`●`); zero `"Ouvrir"` action on save toasts.
- **19 Trait Outil Rules (`.agents/rules/outils-trait-craft.md` — when touching drawn tools):** `>= 24 px` real targets after `fitScale`, Trait `pointer-events: none` perch `>= 108 px` from right edge, `.outil-ctx-menu` `z-index: 2147483000`, popovers `2147482900`, pure `.obj` (no header chrome bar), right-click actions only, `LiquidTime` on ticking numbers, tool-specific GPU exit in `EXIT_SPECS` (`outilExitMotion.ts`), `Enter` commits & blurs, explicit `--ease-*` tokens in `:root`.
```

---

## 6. High-Frequency Gotchas Quick-Check (`MEMORY.md` Distilled)

- **OpenUI Lang 1.0:** Never reorder existing Zod schema keys; wrap reactive optionals as `reactive(z.T().optional())`.
- **Hydration (`<Renderer />`):** Only update `initialState` alongside `renderKey + 1` on workspace restore/switch; read `getField(undefined, key)` during render and guard child hydration effects with `!dirty.current` (single-mount prod safety).
- **CSS & Repères:** Avoid `X:has(> Y) > :not(Y)` (triggers full-document restyle); keep `overflow-x: clip` on `html, body`; position `ReperesOverlay` pins with CSS `translate`, never `transform`.
- **Communication Boundary:** Keep all technical terms (`CLS`, `rAF`, `Zod`, `IPC`, `WKWebView`, `mergeStatements`, etc.) inside skills, code, and AI prompts; translate into clear, concise, jargon-free language when addressing the human user.
