# Forma — The Living Decision Studio

> **Burn The Chat · Track 02 Application (Slow Burn)**
> *Stop reading walls of chat text. Every prompt streams a live, directly manipulable OpenUI workspace you can return to tomorrow.*

## Why everyday decisions break chatbots

A rent-versus-buy call, a laptop shortlist, a sabbatical budget: each is a small
system of trade-offs you revisit over days — tweak one number, sleep on it,
compare two versions, then decide. A chatbot answers with a paragraph you must
re-read, re-calculate, and re-type. Forma answers with the tool itself.

Every prompt streams real **OpenUI Lang 1.0** (`@openuidev/react-lang` +
`@openuidev/lang-core`) through `<Renderer />`: sliders recalculate curves and
verdicts in place, matrices re-rank as you drag, and chained screens inherit
your live numbers — no retyping, no dead text. It is built to be reopened
tomorrow, not just read today.

## 10-Second Judge Quickstart

```bash
npm install && npm start
```

One command starts the Rust SSE engine (`127.0.0.1:4319`, ~2 MB RAM) and the
Vite + React frontend together. If `cargo` is absent, the launcher falls back
transparently to Instant OpenUI mode — real token-by-token streaming, zero keys.

**The 10-second tour**

1. **Drag.** Open *Rent vs Buy Home Simulator* and move Monthly rent
   ($2,400 → $3,400): the emerald Break-even marker glides from Yr 6.2 to Yr 4.3.
2. **Fork & compare.** Duplicate as `(Plan B)`, tweak a rate, click **Compare**
   for the net delta, then **Lock** the decision and reload the page — everything
   survives intact.
3. **Go live.** Open the `</>` Inspector to watch OpenUI Lang and in-place
   patches, or click **Live** to connect an OpenUI Gateway / BYOK key.

## Six flagship decisions, plus chained screens

- **Savings & Runway Simulator** — income, rate, and horizon sliders drive the
  projection curve, metric tiles, and stress-test patches.
- **Rent vs Buy Home Simulator** — crossing cost curves with a sliding GPU
  Break-even marker (and an explicit “No break-even in horizon” state).
- **Laptop & Gear Decision Matrix** — criterion weights FLIP-reorder candidates
  live while a spotlight names the current leader; add your own with `+ Add option`.
- **Weekly Deep-Work Sprint Planner** — a filterable timeline board for phases
  and milestones you can rename inline.
- **Trip & Travel Budget Planner** — destination, days, and budget become a
  live allocation you can rescale by dragging one number.
- **Recurring Burn & Subscription Audit** — monthly burn, waste flags, and
  savings projections in one scannable surface.

Two chained `@ToAssistant` screens extend any workspace without retyping:
**Allocation Breakdown** (inherits live `$state`, e.g. `$2,080/mo`) and
**Finalist Checklist**. Six in-place `mergeStatements` patches (stress tests,
rate shifts, breakdowns) rewrite only the affected blocks, highlighted in the
inspector — never a full re-render.

## Honest persistence & portability

- **Local `npm start`:** workspaces persist atomically on disk through the
  zero-crate Rust engine (`engine-rs/`, ~2 MB RAM), mirrored in `localStorage`.
  Sliders, tabs, verdicts, and locked badges survive a full browser reload.
- **Static web deployments (e.g. Vercel):** persistence lives in-browser via
  `localStorage`, and every decision exports as a portable, Notion-ready
  Markdown Decision Brief (`.md`) plus a lossless `.openui` snapshot that
  re-imports with full parser validation — your work is never trapped.

## Live AI & 1-click Vercel deployment

Click **Live** to stream free-form prompts through a real LLM into validated
OpenUI Lang. `vercel.json` plus the stateless proxy `api/live.ts` deploy in one
click with zero CORS: set an optional server `THESYS_API_KEY` / `OPENAI_API_KEY`,
or pass an ephemeral BYOK key per request. BYOK keys live only in session RAM —
never logged, never written to disk.

Verified live: **5/5** out-of-catalog prompts (startup vs Big Tech offer,
4-month sabbatical, EV lease vs buy, city relocation matrix, freelance pricing)
rendered with **0** parser errors, **0** unresolved, **0** orphaned references.

## Architecture

| Layer | Path | Role |
| :--- | :--- | :--- |
| **Rust SSE & persistence engine** | `engine-rs/` | Zero-external-crate `std` HTTP/1.1 + SSE server, atomic workspace store, RAM-only live proxy |
| **Stateless web proxy** | `api/live.ts` | Zero-CORS Vercel serverless relay for Gateway / BYOK streaming |
| **OpenUI component library** | `src/openui/` | **23** `defineComponent` blocks — `ProjectionChart` (sliding Break-even), FLIP `WeightedMatrix` (with live finalist spotlight, `MatrixCriterion`, `MatrixCandidate`), `BudgetSplit`/`BudgetSlice`, `TimelineBoard`/`TimelineItem`, `ChecklistBoard`/`CheckItem`, `ComparisonBoard`/`OptionRow`, `SliderControl`, `ChoiceBar`, `MetricStrip`/`MetricTile`, `SparkBar`, `ActionStrip`/`ActionButton`, `Surface`/`SurfaceHeader`/`SectionGrid`/`ControlPanel` |
| **OpenUI data layer** | `src/openui/` | **8** `@Functions` (`@FormatCurrency`, `@Percent`, `@MonthlyAmount`, `@CompoundTotal`, `@CompoundSeries`, `@LinearSeries`, `@OffsetSeries`, `@HoursPerDay`) and **2** `@Actions` (`@CopySummary`, `@PatchSurface`) |
| **Streaming & export engine** | `src/engine/` | SSE transport, `mergeStatements` patching, EN/FR prompt parsing, chained `$state` derivation, Markdown / `.openui` export & validated import |
| **Cockpit shell & design system** | `src/components/`, `src/styles/` | Light + dark WCAG AA semantic tokens, zero-overlap command bar, Compare / Connect Live modals, `</>` Inspector |

Verified locally: **62** Rust tests (0 external crates, ~2.2 MB RSS),
**176** Vitest tests, **128** source files all ≤ 300 lines.

## Verification

```bash
cargo test --manifest-path engine-rs/Cargo.toml
npm run typecheck
npm test
npm run build
npm run hygiene
```

---

*Decisions aren’t paragraphs. Open Forma tomorrow — your numbers are still waiting.*
