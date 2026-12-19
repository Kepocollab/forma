# MEMORY.md — Forma (Burn The Chat)

## Self-Maintenance Rules
- Read at the start of every cycle before planning or editing.
- Update after any meaningful architectural decision (ADR), verified gotcha, or stack change.
- Keep concise (`< 180` lines). Never duplicate `git log` and never store secrets or personal data.

---

## Stack Snapshot

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Generative UI Core** | `@openuidev/react-lang@1.3.0`, `@openuidev/lang-core@1.3.0`, `zod` | Real streaming OpenUI Lang 1.0 parser, 50-component `formaLibrary`, reactive `$state`, `mergeStatements`, `<Renderer />` |
| **Frontend App** | React 19, TypeScript 7 (strict), Vite 8 (multi-page `index.html` + `overlay.html`), Tailwind CSS v4, `lucide-react`, `pdfjs-dist` (lazy) | Web workspace & transparent desktop overlay UI |
| **Local Engine** | Zero-crate Rust (`engine-rs/`) | Pure `std` HTTP/SSE loopback server (`:4319`), live proxy, Git/GitHub/Google/Monid bridges |
| **Native Shell** | Tauri v2 (`src-tauri/`, `forma-desktop`) | Dual-window macOS/Windows shell, click-through polling, CoreGraphics/AX real-window linking, WKWebView snapshots, bundled sidecar |
| **Hosted Proxy** | Vercel Web Standard functions (`api/`) | Stateless `live`, `monid`, `github`, `google`, `images`, `rateLimit` routes |
| **Verification** | Vitest (`--maxWorkers=1`), `tsc --noEmit`, `cargo test`, `npm run guard`, `verify-native*.py`, `verify-live.py --visual` | Unit/parser tests, hygiene/perimeter guards, geometric veto gate (3 viewports, light/dark, reduced motion, occlusion/overflow/CLS), real-desktop proof |

---

## Active Architecture Decisions (ADR)

