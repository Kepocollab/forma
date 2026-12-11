# MEMORY.md — Forma (Burn The Chat)

## Self-Maintenance Rules
- Read at the start of every cycle before planning or editing.
- Update after any meaningful architectural decision (ADR), verified gotcha, or stack change.
- Keep concise (`< 180` lines). Never duplicate `git log` and never store secrets or personal data.

---

## Stack Snapshot (2026-12-11)

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Generative UI Core** | `@openuidev/react-lang@1.3.0`, `@openuidev/lang-core@1.3.0`, `zod` | Real streaming OpenUI Lang 1.0 parser, custom `formaLibrary`, reactive `$state`, `@Functions`, `@Actions`, `mergeStatements`, `<Renderer />` |
| **Frontend App** | React 19, TypeScript 5.8 (strict), Vite 6, Tailwind CSS v4, `motion`, `lucide-react` | Standalone zero-friction web workspace ("Forma") ready for 10-second judge demos & future commercial release |
| **Worker Orchestration** | OpenCode CLI (`opencode-go/muse-ember-1.1-free#max`) | Parallel **Muse Ember 1.1 Free (`#max`)** workers & read-only auditors orchestrated by Neon X-High (sole multimodal visual judge) |
| **Verification** | Vitest (`--maxWorkers=1`), `tsc --noEmit`, Vite build, Python Playwright + Chrome headless | Automated parser tests, live click + light/dark visual audit, latency & RAM benchmarks, >= 99/100 blind judge gate |

---

## Architecture Decisions (ADR)

- **2026-12-11 — Clean Isolated Public Repo (`contest/burn-the-chat`):**
  Built standalone inside a dedicated public-ready repository with zero dependency on private local workspaces or personal data. Any judge can clone, run `npm install && npm run dev`, and experience live streaming OpenUI in under 10 seconds.
- **2026-12-11 — Dual-Mode Streaming OpenUI Engine:**
  Every rendered workspace surface goes through `@openuidev/react-lang`'s real `<Renderer />` parsing genuine OpenUI Lang 1.0 streams with reactive `$state` bindings and `@Actions`. Supports both Instant Live Mode (zero API key required, real token-by-token OpenUI Lang streaming + chained `@ToAssistant` screens + `mergeStatements` live patches) and Live Gateway/BYOK Mode (server-side proxy using `generateSystemPrompt` from `@openuidev/lang-core` with `THESYS_API_KEY` or OpenAI-compatible endpoint).
- **2026-12-11 — Quality Gate & Final Judge Role (`Neon X-High = Judge`, `>= 95/100`, `<= 300`-Line Cap):**
  **Neon X-High** (never DeepSeek) serves as the sole strict judge & final arbiter on every lot using real live execution, light/dark visual inspection, and objective before/after benchmarks (`>= 95/100` on both Craft/Wow and Reliability/Speed, 0 critical/major defects). Every source file (`src/**/*.{ts,tsx,css}` and `engine-rs/src/**/*.rs`) MUST stay strictly `<= 300` lines.
- **2026-12-11 — Zero-Crate Rust SSE Engine (`engine-rs/`) + React OpenUI Layer:**
  Pure Rust `std` HTTP/1.1 + SSE server (`0` external crates, compiles in `< 1.7s`, runs in `1.94 MB` RSS, `0.43 ms` health latency, `14–62 ms` OpenUI streaming TTFC) paired with React 19 + `@openuidev/react-lang@1.3.0` (`publishObservability={false}`) and instant local fallback.
- **2026-12-11 — Zero-Crate Rust Living Workspaces Persistence (`engine-rs/src/workspaces.rs`):**
  File-backed atomic JSON store (`FORMA_DATA_DIR`, default `.forma-data/workspaces.json`, gitignored) serving `GET /api/workspaces`, `POST /api/workspaces`, `DELETE /api/workspaces/:id` (capped at 12 newest-first, `Json::to_json_string()` zero-crate serializer) with transparent `localStorage` fallback. Restores canonical OpenUI Lang + `$state` + live patches in `0 ms` across tab switches and full browser reloads.
- **2026-12-11 — Zero-Crate Rust Live OpenUI Gateway Proxy (`engine-rs/src/live.rs` + `env_config.rs`):**
  `GET /api/live/status` & `POST /api/live` keep `THESYS_API_KEY` / `OPENAI_API_KEY` strictly server-side (process env + `.env` fallback), sync prompts byte-for-byte with `generateSystemPrompt(formaLibrary.toSpec())` (`engine-rs/prompts/{cloud,direct}-prompt.txt`), preserve HTTP refusal statuses (`401/403/429/503`) and verbatim Gateway `error.type`/`error.message`, pass bearer headers via `O_EXCL` `0o600` temp `-K` config files (RAII deleted on drop, zero secret in `argv`), and enforce loopback-only CORS (`http(s)://localhost|127.0.0.1|[::1][:port]` + `Vary: Origin`).
