#!/usr/bin/env bash
set -euo pipefail

# OpenCode worker launcher for DeepSeek V4.1 Flash 1017 at maximum reasoning
# Usage: bash scripts/opencode-worker.sh <worker-name> <prompt-file> [output-log]

WORKER_NAME="${1:?worker-name required}"
PROMPT_FILE="${2:?prompt-file required}"
OUT_LOG="${3:-}"
CLI="/Applications/OpenCode.app/Contents/Resources/opencode-cli"
PRIMARY_MODEL="${OPENCODE_WORKER_MODEL:-opencode-go/deepseek-v4.1-flash-fast#max}"
FALLBACK_MODEL="${OPENCODE_WORKER_FALLBACK:-opencode/deepseek-v4.1-flash-free#max}"

if [[ ! -x "$CLI" ]]; then
  echo "ERROR: OpenCode CLI not found at $CLI" >&2
  exit 1
fi
if [[ ! -f "$PROMPT_FILE" ]]; then
  echo "ERROR: Prompt file not found: $PROMPT_FILE" >&2
  exit 1
fi

PROMPT_TEXT="$(cat "$PROMPT_FILE")"

run_with_model() {
  local model="$1"
  OPENCODE_DISABLE_SHARE=1 "$CLI" run \
    --auto \
    -m "$model" \
    --title "btc-${WORKER_NAME}" \
    "$PROMPT_TEXT"
}

TMP_OUT="$(mktemp "/tmp/btc-worker-${WORKER_NAME}.XXXXXX")"
cleanup() { rm -f "$TMP_OUT"; }
trap cleanup EXIT

set +e
run_with_model "$PRIMARY_MODEL" >"$TMP_OUT" 2>&1
RC=$?
set -e

if [[ $RC -ne 0 ]]; then
  if grep -qiE "quota|rate|429|limit|credit|unavailable|timeout" "$TMP_OUT"; then
    echo "[opencode-worker:${WORKER_NAME}] Primary failed (rc=$RC), retrying with fallback $FALLBACK_MODEL..." >&2
    set +e
    run_with_model "$FALLBACK_MODEL" >"$TMP_OUT" 2>&1
    RC=$?
    set -e
  fi
fi

if [[ -n "$OUT_LOG" ]]; then
  mkdir -p "$(dirname "$OUT_LOG")"
  cp "$TMP_OUT" "$OUT_LOG"
fi

cat "$TMP_OUT"
exit $RC
