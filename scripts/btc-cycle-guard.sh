#!/usr/bin/env bash
set -euo pipefail

# Burn The Chat autonomous cycle guard: anti-overlap lock, disk/RAM check, safe cleanup
# Usage: bash scripts/btc-cycle-guard.sh [--acquire [run-id] | --release | --status | --clean]

LOCK_FILE="/tmp/burn-the-chat-cycle.lock"
MIN_FREE_KB=$((8 * 1024 * 1024)) # 8 GiB minimum free disk
MAX_AGE_SEC=2100                 # 35 minutes stale lock expiry (prevents overlap across 20m ticks)
MODE="${1:---status}"
RUN_ID="${2:-cycle-$(date +%s)-$$}"

free_disk_kb() {
  df -k / | awk 'NR==2 {print $4}'
}

swap_used_mb() {
  sysctl vm.swapusage 2>/dev/null | sed -E 's/.*used = ([0-9]+)\..*/\1/' || echo 0
}

check_lock_active() {
  if [[ ! -f "$LOCK_FILE" ]]; then
    return 1
  fi
  local ts now age
  ts="$(awk -F= '/^TS=/{print $2}' "$LOCK_FILE" 2>/dev/null || echo 0)"
  now="$(date +%s)"
  age=$((now - ts))
  if [[ "$ts" -gt 0 ]] && [[ $age -lt $MAX_AGE_SEC ]]; then
    return 0
  fi
  rm -f "$LOCK_FILE"
  return 1
}

clean_own_temp() {
  pkill -f "/tmp/btc-bench-" 2>/dev/null || true
  pkill -f "btc-verify-vite" 2>/dev/null || true
  rm -rf /tmp/btc-bench-* /tmp/btc-worker-* 2>/dev/null || true
}

case "$MODE" in
  --acquire)
    if check_lock_active; then
      echo "LOCK_BUSY: $(tr '\n' ' ' < "$LOCK_FILE")"
      exit 2
    fi
    FREE_KB="$(free_disk_kb)"
    if [[ "$FREE_KB" -lt "$MIN_FREE_KB" ]]; then
      echo "DISK_LOW: $((FREE_KB / 1024 / 1024))GiB free (< 8GiB)"
      exit 3
    fi
    SWAP_MB="$(swap_used_mb)"
    (
      set -C
      printf "RUN_ID=%s\nTS=%s\nDATE=%s\n" "$RUN_ID" "$(date +%s)" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >"$LOCK_FILE"
    ) 2>/dev/null || { echo "LOCK_RACE"; exit 2; }
    echo "LOCK_ACQUIRED run_id=${RUN_ID} disk_free_gb=$((FREE_KB / 1024 / 1024)) swap_used_mb=${SWAP_MB}"
    ;;
  --release)
    clean_own_temp
    rm -f "$LOCK_FILE"
    echo "LOCK_RELEASED"
    ;;
  --clean)
    clean_own_temp
    echo "CLEANED_BTC_TEMP"
    ;;
  --status)
    FREE_KB="$(free_disk_kb)"
    SWAP_MB="$(swap_used_mb)"
    if check_lock_active; then
      echo "STATUS=ACTIVE $(tr '\n' ' ' < "$LOCK_FILE") disk_free_gb=$((FREE_KB / 1024 / 1024)) swap_used_mb=${SWAP_MB}"
    else
      echo "STATUS=IDLE disk_free_gb=$((FREE_KB / 1024 / 1024)) swap_used_mb=${SWAP_MB}"
    fi
    ;;
  *)
    echo "Unknown mode: $MODE" >&2
    exit 1
    ;;
esac
