---
name: opencode-worker-orchestration
description: Protocol for Neon X-High to delegate parallel work to DeepSeek V4.1 Flash 1017 (#max) workers via OpenCode CLI on strictly disjoint file zones, review diffs, and run >=99/100 blind verification.
---

# Neon X-High + OpenCode DeepSeek Worker Orchestration

## Model & Invocation Standard

- **Primary Worker Model:** `opencode-go/deepseek-v4.1-flash#max` (DeepSeek V4.1 Flash 1017, `reasoningEffort: "max"`).
- **Fallback on Quota/Rate-Limit:** `opencode/deepseek-v4.1-flash-free#max`.
- **Command:** `bash scripts/opencode-worker.sh <worker-id> <prompt-file>`
- **Flags Enforced by Wrapper:** `--auto` (visible live in OpenCode sidebar), `OPENCODE_DISABLE_SHARE=1`, explicit project `cwd`.

## Parallel Execution Protocol (2–4 Disjoint Workers)

1. **Decompose Cleanly:** Partition every cycle into 2–4 strictly non-overlapping write scopes (e.g., Worker A: `src/openui/components/*`, Worker B: `src/engine/*`, Worker C: `src/styles/*` or research report in `.btc-artifacts/research.md`). Two workers NEVER touch the same file.
2. **Self-Contained Briefs (With Human Design Vetoes):** Give each worker:
   - (a) exact goal and acceptance criteria,
   - (b) exact allowed files to create/edit and forbidden files,
   - (c) `DESIGN.md`, `<= 300`-line cap, strict TypeScript, and **verbatim 8 Human Design Vetoes** from `.agents/rules/human-design-veto.md` + key rules from `.agents/skills/burn-the-chat-design/SKILL.md` (mandatory whenever touching UI, OpenUI components, or scenarios — OpenCode CLI workers do NOT read global Antigravity skills),
   - (d) contract sync rules (Rust `engine-rs/src/scenarios/` and TS `src/engine/programs/` stay 100% aligned; run `node scripts/sync-openui-prompts.mjs` whenever `formaLibrary` changes), and
   - (e) exact factual report format.
3. **Orchestrator Review & Assembly:** Inspect every modified file (`git diff --stat`, line counts, `tsc --noEmit`, `vitest run`, `npm run hygiene`). Never accept sloppy output blindly; issue targeted fixes or re-run a clean worker.
4. **Final Review Gate (never delegate judging to DeepSeek workers):** The final reviewer, without a required reviewer model, inspects the live verification report, real Light & Dark screenshots across **`1440×900`, `1280×800` (MacBook 14"), and `420×844`**, OpenUI parser results, and all **8 blocking vetoes in `.agents/rules/human-design-veto.md`** with zero complacency:
   - **Hard Veto Check FIRST:** If ANY veto fails (floating occlusion, dead column void, duplicate buttons, TopBar bloat/gimmicks, disconnected controls, lost user edits on reload, Rust/TS drift, or static/sloppy motion), the lot is an **automatic FAIL** (`<= 11/15`, `<= 85/100`) and MUST NOT merge.
   - Official Burn The Chat simulation: Usefulness `/5` + Interface Fit `/5` + Polish & Direct Manipulation `/5` (`/15`).
   - Craft Score A (Wow, OpenUI Originality & Differentiation): MUST be **>= 95/100**.
   - Craft Score B (Reliability, Animations, Fluidity & Measured Speed): MUST be **>= 95/100**, with **0 critical/major defects**.
5. **Teardown:** Confirm zero leftover worker or browser processes before closing the cycle.
