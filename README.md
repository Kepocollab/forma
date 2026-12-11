# Forma — The Living Decision Studio

> **Live Demo:** [Try Forma live](https://forma-tau-ten.vercel.app/) *(instant 0-key start + 1-click free Live OpenUI Gateway)*

## Decisions are not paragraphs

A rent-versus-buy call, a laptop shortlist, a sabbatical budget: each is a
small system of trade-offs you revisit over several days. You change one
number, sleep on it, compare two versions, then decide. A chatbot answers
with a paragraph you must re-read, re-calculate, and re-type. Forma answers
with the tool itself.

Every prompt streams real OpenUI Lang through
`@openuidev/react-lang` + `@openuidev/lang-core` into a validated
`<Renderer />` surface. Sliders recalculate curves in place, matrices
re-rank as you drag, and chained screens inherit your live numbers — no
retyping, no dead text. A decision made on Monday still makes sense on
Friday, because the workspace you left is the workspace you reopen.

## Two ways to run Forma

- **Instant** — six flagship studios stream token-by-token in the browser
  with zero key required, plus a universal `A vs B vs C` / `N-week` parser
  that turns any free-form comparison or multi-week plan into a live
  workspace on the spot.
- **Live** — one click connects the free OpenUI Gateway
  (`google/gemini-4-neon-free`) with streaming Autofix, or your own
  bring-your-own-key (BYOK) provider. Live prompts return validated OpenUI
  Lang that renders through the exact same library as Instant mode.

## Try locally in 1 command

```bash
npm install && npm start
```

This starts the zero-crate Rust SSE engine and the Vite frontend together.
If `cargo` is absent, the launcher falls back transparently to browser
Instant mode — full streaming, zero setup, zero keys.

## Key capabilities

- **Liquid Glass v4 Command Capsule** — `⌘K` to ask, draggable anywhere,
  with a detachable send orb that floats free of the dock.
- **Live Break-even curves** — rent-vs-buy cost curves cross in view, and
  the GPU `Break-even` marker glides as you drag rent, price, or rate.
- **GPU FLIP `WeightedMatrix`** — criterion weights re-rank candidates with
  fluid layout animation, a leader spotlight, and a 3-axis radar comparing
  the front-runners.
- **Reactive controls** — `DataTable` + `ToggleSwitch` + `SelectControl`
  bind to shared `$variables`, so every read of the same value updates live.
- **Undo / Redo** — instant `⌘Z` / `⌘⇧Z` across slider drags, edits, and
  patches, with persisted Decision Notes attached to each workspace.
- **Surgical A/B `Compare`** — duplicate a plan, tweak one assumption, and
  see only what changed, side by side.
- **Portable by design** — export a Markdown *Decision Brief*, a lossless
  `.openui` snapshot, or a serverless `#forma=...` share link. Imports are
  re-validated against the library schema before anything renders.
- **Two calm themes** — pure OLED `#000000` dark and Architectural White
  light, with WCAG AA contrast in both. Motion is GPU-only and respects
  reduced-motion preferences.

## Six flagship studios

- **Savings & Runway Simulator** — income, rate, and horizon sliders drive
  the projection curve, metric tiles, and stress-test patches.
- **Rent vs Buy Home Simulator** — crossing cost curves with a sliding
  `Break-even` marker and an explicit no-break-even state.
- **Laptop & Gear Decision Matrix** — a weighted matrix you can extend
  with your own options while the leader spotlight updates live.
- **Weekly Deep-Work Sprint Planner** — a timeline board for phases and
  milestones you can rename inline.
- **Trip & Travel Budget Planner** — destination, days, and budget become
  a live allocation you can rescale by dragging one number.
- **Recurring Burn & Subscription Audit** — monthly burn, waste flags, and
  projected savings in one scannable surface.

Chained follow-up screens inherit live state instead of starting over, and
surgical `mergeStatements` patches rewrite only the affected blocks —
highlighted in the built-in `</>` Inspector, never a full re-render.

## Deploy on Vercel in 3 steps

1. **Import** this repository in Vercel (framework auto-detected).
2. **Optionally add `THESYS_API_KEY`** — get a free key with
   `npx @openuidev/cli@latest generate-api-key` — for 0-friction public
   Live mode. The server key is protected by `api/live.ts` per-IP rate
   limiting (20 live runs per 10 minutes per IP); visitors can always
   bring their own key instead. BYOK keys live only in session memory:
   never logged, never written to disk.
3. **Deploy.** No build settings to tune; `vercel.json` routes the SPA and
   the stateless proxy, and Instant mode needs no keys at all.

## Architecture

| Layer | Path | Role |
| :--- | :--- | :--- |
| OpenUI library | `src/openui/library.ts` | **27 components** — `Surface`, `MetricStrip`, `ProjectionChart`, `WeightedMatrix`, `ComparisonBoard`, `BudgetSplit`, `TimelineBoard`, `ChecklistBoard`, `DataTable`, `ToggleSwitch`, `SelectControl`, and more |
| OpenUI data layer | `src/openui/` | **8 `@Functions`** (`@FormatCurrency`, `@Percent`, `@CompoundSeries`, `@LinearSeries`, `@OffsetSeries`, …) and **2 `@Actions`** (`@CopySummary`, `@PatchSurface`) |
| Local engine | `engine-rs/` | Zero-crate Rust SSE server with atomic on-disk workspace persistence |
| Web proxy | `api/live.ts` | Stateless Vercel serverless proxy using Web Standard `Request`/`Response`, per-IP rate limiting on the server key, Gateway Autofix upstream |
| Streaming engine | `src/engine/` | SSE transport, `mergeStatements` patching, Instant parsers, Markdown / `.openui` export and validated import |
| Shell & design | `src/components/`, `src/styles/` | Command Capsule, Inspector, Compare, themes, and GPU-only motion |

## Verification

```bash
npm run typecheck
npm test
npm run build
npm run hygiene
```

---

*Decisions aren't paragraphs. Open Forma tomorrow — your numbers are
still waiting.*
