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
| **Worker Orchestration** | OpenCode CLI (`opencode-go/deepseek-v4.1-flash#max`) | Parallel DeepSeek V4.1 Flash 1017 max-reasoning workers orchestrated by Neon X-High |
| **Verification** | Vitest (`--maxWorkers=1`), `tsc --noEmit`, Vite build, Python Playwright + Chrome headless | Automated parser tests, live click + light/dark visual audit, latency & RAM benchmarks, >= 99/100 blind judge gate |

---

## Architecture Decisions (ADR)

- **2026-12-11 — Clean Isolated Public Repo (`contest/burn-the-chat`):**
  Built standalone inside `/Users/jourdes/Desktop/Hackaton project` with zero dependency on private local workspaces or personal data. Any judge can clone, run `npm install && npm run dev`, and experience live streaming OpenUI in under 10 seconds.
- **2026-12-11 — Dual-Mode Streaming OpenUI Engine:**
  Every rendered workspace surface goes through `@openuidev/react-lang`'s real `<Renderer />` parsing genuine OpenUI Lang 1.0 streams with reactive `$state` bindings and `@Actions`. Supports both Instant Live Mode (zero API key required, real token-by-token OpenUI Lang streaming + chained `@ToAssistant` screens + `mergeStatements` live patches) and Live Gateway/BYOK Mode (server-side proxy using `generateSystemPrompt` from `@openuidev/lang-core` with `THESYS_API_KEY` or OpenAI-compatible endpoint).
- **2026-12-11 — Quality Gate & Final Judge Role (`Neon X-High = Judge`, `>= 95/100`, `<= 300`-Line Cap):**
  **Neon X-High** (never DeepSeek) serves as the sole strict judge & final arbiter on every lot using real live execution, light/dark visual inspection, and objective before/after benchmarks (`>= 95/100` on both Craft/Wow and Reliability/Speed, 0 critical/major defects). Every source file (`src/**/*.{ts,tsx,css}` and `engine-rs/src/**/*.rs`) MUST stay strictly `<= 300` lines.
- **2026-12-11 — Zero-Crate Rust SSE Engine (`engine-rs/`) + React OpenUI Layer:**
  Pure Rust `std` HTTP/1.1 + SSE server (`0` external crates, compiles in `< 1.7s`, runs in `1.94 MB` RSS, `0.43 ms` health latency, `14–62 ms` OpenUI streaming TTFC) paired with React 19 + `@openuidev/react-lang@1.3.0` (`publishObservability={false}`) and instant local fallback.
- **2026-12-11 — Neon X-High + OpenCode DeepSeek V4.1 Flash 1017 (`#max`):**
  Verified live binary `/Applications/OpenCode.app/Contents/Resources/opencode-cli run --auto -m opencode-go/deepseek-v4.1-flash#max` (`reasoningEffort: "max"`, fallback `opencode/deepseek-v4.1-flash-free#max`, `OPENCODE_DISABLE_SHARE=1`, visible live in OpenCode sidebar). Avoids Antigravity 4x custom-agent quota tax while parallelizing 2–4 disjoint workers cleanly.

---

## Verified Gotchas & Solutions

- **OpenCode CLI path on macOS:** `opencode` is not in default `$PATH`; invoke `/Applications/OpenCode.app/Contents/Resources/opencode-cli`. Always pass `OPENCODE_DISABLE_SHARE=1` and `--auto` (no `--archived` so workers stay visible in OpenCode's sidebar).
- **OpenUI Lang 1.0 positional props:** Arguments in OpenUI Lang are strictly positional in the exact Zod `z.object({...})` key order. Required props MUST precede optional props. Never reorder existing props once in use.
- **OpenUI streaming parser vs completed checks:** While `isStreaming={true}`, `incomplete` and `unresolved` references are normal and render progressively. Assert zero `errors`/`unresolved`/`orphaned` via `createParser` only on complete programs.
- **OpenUI `$state` bindings & reactive forms:** Two-way bindings use `$var` syntax and `useStateField` / OpenUI binding contracts from `@openuidev/react-lang`. Always verify against installed `node_modules/@openuidev/react-lang` types first (per official OpenUI skill rule #2). Note: `Renderer` runs `store.initialize(...)` in a post-commit effect, so SSR `renderToStaticMarkup` tests with `$vars` inside `@Functions` should either pass literals or test `$state` reactivity via `evaluateRoot` + `createStore()`.
- **Suppressing auto-mounted OpenUI devtools in dev:** Importing `src/openui/disableAutoDevtools.ts` before `App` sets `globalThis[Symbol.for("openui.devtools.autoMount")] = true`, keeping mobile `420px` bottom-right Send controls and Forma's custom `</>` inspector unobstructed.
- **8 GB Mac Swap Hygiene:** Always run strictly one heavy build/test step at a time with `NODE_OPTIONS="--max-old-space-size=1024"` and `vitest run --maxWorkers=1`. Always isolate Chromium in `/tmp/btc-bench-<pid>` and terminate only our own tracked process group in `finally:`.
