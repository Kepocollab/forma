# Forma — Living OpenUI Workspace

> **Burn The Chat · Track 02 Application (Slow Burn)**  
> *Stop reading walls of chat text. Every prompt streams a live, directly manipulable OpenUI workspace you can open again tomorrow.*

## Why Forma?

Most AI tools answer everyday planning and decision questions with 400-word walls of text. **Forma** replaces chat bubbles with real streaming **OpenUI Lang 1.0** (`@openuidev/react-lang` + `@openuidev/lang-core`) backed by a zero-dependency **Rust SSE engine** (`engine-rs/`) and a standalone instant fallback:

- **Six Everyday Living Instruments (Zero API Key Needed):** Savings & Runway Simulator, Laptop & Gear Decision Matrix, Weekly Deep-Work Sprint Planner, Trip & Travel Budget Planner, Rent vs Buy Home Simulator, and Recurring Burn & Subscription Audit.
- **Smart Free-Prompt Adaptation:** Type your own amounts, currency, horizon, or destination (e.g. `"10-day Japan trip for 2, €4500"` or `"Save $8,500 at 30% for 48 months"`) — Forma adapts the live sliders, curves, and targets immediately.
- **True Slow Burn Continuity:** Edit any slider figure inline by clicking its value, add your own option (`+ Add option`) in the decision matrix, add or rename tasks and milestones, duplicate and rename workspace branches, compare two saved workspaces side-by-side, and export clean Markdown (`.md`) or `.openui` snapshots. Everything persists across tab switches and page reloads.
- **Meaningful Tactile Motion:** Dragging criterion weights FLIP-reorders candidates in real time while a live finalist breakdown updates beside them; clicking in-place actions (`mergeStatements`) spotlights only the modified OpenUI blocks and lines inside the `</>` inspector.
- **1-Click Live AI Mode (OpenUI Gateway or BYOK):** Click **Live** in the top bar to connect an OpenUI Gateway (`THESYS_API_KEY`) or OpenAI-compatible key strictly in session RAM (never written to disk or `localStorage`) and stream any custom OpenUI interface.

## 10-Second Quickstart (One Command)

```bash
npm install && npm start
```

`npm start` launches the zero-crate Rust SSE engine (`127.0.0.1:4319`, ~2 MB RAM) and the Vite + React + OpenUI frontend together in one terminal. If `cargo` is not installed, it starts seamlessly in standalone Instant OpenUI mode.

## 1-Click Static Web Deployment

Forma's production bundle (`npm run build` -> `dist/`) runs 100% standalone with zero backend required (`vercel.json` included) for instant judge previews.

## Architecture

| Layer | Path | Role |
| :--- | :--- | :--- |
| **Rust SSE & Persistence Engine** | `engine-rs/` | Zero-crate `std` Rust HTTP/1.1 + SSE server, atomic workspace store, parameter parser, and RAM-only `/api/live` proxy |
| **OpenUI Component Library** | `src/openui/` | 23 `defineComponent` blocks (including FLIP `WeightedMatrix`, dynamic `ProjectionChart`, `BudgetSplit`, `TimelineBoard`), 7 `@Functions`, 2 `@Actions` |
| **Streaming, Diff & Export Engine** | `src/engine/` | SSE parser, `mergeStatements` diffing, EN/FR prompt parameter extraction, chained `$state` derivation, Markdown/`.openui` export |
| **Apple Editorial Cockpit Shell** | `src/components/`, `src/styles/` | Light + Dark WCAG AA semantic tokens, zero-overlap docked command bar, `Compare` & `Connect Live` modals, `</>` OpenUI Inspector |

## Verification

```bash
cargo test --manifest-path engine-rs/Cargo.toml
npm run typecheck
npm test
npm run build
npm run hygiene
```
