# TRAIT

[Open TRAIT](https://forma-tau-ten.vercel.app/)  
[Download Mac & Windows installers (v1.0.2)](https://github.com/Kepocollab/forma/releases)

*First launch:* installers are unsigned — on macOS, allow in *Privacy & Security* (or right-click → **Open**); on Windows, choose **More info → Run anyway** in SmartScreen.

TRAIT turns questions, files, and everyday work into directly manipulable live interfaces drawn by **Trait**, powered by real streaming OpenUI (`@openuidev/react-lang` + `@openuidev/lang-core`).

Instead of scrolling through walls of chat text, you get tactile objects right on the workspace or floating over your real desktop: timers, budgets, checklists, notebooks, comparison matrices, Git/GitHub tools, Workspace trays, System diagnostics, and live web signals.

## 10-Second Judge Walkthrough

- Open [forma-tau-ten.vercel.app](https://forma-tau-ten.vercel.app/) with **zero keys** (no sign-up; local tools work immediately).
- Ask a live prompt or open a notebook/drawn tool to watch `@openuidev/react-lang` stream a tactile interface right onto the canvas.
- Open **Settings → OpenUI code** (directly below **AI provider**) or click `</>` on any live surface to verify live **OpenUI Lang 1.0**, the 61-component `formaLibrary`, zero parser errors, and real-time reactive `$state`.
- Try **Monid** live YouTube/X signals, or bookmark/auto-save and reopen any workspace from **Saved / Recent**.

## What's inside

- **61 OpenUI components** across **15 groups** (`src/openui/library.ts`) rendered through `<Renderer />` from validated OpenUI Lang 1.0 streams:
  - **Temps:** `KitchenTimer`, `MorningRoutine`, `LeaveWhen`, `SleepCycles`, `CountdownBlock`
  - **Argent:** `WeeklyEnvelopes`, `BillSplit`, `SubDial`, `SavingsJar`, `UnitPriceScale`
  - **Maison:** `ShoppingList`, `WeeklyMenu`, `RecipeCard`, `ChoreWheel`, `LoanTags`
  - **Vivant:** `PillBox`, `WaterGlass`, `HabitGrid`, `PlantWatering`, `FridgeMagnets`
  - **Git & GitHub (read-only):** `GitCommitBox`, `GitTimeMachine`, `GitBranchSwitch`, `GitSyncBridge`, `GitConflictArbiter`, `GitHubPrGate`, `GitHubDiffLens`, `GitHubIssuesBoard`, `GitHubCiBench`, `GitHubRepoShelf`
  - **Workspace:** `GmailStack`, `DriveTray`, `CalendarPlanner`
  - **Monid (live signals):** `MonidTrendPulse`, `MonidReviewGauge`, `MonidSignalSheet`
  - **System:** `SystemMonitor`, `DiskMap`
  - **Core & Primitives:** `Surface`, `SurfaceHeader`, `MetricStrip`/`MetricTile`, `BudgetSplit`/`BudgetSlice`, `WeightedMatrix` (+ `MatrixCriterion`, `MatrixCandidate`), `ToggleSwitch`, `SliderControl`, `ChoiceBar`, `ChecklistBoard`/`CheckItem`, `DataTable`/`TableRow`, `TimelineBoard`/`TimelineItem`, `NotebookBoard`, `LogStream`, and 3 quiet status cards (`OutilClarify`, `OutilPluginPrompt`, `OutilFallback`).
- **Saved (`Saved` / `Recent`):** Bookmark or right-click any drawn tool or note to save its snapshot (reopened edits auto-save) and reopen it from **Saved** or **Recent** on Home or Desktop.
- **Universal window linking:** Drag Trait onto a simulated window or any real macOS (CoreGraphics/Accessibility) or Windows (Win32, 60 Hz tracking) app window behind the overlay to inspect its visible content, place repère pins, and ask focused questions without leaving your context.

## Where data goes

- **Local by default:** Interactive tools run locally in your browser without an API key. Optional AI features go through the local loopback engine (`engine-rs`) or stateless Vercel proxy (`api/`).
- **Secrets stay server-side:** Optional credentials (`THESYS_API_KEY`, `OPENAI_API_KEY`, `MONID_API_KEY`, GitHub/Google OAuth) are read from process env or an untracked `.env` file and never shipped in client bundles.
- **Personal files & state:** Attached documents (PDF, CSV, XLSX, DOCX, ICS, images) are parsed locally in the browser with strict size/type guards. Saved workspaces and creations stay in browser storage.
- **Read-only integrations:** Local Git and GitHub bridges are read-only and redact `.env` / secret-like files.

## Run locally

Use Node.js 22+ with npm. Rust/Cargo is optional for browser-only use and required for the local streaming engine and desktop app.

```sh
npm ci
npm start
```

Open the URL printed by Vite (normally `http://127.0.0.1:5178/`). With Cargo installed, `npm start` also runs the zero-crate Rust engine on loopback port `4319`.

For a quick static build check without Cargo:

```sh
npm run build
npm run preview -- --strictPort
```

For Vercel deployment, import the repository with the Vite preset. `vercel.json` configures routing for `api/live.ts`, `api/monid.ts`, `api/github.ts`, `api/google.ts`, and `api/images.ts` alongside `engine-rs/prompts/*.txt`.

## Try it on a real desktop (TRAIT Desktop)

TRAIT Desktop is a **Tauri v2** app for macOS and Windows (`src-tauri/`). It opens the same TRAIT window as the browser (`index.html`). Clicking **Test on Mac / Windows** switches to a transparent, click-through overlay (`overlay.html`) floating over your actual desktop where Trait, drawn OpenUI tools, and sandbox windows (Terminal, Explorer, Chrome) live; **Hide** returns smoothly to the app window.

```sh
npm ci
npm run desktop:dev
```

To build release installers locally (macOS `.app`/`.dmg`, Windows `.msi`/`.exe`):

```sh
npm run desktop:build
```

- `desktop:dev` and `desktop:build` compile the `forma-engine` sidecar via `scripts/desktop-sidecar.mjs`, copy it into `src-tauri/binaries/`, and run Tauri.
- On macOS, **Test on Mac / Windows** snapshots the real TRAIT window and burns it away with twin flames to reveal your desktop; **Hide** crossfades back via a tokenized handshake (`main_handoff` / `main_painted` / `return_revealed`).
- **Real macOS & Windows window linking:** On macOS, CoreGraphics lists on-screen windows (`real_windows`) and the Accessibility API reads visible text blocks (`real_window_read`) when Accessibility permission is granted in *System Settings → Privacy & Security → Accessibility* (without it, linking still works and honestly reports that content cannot be read). On Windows, Win32 FFI (`user32`/`dwmapi`) enumerates visible windows, reads child text (skipping password fields), and tracks window bounds natively at 60 Hz.
- **Local bridge & sidecar:** The native bridge listens on `127.0.0.1:4323` with CSRF/origin checks; the bundled `forma-engine` sidecar listens on `127.0.0.1:4319` and exits automatically if its parent dies.
- `.github/workflows/desktop.yml` builds macOS and Windows installers on manual runs and `v*` tags.

## Repository layout

| Path | Role |
| :--- | :--- |
| `src/openui/` | `@openuidev/react-lang` library (61 components), lazy chunks, prompt config |
| `src/components/` | Shell (`TopBar`, `HomeCanvas`), Trait companion, `creations/`, `context/`, `studio/` |
| `src/desktop/` | Desktop stage, `native/` overlay & hit-regions, `fx/` WebGL burn & shaders, `link/` window linking & repères, `terminal/` |
| `src/engine/` | Streaming transport, intent routers, Monid/Git/Workspace/image helpers, `mergeStatements` |
| `src/context/` | Local document extraction (PDF, CSV, XLSX, DOCX, ICS, images) and safety guards |
| `src/logs/` | Real activity & Git/GitHub log source adapters |
| `src/styles/` | Semantic light/dark tokens (`DESIGN.md`), GPU motion primitives, component styles |
| `engine-rs/` | Zero-crate Rust HTTP/SSE loopback engine & `prompts/*.txt` |
| `src-tauri/` | Tauri v2 desktop shell, click-through polling, macOS CoreGraphics/AX & Windows Win32 60 Hz linking, snapshots |
| `api/` | Stateless Vercel functions (`live`, `monid`, `github`, `google`, `images`, `rateLimit`) |
| `server/` | Local Chrome page extraction / WebSocket bridge & SSE helpers |
| `tests/` | Integration tests for reviewed/approved live routes and receipts |
| `scripts/` | Launchers, hygiene/perimeter guards, prompt sync, native verification harnesses |

## Verify

```sh
npm run typecheck
npm test
npm run build
npm run guard
cargo test --manifest-path engine-rs/Cargo.toml -j 1
```

Native desktop checks (with `npm run build` / `npm run desktop:build` and ports `4323`/`4319` free):

```sh
# Headless overlay UI gate (serve dist/ on 127.0.0.1:4179 first)
python3 scripts/verify-native.py http://127.0.0.1:4179
# Real release binary: origin/CSRF, payload, launch-storm, click-through & cleanup gate
python3 scripts/verify-native-host.py
# Real macOS desktop proof with OS input (non-intrusive FORMA_NO_FOCUS=1)
python3 scripts/verify-native-live.py
```

Set `FORMA_LIVE_SHOTS=<dir>` to save the live proof report and `diag.jsonl`; add `FORMA_LIVE_SNAPSHOTS=1` to capture transparent WKWebView PNG snapshots (frame timings are informational in snapshot mode and strictly gated in clean mode).
