#!/usr/bin/env bash
# Prepare a clean public orphan branch locally (single initial commit).
# Safe by default: with no argument, or with --dry-run, this script only
# prints the commands it would run and never modifies git state.
# Nothing in this script publishes to any remote.
set -euo pipefail

MODE="${1:-dry-run}"
if [ "${2:-}" != "" ]; then
  echo "Usage: bash scripts/prepare-public-branch.sh [--dry-run | --apply]" >&2
  exit 2
fi
case "$MODE" in
  --dry-run | dry-run) MODE="dry-run" ;;
  --apply) MODE="apply" ;;
  -h | --help)
    echo "Usage: bash scripts/prepare-public-branch.sh [--dry-run | --apply]"
    echo "  (default) --dry-run  Print the commands, change nothing."
    echo "            --apply    Create local branch public-main as one clean commit."
    exit 0
    ;;
  *)
    echo "Unknown argument: $MODE (expected --dry-run or --apply)" >&2
    exit 2
    ;;
esac

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

COMMIT_MSG="feat: Forma — The Living Decision Studio (Burn The Chat · Slow Burn)"

if [ "$MODE" = "dry-run" ]; then
  echo "[dry-run] No git state will be modified. With --apply, this script would run:"
  echo "  1. Verify a clean working tree:        git status --porcelain"
  echo "  2. Run the hygiene & privacy scanner:  python3 scripts/check-hygiene.py"
  echo "  3. Create the orphan branch:           git checkout --orphan public-main"
  echo "  4. Stage the full tree:                git add -A"
  echo "  5. Make one clean initial commit:      git commit -m \"$COMMIT_MSG\""
  echo "  6. Verify 0 personal-path traces in history: git log -p -- . ':(exclude)scripts/prepare-public-branch.sh' ':(exclude)scripts/check-hygiene.py' | grep -Ec '/Users/[A-Za-z0-9._-]+/'"
  echo "[dry-run] Nothing was published to any remote."
  exit 0
fi

# --- --apply: verify first, then create the local orphan branch -----------
if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "Error: not inside a git working tree." >&2
  exit 1
fi
if [ -n "$(git status --porcelain)" ]; then
  echo "Error: working tree is not clean. Commit or stash your changes first." >&2
  git status --short >&2
  exit 1
fi
if git show-ref --verify --quiet "refs/heads/public-main"; then
  echo "Error: branch 'public-main' already exists. Delete it first if intended." >&2
  exit 1
fi

ORIG_BRANCH="$(git branch --show-current)"
python3 scripts/check-hygiene.py
git checkout --orphan public-main
git add -A
git commit -m "feat: Forma — The Living Decision Studio (Burn The Chat · Slow Burn)"

TRACE_COUNT="$(git log -p -- . ':(exclude)scripts/prepare-public-branch.sh' ':(exclude)scripts/check-hygiene.py' | grep -Ec '/Users/[A-Za-z0-9._-]+/' || true)"
if [ "$TRACE_COUNT" != "0" ]; then
  echo "Error: found $TRACE_COUNT local-path trace(s) in git history. Aborting." >&2
  exit 1
fi

echo "Done: local branch 'public-main' holds one clean initial commit."
echo "Verified: 0 personal-path traces across git history."
echo "Nothing was published to any remote — review locally, then switch back with:"
echo "  git checkout ${ORIG_BRANCH:-<your previous branch>}"
