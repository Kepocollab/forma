# Forma — Living OpenUI Workspace

> **Burn The Chat · Track 02 Application (Slow Burn)**  
> *Stop reading walls of chat text. Every prompt streams a live, directly manipulable OpenUI interface.*

## Why Forma?

Most AI tools dump 500-word walls of text when you just want to **simulate a budget, compare options, or plan your week**.

**Forma** replaces chat bubbles with real streaming **OpenUI Lang 1.0** (`@openuidev/react-lang` + `@openuidev/lang-core`) powered by a zero-dependency **Rust SSE streaming engine** (`engine-rs/`):

- **Real Progressive OpenUI Streaming:** Every surface streams line-by-line via Server-Sent Events into `@openuidev/react-lang`'s `<Renderer />` with forward references so layout appears immediately.
- **0 ms Direct Manipulation:** Drag sliders (`$income`, `$rate`, `$months`), switch modes (`ChoiceBar`), pick comparison finalists (`ComparisonBoard`), and check off milestones (`ChecklistBoard`) — custom `@Functions` (`@CompoundTotal`, `@FormatCurrency`, `@Percent`, `@MonthlyAmount`, `@HoursPerDay`) recalculate instantly in the browser.
- **Click-Through Chaining & In-Place Patching:** Click an action to chain directly into the next OpenUI screen (`@ToAssistant`) or patch the living surface in place (`@PatchSurface` + `mergeStatements`) without retyping a word.
- **Live OpenUI Inspector (`</>`):** Inspect the real streaming OpenUI Lang code, parser status (`0 errors`), time-to-first-component (`TTFC`), and token savings vs equivalent JSON (~65%).

## 10-Second Quickstart (Zero API Key Needed)

```bash
# 1. Install frontend dependencies
npm install

# 2. Start the zero-dependency Rust SSE engine (compiles in ~1s, ~3 MB RAM)
cargo run --manifest-path engine-rs/Cargo.toml

# 3. In a second terminal, launch the Vite + React + OpenUI frontend
npm run dev
```

*(Need an even faster 1-command preview? `npm run dev` also runs standalone with instant local OpenUI Lang streaming fallback if the Rust binary is not started.)*

## Architecture

| Layer | Path | Role |
| :--- | :--- | :--- |
| **Rust SSE Engine** | `engine-rs/` | Zero-crate std Rust HTTP/1.1 + SSE server (`127.0.0.1:4319`, `< 1 ms` routing, `~3 MB` RAM) |
| **OpenUI Component Library** | `src/openui/` | 15 `defineComponent` blocks, 5 pure `@Functions`, 2 custom `@Actions`, `formaLibrary` |
| **Streaming & Patch Client** | `src/engine/` | Real SSE parser, `mergeStatements` in-place patcher, OpenUI parser test suite |
| **Apple Editorial Shell** | `src/components/`, `src/styles/` | Light + Dark WCAG AA semantic tokens, calm GPU-only streaming motion, OpenUI Inspector |

## Verification

```bash
cargo test --manifest-path engine-rs/Cargo.toml
npm run typecheck
npm test
npm run build
npm run hygiene
```