- **2026-12-11 — 23-Component Slow Burn OpenUI Library (`WeightedMatrix`, `BudgetSplit`, `TimelineBoard`):**
  Added 3 interactive multi-part OpenUI signature surfaces (`WeightedMatrix` + `MatrixCriterion` + `MatrixCandidate`, `BudgetSplit` + `BudgetSlice`, `TimelineBoard` + `TimelineItem`) using `useStateField` `$state` bindings and React Context registries (`useLayoutEffect` with identity-preserving upserts) so sliders, phase filters, and leader rankings update synchronously and persist across Rust workspace reloads.
- **2026-12-11 — Code-Splitting, Parallel Cold Boot & Isolated Slider Hot Path (Cycle 6):**
  Vite 8 / Rolldown `codeSplitting.groups` (`vendor-react`, `vendor-openui`, `vendor-zod`) + `React.lazy(OpenUiInspector)` (`requestIdleCallback` pre-warm) drops entry JS from `159.60 kB gz` to `30.18 kB gz` (`0` Vite 500 kB warnings, `108.7 ms` prod cold `first_heading_ms`). `useFormaSession` boots `loadInto({ merge: true })` and `startSurface` in parallel when the local mirror is empty, uses `workspacesRef` as single source of truth so slider ticks coalesce into React once per `220 ms` debounce, and memoizes `buildProjectionGeometry` (O(1) `resolveProjectionModel` on pointer scrub), `WeightedMatrix`, `BudgetSplit`, and `TimelineBoard`.
- **2026-12-11 — Cycle 7 / LOT A Cockpit Shell, 6 Scenarios, FLIP Matrix & RAM-Only Live Config:**
  Moved `CommandDock` from fixed overlay to `shrink-0` in-flow bottom bar (`0 px` occlusion across `1440×900`, `1280×800`, `420×844`), stripped raw telemetry from `TopBar`, expanded to 6 byte-identical Rust↔TS cockpit scenarios (`savings`, `laptop`, `sprint`, `travel`, `rent-vs-buy`, `subscriptions`) with EN/FR prompt parameter parsing, added GPU FLIP reordering + `WeightedSpotlight` + `+ Add option` + inline checklist/timeline add/rename + inline numeric slider edits persisted via OpenUI form state, wired surgical `mergeStatements` patch halo (`PatchHighlightProvider`) + inspector diff highlights, real `@ToAssistant` `$state` inheritance (`deriveChainedState`), RAM-only `POST/DELETE /api/live/config`, `CompareModal`, and 1-command `npm start` (`scripts/start-forma.mjs`). Switched `scripts/opencode-worker.sh` to `opencode-go/muse-ember-1.1-free#max`.
- **2026-12-11 — Cycle 8 / LOT B Living Decision Studio, Sliding Break-Even & Hardened Vercel Proxy:**
  Added `@OffsetSeries` (8th `@Function`), crossing-curve `Rent vs Buy` with GPU-gliding `Break-even` marker (`projectionDomain.ts` + `projectionMath.ts` + `ProjectionChart.tsx`) and explicit `"No break-even in horizon"` state, unified Decision Studio identity + exact 1-to-1 Rust↔TS catalog ordering, built zero-dep Vercel Web Standard proxy `api/live.ts` (included in `tsconfig.json` & `check-hygiene.py`, `vercel.json` `functions.includeFiles: engine-rs/prompts/*.txt`, strict IPv4/IPv6 + `redirect: "error"` SSRF guard, ephemeral BYOK or env key), and proved 5/5 out-of-catalog real LLM OpenUI Lang generations at `0` parser errors.
- **2026-12-11 — Cycle 9 / LOT C Slow Burn Continuity, Surgical A/B Compare & 120 Hz Hot Path:**
  Added persisted `status: "exploring" | "locked"` across Rust (`engine-rs/src/workspaces.rs`) + TS + `WorkspaceBar`, live derived tab verdicts (`src/engine/workspaceVerdict.ts`, matched 1:1 with `functions.ts` yields `4.5%/6.5%/8.5%`), smart `(Plan B)` forking + surgical `CompareModal` (`Plan B vs A: +$52,464`, `Changes only` toggle, humanized labels, synchronous `flushPendingSave` on open), Notion-ready Decision Brief Markdown + lossless `.openui` snapshot export (`applyStateOverridesToCode`) & `createParser`-validated import (`src/engine/openuiImport.ts`), focus-trapped modals with `.forma-modal-enter`, and decoupled `BudgetSplit` context cutting drag work p95 to `7.67 ms` (`<= 8.33 ms`).
