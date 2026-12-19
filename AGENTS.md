# AGENTS.md — Forma (Burn The Chat · Slow Burn)

> **Session Start Reflex:** Read [`MEMORY.md`](./MEMORY.md), [`DESIGN.md`](./DESIGN.md), and [`CARNET_DE_GUERRE_BURN_THE_CHAT.md`](./CARNET_DE_GUERRE_BURN_THE_CHAT.md) before planning or editing.

---

## 1. Mission & Non-Negotiable Quality Bar

- **Product:** **Forma** — a clean, standalone, public-ready AI Workspace powered by **real streaming OpenUI (`@openuidev/react-lang` + `@openuidev/lang-core`)** that replaces walls of chat text with directly manipulable live interfaces and real-desktop overlays.
- **Competition:** **Burn The Chat — Track 02 Application (Slow Burn)** (deadline: Dec 20, 23:59 PT / Dec 21, 08:59 Paris).
- **Mandatory Score Gate (`>= 95 / 100`):** Every modification must be assessed (never delegated to DeepSeek workers) using live app execution, visual light/dark screenshot inspection, and objective benchmarks: **>= 95 / 100** on BOTH dimensions (Wow/OpenUI Originality & Reliability/Animations/Speed), **0 critical or major defects**, and strict official Burn The Chat readiness (`/15`).
- **Zero Personal Data & Zero Secrets:** Never commit personal names, private paths, API keys, tokens, or local user folders. Never read, print, modify, or commit `.env`.

---

## 2. Orchestration Architecture

1. **Chief Orchestrator:** Decomposes work into disjoint worker scopes (zero overlapping file paths), reviews every diff critically, integrates cleanly, and runs final verification.
2. **Parallel Workers (OpenCode CLI):** Invoked via `bash scripts/opencode-worker.sh <worker-name> <prompt-file-or-string>` (`OPENCODE_DISABLE_SHARE=1`), capped to keep this 8 GB RAM Mac light and quiet. Reap temporary workers and test processes before closing a cycle.

---

## 3. Repository Map & Code Hygiene Iron Laws

| Path | Role |
| :--- | :--- |
| `src/openui/` | Real `@openuidev/react-lang` library (46 components: Surface, NotebookBoard, WeightedMatrix, LogStream, 36 drawn tools across Temps/Argent/Maison/Vivant/Git/GitHub/Workspace/Monid, 3 status cards) |
| `src/components/` | UI shell (`TopBar`, `HomeCanvas`), Trait companion, `creations/`, `context/`, `studio/` |
| `src/desktop/` | Desktop stage, `native/` overlay & hit regions, `fx/` WebGL burn & shaders, `link/` universal window linking & repères, `terminal/` |
| `src/engine/` | Streaming OpenUI Lang transport, intent routers, Monid/Git/Workspace/image helpers, `mergeStatements` patch engine |
| `src/context/` | Local file extraction (PDF, CSV, XLSX, DOCX, ICS, images), compression (`inflateRaw.ts`), safety guards |
| `src/logs/` | Real activity & Git/GitHub log source adapters |
| `src/styles/` | Semantic light/dark tokens (`DESIGN.md`), GPU-only motion primitives, anti-bloat surface rules |
| `engine-rs/` | Zero-crate Rust HTTP/SSE loopback engine (`:4319`) & synced `prompts/*.txt` |
| `src-tauri/` | Tauri v2 native shell ("Tester en réel"): transparent overlay, Rust cursor click-through, CoreGraphics/AX real-window linking, snapshots, `forma-engine` sidecar |
| `api/`, `server/` | Stateless Vercel functions (`live`, `monid`, `github`, `google`, `images`, `rateLimit`) & local Chrome WS bridge |
| `tests/` | Integration tests for approved/reviewed live routes and creation receipts |
| `scripts/` | Launchers, `check-hygiene.py`, `check-perimeters.py`, `sync-openui-prompts.mjs`, native verification gates (`verify-native*.py`), QA harnesses (`qa_*.py`) |
| `docs/qa/` | QA specs, matrices, red-team & benchmark reports |

### Code Hygiene Iron Laws
1. **Strict `<= 300` Lines Per Source File:** Every file under `src/`, `engine-rs/src/`, `api/`, `server/`, and `src-tauri/src/` MUST stay **strictly `<= 300` lines** (target `<= 250`).
2. **Strict TypeScript:** Zero `any`, zero `@ts-ignore`, zero unused imports/vars, zero dead code.
3. **Real OpenUI Only:** Every generated interface renders via `@openuidev/react-lang` `<Renderer />` with validated OpenUI Lang 1.0 (`createParser` zero-error unit tests).
4. **8 GB Mac Discipline:** Strictly one heavy local build/test command at a time (`NODE_OPTIONS="--max-old-space-size=1024"`, `vitest run --maxWorkers=1`). Always reap spawned servers, Chromium profiles, and test apps in `finally:` blocks.

