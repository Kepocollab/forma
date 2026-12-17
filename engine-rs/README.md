# forma-engine

Zero-dependency Rust streaming engine for Forma (Burn The Chat · Slow Burn).

It serves frozen OpenUI Lang 1.0 programs over SSE so the React `<Renderer />`
gets real line-by-line streaming with no API key. Rust `std` only: no crates,
no async runtime, no database. One thread per connection.

## Run

```bash
cargo run --manifest-path engine-rs/Cargo.toml
# forma-engine v0.1.0 listening on http://127.0.0.1:4319
```

Port override: `FORMA_RUST_PORT=4400 cargo run ...`.
The Vite dev server proxies `/api` to `http://127.0.0.1:4319` by default.

## Routes

| Method | Path | Response |
| :--- | :--- | :--- |
| `OPTIONS` | any | `204` + CORS headers |
| `GET` | `/api/health` | `{"ok":true,"engine":"forma-rust","version":"0.1.0","scenarios":6}` |
| `GET` | `/api/scenarios` | `[{id,title,prompt,tag}]` for the six main scenarios |
| `POST` | `/api/stream` | SSE: `meta`, one `line` per program line, `done` |
| `POST` | `/api/patch` | SSE: same framing for a `mergeStatements` delta |

`POST /api/stream` body: `{"scenarioId":"savings","prompt":"...","delayMs":18}`.
`POST /api/patch` body: `{"patchId":"savings-stress","delayMs":14}`.
An explicit `delayMs: 0` streams instantly; delays are clamped to `0..=40 ms`
and default to `18 ms` for programs and `14 ms` for patches.

SSE frames:

```
event: meta
data: {"scenarioId":"savings","title":"Savings & Runway Simulator","engine":"rust-sse","totalLines":30}

event: line
data: {"line":"root = Surface([header, metrics, grid, actions])"}

event: done
data: {"ok":true}
```

## Content

Screens (6): `savings`, `rent-vs-buy`, `laptop`, `sprint`, `travel`,
`subscriptions`, plus chained `allocation` and `laptop-checklist`. Patches (6):
`savings-stress`, `laptop-budget`, `sprint-protect`, `travel-cut`,
`rent-stress`, `sub-trim`.
Prompt-only requests are scored against keywords and fall back to `savings`.

The programs follow the real `src/openui/library.ts` contract:

- `root = Surface([...])` first, then `$state`, one statement per line.
- Positional arguments only, in schema key order.
- `OptionRow(id, name, price, score, highlight, tradeoff, tag?, onSelect?)`
  where `price` is formatted (`@FormatCurrency(...)`) and `highlight` is a
  short descriptor string, not a boolean.
- `ControlPanel(title, items)` and `SectionGrid("2" | "3", children)`.

Custom functions: `@FormatCurrency`, `@Percent`, `@CompoundTotal`,
`@MonthlyAmount`, `@HoursPerDay`.
Custom actions: `@CopySummary`, `@PatchSurface`.
Built-ins used: `@ToAssistant`, `@Set`, `@Reset`, `Action`.

## Verify

```bash
export PATH="$HOME/.cargo/bin:$PATH"
CARGO_BUILD_JOBS=1 cargo test --manifest-path engine-rs/Cargo.toml
python3 scripts/check-hygiene.py
```

The test suite checks every screen starts with `root = Surface(`, balances
parens/brackets outside strings, uses positional args only, has no orphaned
statements, resolves prompts/ids, formats SSE payloads as valid JSON, and keeps
patches delta-sized.
