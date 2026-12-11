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
2. **Self-Contained Briefs:** Give each worker: (a) exact goal, (b) exact allowed files to create/edit and forbidden files, (c) `DESIGN.md` / `<= 300`-line / TypeScript strict rules, and (d) exact factual report format.
3. **Orchestrator Review & Assembly:** Inspect every modified file (`git diff --stat`, line counts, `tsc --noEmit`, `vitest run`). Never accept sloppy output blindly; issue targeted fixes or re-run a clean worker.
4. **Final Judge Gate (Neon X-High ONLY — NEVER delegate judging to DeepSeek):** Neon X-High personally inspects the live verification report, real Light & Dark screenshots, OpenUI parser results, and Burn The Chat criteria with zero complacency:
   - Official Burn The Chat simulation: Usefulness `/5` + Interface Fit `/5` + Polish & Direct Manipulation `/5` (`/15`).
   - Craft Score A (Wow, OpenUI Originality & Differentiation): MUST be **>= 95/100**.
   - Craft Score B (Reliability, Animations, Fluidity & Measured Speed): MUST be **>= 95/100**, with **0 critical/major defects**.
5. **Teardown:** Confirm zero leftover worker or browser processes before closing the cycle.