- **Clean Public-Ready Repo:** Standalone repository with zero personal data, secrets, or local user paths. `.env` is strictly untracked; `.env.example` documents optional keys. `npm run guard` enforces `<= 300` lines across `src/`, `engine-rs/src/`, `api/`, `server/` plus secret/privacy scans on scripts and root docs.
- **Trait-First OpenUI Library (`src/openui/library.ts`):** 50 registered components (`Surface`, `SurfaceHeader`, `MetricStrip` + `MetricTile`, `BudgetSplit` + `BudgetSlice` with optional 6th `amount` arg for exact invoice/CSV line prices, `NotebookBoard`, `WeightedMatrix` + `MatrixCriterion` + `MatrixCandidate`, `LogStream`, 36 drawn tools across Temps/Argent/Maison/Vivant/Git/GitHub/Workspace/Monid incl. `WeeklyEnvelopes` optional 4th `period: "week" | "month"` arg, and 3 quiet status cards: `OutilClarify`, `OutilPluginPrompt`, `OutilFallback`). Family chunks are lazy-loaded and pre-warmed before `<Suspense>`. Prompts live in `engine-rs/prompts/{cloud,direct}-prompt.txt` (synced via `node scripts/sync-openui-prompts.mjs`).
- **Dual-Mode Streaming & Server-Side Keys:** Local tools work with zero API key. Live generation streams through `engine-rs` (`:4319`) or `api/live.ts`, preserving HTTP refusal statuses (`401/403/429/503`) and keeping API keys strictly server-side / RAM-only (`POST/DELETE /api/live/config`, `/api/monid/config`, `/api/github/config`). `stripOpenUiEnvelope` cleans Gateway envelope markers before `mergeStatements` / `createParser`, and `guardDestructivePatch` protects against Refine wiping existing sections.
- **Saved Creations (`src/components/creations/`, `src/storage/savedCreations.ts`):** Right-click `Sauvegarder` stores a miniature + exact `$state` snapshot in `Créations` on Home & Desktop. Reopening a tool restores `loadLastToolState(toolId)` when `$state` is empty (purged only on explicit `reset()`).
- **Monid, Git/GitHub & Logs:** Read-only local `engine-rs/src/git.rs` (redacts `.env`/secret-like files) + GitHub OAuth/repos + 3 live Monid objects (`MonidTrendPulse`, `MonidReviewGauge`, `MonidSignalSheet`). `LogStream` (`src/logs/logSources.ts`) reads real activity and linked Git/GitHub events directly; the model never fabricates log lines.
- **Home Intro & Send FX (`src/components/companion/`):** WebGL intro wall (`introWall.ts`) uses a pre-mounted canvas toggled by `display` (avoids body restyles); `introTurn.ts` fades the face 1→0 over 0–55° and back 650–700°. Send effects (`playSendFx`) measure glyphs synchronously before field clear and run `aspire`/`burn` overlays.
- **Desktop Mode (`src/desktop/fx/`):** Satin wallpaper shader & WebGL fire shader share a warm pool (`glPool.ts`) compiled via `KHR_parallel_shader_compile` without blocking `finish()`. Stage, fire, and spark portal into `#forma-desktop-host` on `body`.
- **Native Desktop Shell ("Tester en réel", `src-tauri/` + `src/desktop/native/`):**
  - Two windows: `main` (`index.html`, 1280×820) and prewarmed hidden `overlay` (`overlay.html`, transparent borderless always-on-top). Plain `cargo build --release` lacks `tauri/custom-protocol`; always use `npm run desktop:build`.
  - Click-through is owned by Rust (`input.rs`), driven by JS-published interactive hit rects (`useNativeHitRegions.ts`). Native requests rewrite `/api/*` to `http://127.0.0.1:4319` and enforce strict exact-origin CORS (`tauri://localhost`, `http(s)://tauri.localhost`, Vercel origin, loopback) + bridge CSRF (`127.0.0.1:4323`).
  - `FORMA_NO_FOCUS=1` sets `ActivationPolicy::Accessory` + `orderFrontRegardless` at level 25 so proof runs never steal focus or Space.
  - **App-snapshot burn & smooth return:** Entering real desktop captures `main` (`snapshot.rs`), paints it on the overlay curtain, hides `main`, and burns the snapshot texture in WebGL (`burnCover.ts`, `burnFire.ts`). `stagePrewarm.ts` warms Trait and dock under the cover before burn. `Masquer` runs a tokenized handshake (`return_app.rs` / `mainHandshake.ts`: `main_handoff` → `main_painted` → `return_revealed`).
  - **Universal real macOS window linking (`macos_cf.rs`, `ax_ffi.rs`, `ax_read.rs`, `windows.rs`):** CoreGraphics lists on-screen layer-0 windows (`real_windows`); Accessibility reads bounded text blocks (`real_window_read`, 0.35s timeout, 260-node/60-block/6000-char caps, skips `AXSecureTextField`, async `spawn_blocking` off main thread). `linkZone.ts` latches hovered targets once « Lâcher pour relier » shows; `liquidReal.ts` wraps real OS rects in a warm amber rim. Without Accessibility permission, linking still works and honestly reports `accessibility_not_trusted`.
- **Diagnostics:** `FORMA_NATIVE_DIAG=1` + `FORMA_DIAG_OUT=<jsonl>` enables `diag.ts`/`diagSampler.ts`; `FORMA_LIVE_SNAPSHOTS=1` enables transparent WKWebView PNG captures via `diag_snapshot` (timing is informational in snapshot mode, strictly gated in clean mode).

---

## Verified Gotchas & Solutions

