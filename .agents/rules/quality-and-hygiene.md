---
trigger: always_on
---

# Permanent Engineering, Privacy & 99/100 Craft Gate

1. **Final Review & Minimum Bar (`>= 95/100`):** Review every modification via live browser tests and Light/Dark visual inspection. No reviewer model is required; the review is not delegated to DeepSeek workers. In addition, every lot must score **>= 95/100** on both dimensions (OpenUI Wow & Differentiation; Reliability, Motion & Speed) with 0 critical/major defects before merging to `contest/burn-the-chat`.
2. **Strict `<= 300` Lines Per Source File:** Every file under `src/**/*.{ts,tsx,css}` and `engine-rs/src/**/*.rs` must stay strictly `<= 300` lines (target `<= 250`). Split cohesive sub-modules proactively.
3. **Zero Personal Data & Zero Secrets:** Never write private local paths, personal names, API keys, tokens, or emails into tracked files. Keep `.env` strictly untracked; ship `.env.example` only.
4. **Real Streaming OpenUI Only:** Every generated interface must render via `@openuidev/react-lang` `<Renderer />` from valid OpenUI Lang 1.0 streams (`createParser` 0-error tests). Zero disguised walls of text.
5. **Calm Editorial Motion & Anti-Bloat:** Apply `DESIGN.md` semantic tokens (never hardcode `bg-white`/`#1D1D1F`), concentric radii, single contour, `tabular-nums`, GPU-only motion (`cubic-bezier(0.22, 0.61, 0.36, 1)`), zero AI slop/neon, full light + dark WCAG AA parity, and `prefers-reduced-motion`.
6. **8 GB Mac Discipline:** Run strictly one heavy build/test command at a time (`NODE_OPTIONS="--max-old-space-size=1024"`, `vitest run --maxWorkers=1`), and always clean up our own test servers, headless browsers, and lock files.
