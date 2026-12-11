---
name: code-hygiene
description: Enforces clean, modular, public-ready TypeScript/React code hygiene: <=300 lines per file, strict typing, zero secrets/personal data, zero dead code, and >=99/100 verification discipline.
---

# Code Hygiene & Modularity Discipline

## Mandatory Checks Before Any Commit

1. **Line Cap (`<= 300` lines):** Every `src/**/*.{ts,tsx,css}` file MUST stay strictly `<= 300` lines. Split state hooks, pure data/calculations, OpenUI component definitions, and visual sub-components into focused modules.
2. **Strict TypeScript:** Zero `any`, zero `@ts-ignore`, zero `@ts-expect-error` without documented reason, zero unused exports/imports/variables.
3. **Zero Personal Data & Zero Secrets:** Run `python3 scripts/check-hygiene.py` before every merge to confirm zero hardcoded API keys, zero `/Users/` paths in `src/`, zero private names, and zero files over 300 lines.
4. **Pure Domain Logic Separated from UI:** Keep OpenUI Lang builders, custom `@Functions`, parser helpers, and streaming transports pure and unit-tested under `src/**/*.test.ts`.
5. **Error Boundaries & Safe Streaming:** Wrap `<Renderer />` in a clean React error boundary and handle `onError` / `onParseResult` gracefully so malformed partial chunks never crash or blank the canvas.
6. **99/100 Gate:** Never merge "good enough" code. If any rough edge, layout shift, dead button, or warning exists, fix it before scoring.