- **OpenUI Lang 1.0 positional props:** Arguments are strictly positional in Zod key order; required props precede optional props. Never reorder existing props once in use.
- **`reactive(z.T().optional())` not `reactive(z.T()).optional()`:** `@openuidev/lang-core@1.3.0` checks `isReactiveSchema()` on the outer schema without unwrapping `ZodOptional`; wrapping outside silently breaks `$state` writebacks.
- **`initialState` vs `onStateUpdate`:** Updating `initialState` re-runs `store.initialize(...)`. Pass `hydratedState` only when switching/restoring a workspace alongside `renderKey + 1`; keep live snapshots in a ref + debounced persist.
- **Single-mount production hydration:** Read `getField(undefined, key)` during render and key child hydration `useEffect`s on `[storedRaw]` with a `!dirty.current` guard (never `[getField]`, which only worked under `<StrictMode>`).
- **`formaLibrary.toSpec()` for prompt sync:** Always pass `toSpec()` (not `toJSONSchema()`) to `generateSystemPrompt`; `scripts/sync-openui-prompts.mjs` uses `jiti` alias `"@": src/`.
- **Suppress OpenUI auto-devtools:** Import `src/openui/disableAutoDevtools.ts` before `App` so auto-mounted devtools never occlude bottom-right controls.
- **CSS & layout traps:** Avoid `X:has(> Y) > :not(Y)` (triggers full-doc Chrome restyle on DOM insert; use sibling combinators). Keep `overflow-x: clip` on `html, body` so off-screen fixed drawers never inflate `scrollWidth`. In `ReperesOverlay`, position pins with `translate`, never `transform` (so pill `scale` never shifts anchor).
- **AppKit window spaces:** Never combine `CanJoinAllSpaces` and `MoveToActiveSpace` (throws `NSInternalInconsistencyException`); Tauri already sets `CanJoinAllSpaces`, only OR `FullScreenAuxiliary` on the main thread.
- **No blue focus rings / no input focus glow / smooth exits:** Always use calm neutral warm ink focus rings (`--focus-ring-edge` / `--focus-ring-glow`) on buttons/controls only; input boxes and `<textarea>` fields never use an outer focus glow (`box-shadow: none`, `.forma-field-flat` flat border shift only). Keep zero colored status dots (`●`) and play GPU exit animations before unmounting overlays/popovers/drawers.
- **Outil craft invariants:** Single Trait pointer-events-none perch (`>= 108 px` from right edge), `z-index: 2147483000` on `.outil-ctx-menu` and `2147482900` on popovers/date picker (`OutilDatePicker` fixed 42-cell grid), `LiquidTime` on ticking numbers, tool-specific GPU exit motion (`outilExitMotion.ts`), and `>= 24 px` real hit targets after `fitScale`.
- **Notebook & real-window proofs:** Route notebook prompts locally (`isNotebookIntent`) before model routing. On macOS proof runs, wait for two consecutive identical `real_windows` rects after launching TextEdit before dropping Trait.
- **8 GB Mac hygiene:** Run strictly one heavy build/test command at a time (`NODE_OPTIONS="--max-old-space-size=1024"`, `vitest run --maxWorkers=1`, `cargo test -j 1`) and always reap spawned processes/temp profiles in `finally:`.
- **IntroWall timing map & layering:** `IntroWall` separates `uTex` (pure-alpha ink, `gl.LINEAR`, `UNPACK_PREMULTIPLY_ALPHA_WEBGL = true`) from `uWhen` (`Uint8Array` `gl.LUMINANCE`, `gl.NEAREST`, `UNPACK_ALIGNMENT = 1`) so scrolling never leaks word edges via bilinear/premultiplied red-channel averaging. Mount `.intro-wall` at `z-index: 1` before `.fm-companion-center` so cold dark-mode `RgbPixelBackdrop` never paints over it.
- **Companion action tag parsing & CSV decimals:** Parse `[DRAW:...]`, `[OPEN:...]`, `[STYLE:...]`, `[CANNOT]` on full unwrapped replies (never slice at a fixed char head limit) and strip all internal tags in `cleanBubbleReply`. When parsing CSV rows locally (`outilsArgsExtract.ts`), detect delimiter per line (`;` vs `,`) so French decimal commas (`29,90`) are never split.