---

## 4. Installed Skills & Routing

- **Design & Motion:** Apply [DESIGN.md](DESIGN.md) with `.agents/skills/luminous-kinetic-craft/SKILL.md`, `.agents/skills/burn-the-chat-design/SKILL.md`, `.agents/skills/kinetic-morph-da/SKILL.md`, `.agents/skills/avatar-draw-mockups/SKILL.md`, and `.agents/skills/forma-desktop-drawable/SKILL.md`.
- **OpenUI Runtime & Lang:** `.agents/skills/openui/SKILL.md`
- **Engineering Discipline:** `.agents/skills/test-driven-development/SKILL.md`, `verification-before-completion/SKILL.md`, `systematic-debugging/SKILL.md`, `requesting-code-review/SKILL.md`, `code-hygiene/SKILL.md`
- **Orchestration:** `.agents/skills/opencode-worker-orchestration/SKILL.md`
- **Rules:** `.agents/rules/human-design-veto.md`, `.agents/rules/outils-trait-craft.md`, `.agents/rules/quality-and-hygiene.md`

---

## 5. Verification Commands

- **Hygiene & Perimeters:** `npm run guard` (`python3 scripts/check-hygiene.py && python3 scripts/check-perimeters.py`)
- **Typecheck:** `NODE_OPTIONS="--max-old-space-size=1024" npx tsc --noEmit`
- **Unit & OpenUI Tests:** `NODE_OPTIONS="--max-old-space-size=1024" npx vitest run --maxWorkers=1`
- **Production Build:** `NODE_OPTIONS="--max-old-space-size=1024" npm run build`
- **Rust Engine Tests:** `cargo test --manifest-path engine-rs/Cargo.toml -j 1`
- **Prompt Sync (after any `formaLibrary` change):** `node scripts/sync-openui-prompts.mjs`
- **Geometric visual veto gate** — `npm run verify:visual` (`python3 scripts/verify-live.py --visual`, or `FORMA_VERIFY_VISUAL=1`) opens `FORMA_LIVE_URL` or boots `vite preview` of `dist/`. It checks `1440×900`, `1280×800`, and `420×844` in light, dark, and `prefers-reduced-motion: reduce`, at rest and scrolled: 0 px floating occlusion (dock, pills, banners, toasts vs sliders, checkboxes, radios, buttons, inputs), no horizontal overflow, CLS at most `0.01` (exact score is still reported; headless subpixel noise near `1e-4` is not a veto), no native `<select>`, and no `pageerror` / `console.error` / asset HTTP 5xx. Screenshots and `report.json` go to `FORMA_VISUAL_SHOTS` (default `.btc-artifacts/visual`, gitignored). A missing optional `/api` or `ws-chrome` backend is recorded and does not fail the gate.
- **Native overlay UI gate:** `python3 scripts/verify-native.py http://127.0.0.1:4179` (with `dist/` served on `127.0.0.1:4179`; stubs Tauri bridge, checks twin-flame reveal, launch storms, dock keyboard/blur, Trait drag, sandbox windows, Creations, OpenUI stream, theme toggle, Masquer unmount, relaunch, hit regions, zero errors).
- **Native host red-team gate:** `python3 scripts/verify-native-host.py` (release app built via `npm run desktop:build`, ports `4323`/`4319` free; checks bridge origin/CSRF 403s, engine foreign-origin rejection, hostile/oversized payloads, 24-launch storm, single-instance exit, real cursor click-through, SIGTERM/SIGKILL watchdog).
- **Native real-desktop live proof (macOS):** `python3 scripts/verify-native-live.py` (release app built, ports `4323`/`4319` free, `FORMA_NO_FOCUS=1`; real CoreGraphics input, app-snapshot twin-flame burn, dock/chat/attach/notebook frames, real TextEdit window linking + AX read + repère card, Masquer smooth return). Use `FORMA_LIVE_SHOTS=<dir>` for `report.json`/`diag.jsonl`, and `FORMA_LIVE_SNAPSHOTS=1` for transparent WKWebView PNG captures (informational timings only in snapshot mode).

---

## 6. Auto-Maintenance (`AGENTS.md` & `MEMORY.md`)

1. Read `MEMORY.md` at session start; update it after every significant ADR, gotcha, or stack change.
2. Keep `MEMORY.md` concise (`< 180` lines). Never duplicate `git log`.
3. Update `AGENTS.md` whenever skills, scripts, or verification gates change.
4. Never store secrets, tokens, or personal information in any tracked file.
