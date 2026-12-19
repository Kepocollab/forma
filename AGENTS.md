# AGENTS.md — Forma (Burn The Chat · Slow Burn)

> **Session Start Reflex:** Read [`MEMORY.md`](./MEMORY.md), [`DESIGN.md`](./DESIGN.md), and [`CARNET_DE_GUERRE_BURN_THE_CHAT.md`](./CARNET_DE_GUERRE_BURN_THE_CHAT.md) before planning or editing.

---

## 1. Mission & Non-Negotiable Quality Bar

- **Product:** **Forma** — a clean, standalone, public-ready AI Workspace powered by **real streaming OpenUI (`@openuidev/react-lang` + `@openuidev/lang-core`)** that replaces walls of chat text with directly manipulable live interfaces.
- **Competition:** **Burn The Chat — Track 02 Application (Slow Burn)** (deadline: Dec 20, 23:59 PT / Dec 21, 08:59 Paris).
- **Mandatory Score Gate (`>= 95 / 100`):** **Every modification** must be assessed (never delegated to DeepSeek workers) using live app execution, visual light/dark screenshot inspection, and objective benchmarks: **>= 95 / 100** on BOTH dimensions (Wow/OpenUI Originality & Reliability/Animations/Speed), **0 critical or major defects**, and strict official Burn The Chat readiness (`/15`: Usefulness `/5`, Interface Fit `/5`, Polish & Direct Manipulation `/5`).
- **Zero Personal Data & Zero Secrets:** Never commit personal names, private paths, API keys, tokens, or local user folders. The repository must stay 100% public-ready and sellable as a clean standalone product.

---

## 2. Mandatory Orchestration Architecture (Neon X-High + OpenCode DeepSeek Workers)

Every work cycle enforces strict role separation:

1. **Chief Orchestrator (Neon X-High on Antigravity):**
   - Reads the Warbook, chooses the highest-impact offensive, decomposes work into **2–4 strictly disjoint worker briefs** (zero overlapping file paths).
   - Never builds everything alone: delegates deep research, OpenUI component implementation, motion craft, and performance optimization to parallel OpenCode workers.
   - Reviews every worker diff critically, integrates cleanly, runs live app + browser verification, and inspects light/dark screenshots. The final approval applies the same strict score gate (`>= 95/100`), with no required reviewer model. DeepSeek workers execute parallel tasks only.
2. **Parallel Workers (DeepSeek V4.1 Flash 1017 at Maximum Reasoning via OpenCode):**
   - Invoked via `bash scripts/opencode-worker.sh <worker-name> <prompt-file-or-string>` targeting `opencode-go/deepseek-v4.1-flash#max` (automatic fallback: `opencode/deepseek-v4.1-flash-free#max`), with `--auto` (visible live in OpenCode sidebar) and `OPENCODE_DISABLE_SHARE=1`.
   - Always run 2–4 workers in parallel on disjoint scopes, capping concurrency to keep our 8 GB RAM Mac light and quiet.
   - Always terminate temporary workers and test processes before closing a cycle.

---

## 3. Repository Map & Code Hygiene Iron Laws

| Path | Role |
| :--- | :--- |
| `src/day/`, `src/ledger/`, `src/plan/`, `src/context/` | Daily tools, source retention, offer comparison, impact previews and recovery |
| `src/openui/` | Real `@openuidev/react-lang` component library (`defineComponent`, `createLibrary`, custom `@Functions`, custom `@Actions`, prompt options) |
| `src/components/` | UI shell, streaming canvas, living workspace chrome, OpenUI inspector drawer |
| `src/engine/` | Real streaming OpenUI Lang transport (instant zero-key live stream + OpenUI Gateway / BYOK server proxy + `mergeStatements` patch engine) |
| `src/styles/` | Semantic light/dark tokens (`DESIGN.md`), calm GPU-only motion primitives, anti-bloat surface rules |
| `scripts/` | `opencode-worker.sh`, `btc-cycle-guard.sh`, native verification gates (`verify-native.py` overlay UI, `verify-native-host.py` real host/red-team, `verify-native-live.py` real-desktop proof with OS input) |
| `src-tauri/` + `src/desktop/native/` | Tauri v2 native shell ("Tester en réel"): transparent overlay on the real desktop, Rust cursor click-through, bundled `forma-engine` sidecar, dock launcher |
| `.agents/skills/` | Installed OpenUI, TDD, Verification, Debugging, Code Hygiene, Design Craft, and Orchestration skills |
| `.agents/rules/` | Always-on engineering, privacy, motion, and 99/100 quality rules |
| `CARNET_DE_GUERRE_BURN_THE_CHAT.md` | Living Warbook, 3-phase battle plan, prioritized backlog, merge ledger, quarantine, and Submission Kit |

