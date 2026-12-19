#!/usr/bin/env python3
"""Geometric visual veto gate for Forma.

Main removed the legacy live benchmark. This entry runs the Playwright gate in
scripts/visual_gate/: viewports, light/dark, reduced motion, rest and scrolled,
floating occlusion, overflow, CLS, native select, and console/HTTP checks.

Usage:
  python3 scripts/verify-live.py --visual
  FORMA_VERIFY_VISUAL=1 python3 scripts/verify-live.py
Env:
  FORMA_LIVE_URL       existing app URL; otherwise vite preview of dist/
  FORMA_VISUAL_SHOTS   screenshot and report directory
"""
from __future__ import annotations

import os
import sys

if __name__ == "__main__":
    if "--visual" in sys.argv or os.environ.get("FORMA_VERIFY_VISUAL") == "1" or len(sys.argv) == 1:
        from visual_gate.run import main as run_visual_gate

        sys.exit(run_visual_gate())
    print("This entry runs the geometric visual gate. Pass --visual or set FORMA_VERIFY_VISUAL=1.")
    sys.exit(2)