- **2026-12-11 — Cycle 10 / LOT D Judge 3-Second Readiness & Submission Kit:**
  Hardened 1-command launcher `scripts/start-forma.mjs` (`detached` process groups, `stdio: ["ignore", "inherit", "inherit"]`, graceful Instant fallback when `cargo` is absent or Rust exits, `0` orphan processes on `SIGINT` verified in Mode A & Mode B), extended `scripts/check-hygiene.py` to `vercel.json`/prompts/launcher, shipped product-grade `README.md` (108 lines, exact 23/8/2 verified counts, 0 leaks), verified full 189-file + git-history privacy audit, and locked the calibrated 75s demo script & 207-char English tagline in `CARNET_DE_GUERRE_BURN_THE_CHAT.md`.
- **2026-12-11 — Neon X-High + OpenCode Workers:**
  Verified live binary `/Applications/OpenCode.app/Contents/Resources/opencode-cli run --auto -m opencode-go/deepseek-v4.1-flash#max` (`reasoningEffort: "max"`, fallback `opencode/deepseek-v4.1-flash-free#max`, `OPENCODE_DISABLE_SHARE=1`, visible live in OpenCode sidebar). Reconnected and verified live on OpenCode Go (`OK` smoke check) for Cycle 4+ parallel workers and blind judge.

---

## Verified Gotchas & Solutions

- **OpenCode CLI path on macOS:** `opencode` is not in default `$PATH`; invoke `/Applications/OpenCode.app/Contents/Resources/opencode-cli`. Always pass `OPENCODE_DISABLE_SHARE=1` and `--auto` (no `--archived` so workers stay visible in OpenCode's sidebar).
- **OpenUI Lang 1.0 positional props:** Arguments in OpenUI Lang are strictly positional in the exact Zod `z.object({...})` key order. Required props MUST precede optional props. Never reorder existing props once in use.
- **OpenUI streaming parser vs completed checks:** While `isStreaming={true}`, `incomplete` and `unresolved` references are normal and render progressively. Assert zero `errors`/`unresolved`/`orphaned` via `createParser` only on complete programs.
- **OpenUI `$state` bindings & reactive forms:** Two-way bindings use `$var` syntax and `useStateField` / OpenUI binding contracts from `@openuidev/react-lang`. Always verify against installed `node_modules/@openuidev/react-lang` types first (per official OpenUI skill rule #2). Note: `Renderer` runs `store.initialize(...)` in a post-commit effect, so SSR `renderToStaticMarkup` tests with `$vars` inside `@Functions` should either pass literals or test `$state` reactivity via `evaluateRoot` + `createStore()`.
- **OpenUI `$state` persistence trap (`initialState` vs `onStateUpdate`):** In `@openuidev/react-lang@1.3.0`, changing `initialState` re-runs `store.initialize(...)`. Pass `hydratedState` ONLY when switching/restoring a workspace (alongside `renderKey + 1`), NEVER update `hydratedState` inside `onStateUpdate` (store live snapshot in a ref + debounced persist).
- **Suppressing auto-mounted OpenUI devtools in dev:** Importing `src/openui/disableAutoDevtools.ts` before `App` sets `globalThis[Symbol.for("openui.devtools.autoMount")] = true`, keeping mobile `420px` bottom-right Send controls and Forma's custom `</>` inspector unobstructed.
- **Hygiene scanner covers root docs:** `scripts/check-hygiene.py` scans both `src/` + `engine-rs/src/` (`<= 300` lines + secret/privacy patterns) AND root docs (`README.md`, `AGENTS.md`, `MEMORY.md`, `DESIGN.md`, `CARNET_DE_GUERRE_BURN_THE_CHAT.md`).
- **OpenUI `toSpec()` vs `toJSONSchema()` for `generateSystemPrompt`:** `formaLibrary.toJSONSchema()` omits `schema.$defs` wrapper and `components` metadata expected by `generateSystemPrompt({ cloud: true, library })`; always pass `formaLibrary.toSpec()` (verified in `src/openui/systemPrompt.test.ts`).
- **Stable WAI-ARIA `tablist` slots in `WorkspaceBar`:** `upsertWorkspaceList` sorts newest-first for Rust persistence & reload hydration, so `WorkspaceBar` stabilizes tab order in-session (`mergeStableTabOrder`) so `ArrowRight`/`ArrowLeft`/`Home`/`End` and focus never jump under the user.
- **Root `overflow-x: clip` prevents off-screen fixed drawers from inflating `scrollWidth`:** Applying `overflow-x: clip` on `html, body` (`src/styles/tokens.css`) avoids `translate3d(100%, 0, 0)` drawers (`OpenUiInspector`) triggering false horizontal overflow at `420px` without breaking sticky positioning.
- **8 GB Mac Swap Hygiene:** Always run strictly one heavy build/test step at a time with `NODE_OPTIONS="--max-old-space-size=1024"` and `vitest run --maxWorkers=1`. Always isolate Chromium in `/tmp/btc-bench-<pid>` and terminate only our own tracked process group in `finally:`.