### Code Hygiene Iron Laws
1. **Strict `<= 300` Lines Per Source File:** Every `src/**/*.{ts,tsx,css}` file MUST stay **strictly `<= 300` lines** (target `<= 250`). Split cohesive sub-modules early.
2. **Strict TypeScript:** Zero `any`, zero `@ts-ignore`, zero unused imports/vars, zero dead code.
3. **Real OpenUI Only:** Every generated interface renders via `@openuidev/react-lang` `<Renderer />` with validated OpenUI Lang 1.0 (`createParser` zero-error unit tests).
4. **8 GB Mac Discipline:** Strictly one heavy local build/test command at a time (`NODE_OPTIONS="--max-old-space-size=1024"`, `vitest run --maxWorkers=1`). Always reap test servers and headless Chromium profiles in `finally:` blocks.

---

## 4. Installed Skills & Routing

- **Luminous Kinetic Studio for Forma.** Apply [DESIGN.md](DESIGN.md) with `luminous-kinetic-craft` (master craft & 44-component matrix), `burn-the-chat-design` for human-design vetoes, and `kinetic-morph-da` for motion and film. Preserve one workspace ink family across previews, interactions, and reopening while keeping living atmosphere, optical glass, and saturated data-viz crisp and WCAG AA legible.

- **OpenUI Runtime & Lang:** `.agents/skills/openui/SKILL.md` (official `thesysdev/skills` + 19 references)
- **Engineering Discipline:** `.agents/skills/test-driven-development/SKILL.md`, `verification-before-completion/SKILL.md`, `systematic-debugging/SKILL.md`, `requesting-code-review/SKILL.md`, `code-hygiene/SKILL.md`
- **Design & Motion Craft:** `.agents/skills/luminous-kinetic-craft/SKILL.md`, `.agents/skills/burn-the-chat-design/SKILL.md`, `.agents/skills/kinetic-morph-da/SKILL.md`, `.agents/skills/avatar-draw-mockups/SKILL.md`, `.agents/skills/forma-desktop-drawable/SKILL.md`, plus global `~/.agents/skills/` (`impeccable`, `ui-anti-bloat-craft`, `ui-motion-craft`, `modern-web-guidance`, `unslop`, `hallmark`, `mac-ram-guard`)
- **Orchestration:** `.agents/skills/opencode-worker-orchestration/SKILL.md`

---

## 5. Verification Commands

- **Typecheck:** `NODE_OPTIONS="--max-old-space-size=1024" npx tsc --noEmit`
- **Unit & OpenUI Parser Tests:** `NODE_OPTIONS="--max-old-space-size=1024" npx vitest run --maxWorkers=1`
- **Production Build:** `NODE_OPTIONS="--max-old-space-size=1024" npm run build`
- **Launch and inverse dates** — `python3 scripts/verify-launch.py` on a production build. Check the first-use OpenUI project, parallel slack, revised start, alternative one-task cuts, infeasible target, Escape, apply and reload, locked planning and read-only comparison. Use `FORMA_LAUNCH_SHOTS` to choose a private output directory.
- **Everyday workspaces** — After `npm run build`, run `python3 scripts/verify-utility.py` with Python Playwright and Chrome. This uses synthetic inputs and a local copy of the compiled app. Check the home cards, the three header buttons, the four manual tools, missed deadlines, quote updates, tab isolation, blocked saves, private backups, absent unapproved writes, and mobile layouts. Inspect the 320 px and desktop captures. Use `FORMA_UTILITY_SHOTS` for an external output folder.
- **Live Browser & Benchmark Gate** — `python3 scripts/verify-live.py` checks the four collapsed examples (running, cities, sprint and income), home prompt and menu-based Plan B access at 320 px, monochrome list counters and target gauges, the 10 → 5 → 10 year keyboard round trip, both Rent vs Buy amounts, the break-even marker and inspector clearance measured in one frame alongside the performance benchmarks. Pass `--visual` for the geometric veto gate below (the benchmark entry stays the default).
- **Geometric visual veto gate** — `npm run verify:visual` (`python3 scripts/verify-live.py --visual`, or `FORMA_VERIFY_VISUAL=1`) opens `FORMA_LIVE_URL` or boots `vite preview` of `dist/`. It checks `1440×900`, `1280×800`, and `420×844` in light, dark, and `prefers-reduced-motion: reduce`, at rest and scrolled: 0 px floating occlusion (dock, pills, banners, toasts vs sliders, checkboxes, radios, buttons, inputs), no horizontal overflow, CLS at most `0.01` (exact score is still reported; headless subpixel noise near `1e-4` is not a veto), no native `<select>`, and no `pageerror` / `console.error` / asset HTTP 5xx. Screenshots and `report.json` go to `FORMA_VISUAL_SHOTS` (default `.btc-artifacts/visual`, gitignored). A missing optional `/api` or `ws-chrome` backend is recorded and does not fail the gate.
- **Context, Curve, 32-Scene Plan & Audit Gates:** `python3 scripts/verify-context-impact.py`, `python3 scripts/verify-curve.py`, `python3 scripts/verify-plan-scenes.py`, and `python3 scripts/verify-opus-and-fixes.py` (covers the 7 Chrome audit fixes, goal-seeking flag, Before/After `0/50/100%`, Hold-to-Compare, Smart Selection, Living CSV diff, EN rephrasing, reduced motion, and `3×120` perf).
- **Native desktop shell ("Tester en réel")** — After `npm run build`, run `python3 scripts/verify-native.py` against a local server (`FORMA_NATIVE_URL`, default `http://127.0.0.1:5179`) or a preview URL bound to `127.0.0.1`. It stubs the Tauri bridge and checks the twin-flame reveal on a transparent root, launch storms, hide-during-reveal, dock keyboard/blur, anchored dock handle, Trait size pill and in-frame drag (39 checks incl. 1024×640), Chrome/Explorer/Terminal windows, `data-link-window`, Creations, a streamed OpenUI tool, theme toggle, "Masquer" unmounting the stage, relaunch, hit regions and zero console/page errors. Use `FORMA_NATIVE_SHOTS` for an external output folder.
- **Native host red-team gate** — With the release app built (`npm run desktop:build`), run `python3 scripts/verify-native-host.py`: it launches the real binary, verifies bridge origin/CSRF 403s, engine foreign-origin rejection, hostile/oversized payloads, 24-launch storm, single-instance exit, real cursor click-through (macOS swift), SIGTERM cleanup and SIGKILL parent watchdog (28 checks). Ports 4323/4319 must be free first.
- **Native real-desktop live proof (macOS)** — With the release app built and ports 4323/4319 free, run `python3 scripts/verify-native-live.py` (`FORMA_LIVE_SHOTS=<dir>` for report/telemetry/snapshots, `FORMA_LIVE_SNAPSHOTS=1` for transparent-webview PNG captures; keep unset for unperturbed, gated frame metrics — snapshot mode records timing as informational because WKWebView capture itself costs ~40-60 ms). The harness launches the real binary with `FORMA_NO_FOCUS=1` (Accessory policy + `orderFrontRegardless`; never steals Forma focus/Space), posts real CoreGraphics mouse/keyboard events at CSS→screen coordinates, and gates 56 checks clean / 65 with snapshots: the app-snapshot twin-flame burn (the real main window image is the burning paper, 9 snapshots incl. mid-burn `burn`), reveal/idle frames, real dock open/hover/close frames, click-through off-hit, orb→chat, `+` attach menu, sample brief source chip, live OpenUI notebook draw frames, and universal **real macOS window linking**: it opens a real TextEdit document (never a simulated Forma window — `simulatedWindowsOpened == 0`), waits for the stable OS rect via `real_windows` (CoreGraphics), drags Trait onto it with real OS input, moves the pointer OFF the top surface after the « Lâcher pour relier » hint before releasing and still asserts the link (`drop_links_after_release_off_surface`), checks the liquid SVG wraps the exact OS rect (`deltaPx <= 8`) with a visible warm rim (`liquidReal.ts`), reads the real document through Accessibility (`real_window_read`, blocks contain the synthetic note text), asks a question in the linked dock and checks the repère card, then clicks dock → « Masquer » and waits for the real return to the app (`visible:false`, `appVisible:true`, latency ≤ 1.5 s). Cleanup closes only spawned TextEdit PIDs, restores the previous frontmost app and frees ports. Raw stats land in `report.json` and `diag.jsonl`.
- **Map reference data** — Use `node scripts/build-reference-map.mjs <places> <boundaries>` only with the two pinned public files in `public/geography/SOURCE.txt`; run `src/geography/publicAtlas.test.ts`. No user labels or private GeoJSON leave the browser for lookup.
- **File Line-Cap Hygiene Audit:** `python3 scripts/check-hygiene.py`

---

## 6. Auto-Maintenance (`AGENTS.md` & `MEMORY.md`)

1. Read `MEMORY.md` at session start; update it after every significant ADR, gotcha, or stack change.
2. Keep `MEMORY.md` concise (`< 180` lines). Never duplicate `git log`.
3. Update `AGENTS.md` whenever skills, scripts, or verification gates change.
4. Never store secrets, tokens, or personal information in any tracked file.
