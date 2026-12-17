#!/usr/bin/env python3
"""Forma chaos & button-spam QA suite (Piece 7).

Four isolated suites against a running Forma instance:
  1. Multi-viewport overflow & TopBar fit (320x844, 390x844, 1280x800, 1440x900).
  2. Home popovers + theme spam at 1280x800.
  3. Desktop mode, Creations folder open/close spam, GitCommitBox height stability,
     context-menu save toast (no "Ouvrir" action) and saved-creation reopen.
  4. Dark linked-window chaos: deterministic SSE reperes via Playwright route,
     pin spam, dual-chat lock, and closing the linked window mid-stream.

No personal paths, no secrets. Browser is always closed in a finally block.
"""
from __future__ import annotations

import json
import os
import re
import sys
import tempfile
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from playwright.sync_api import Browser, Page, sync_playwright

FORMA_URL = os.environ.get("FORMA_URL", "http://127.0.0.1:5179").rstrip("/")
SHOTS_DIR = Path(
    os.environ.get("FORMA_CHAOS_SHOTS", os.path.join(tempfile.gettempdir(), "forma-chaos-shots"))
)

INIT_JS = """
(() => {
  try {
    window.sessionStorage.setItem("forma-intro-played", "1");
    window.sessionStorage.setItem("forma-api-prompt-dismissed", "1");
  } catch (e) {}
})();
"""

DARK_INIT_JS = INIT_JS + """
(() => {
  try {
    window.localStorage.setItem("forma-theme", "dark");
  } catch (e) {}
})();
"""

QUOTA_RE = re.compile(
    r"(?:\b429\b|promotion_blocked|free[-_ ]?model|quota|rate[ _-]?limit|used today's free-model requests)",
    re.I,
)

# The app's real storage key is "forma-saved-creations-v1"; the legacy/expected
# key "forma:saved-creations:v1" is also scrubbed if present.
CREATIONS_KEYS = ["forma-saved-creations-v1", "forma:saved-creations:v1"]


class ConsoleTracker:
    """Collects page errors and console errors, ignoring expected quota chatter."""

    def __init__(self, ignore_quota: bool = False, ignore_abort: bool = False) -> None:
        self.ignore_quota = ignore_quota
        self.ignore_abort = ignore_abort
        self.console_errors: List[str] = []
        self.ignored_console_errors: List[str] = []
        self.page_errors: List[str] = []

    def attach(self, page: Page) -> None:
        page.on("console", self._on_console)
        page.on("pageerror", self._on_page_error)

    def _on_page_error(self, error: Any) -> None:
        self.page_errors.append(str(error))

    def _on_console(self, message: Any) -> None:
        if message.type != "error":
            return
        text = message.text or ""
        location = message.location or {}
        url = location.get("url", "") if isinstance(location, dict) else ""
        blob = f"{text} @ {url}" if url else text
        if self.ignore_quota and QUOTA_RE.search(blob):
            self.ignored_console_errors.append(blob[:400])
            return
        if self.ignore_abort and "net::ERR_ABORTED" in blob:
            self.ignored_console_errors.append(blob[:400])
            return
        self.console_errors.append(blob[:600])

    def summary(self) -> Dict[str, Any]:
        return {
            "console_errors": list(self.console_errors),
            "ignored_console_errors": list(self.ignored_console_errors),
            "page_errors": list(self.page_errors),
        }


def wait_home(page: Page, timeout: int = 15000) -> None:
    page.wait_for_selector('[data-testid="space-header"]', state="visible", timeout=timeout)
    page.wait_for_selector('[data-testid="forma-home-canvas"]', state="visible", timeout=timeout)
    # With "forma-intro-played" set, HomeCanvas settles its entrance after ENTER_MS (1300ms).
    page.wait_for_timeout(1500)


def enter_desktop(page: Page, timeout: int = 15000) -> None:
    page.locator('[data-testid="desktop-mode-trigger"]').click()
    page.wait_for_selector('[data-testid="windows-desktop-stage"][data-phase="ready"]', timeout=timeout)
    page.wait_for_selector('[data-testid="desktop-companion-orb"] .trait-hit', state="visible", timeout=8000)
    page.wait_for_function(
        "() => document.querySelector('[data-testid=\"desktop-companion-orb\"]')?.dataset.ready === 'true'",
        timeout=6000,
    )
    page.wait_for_timeout(350)


MEASURE_VIEWPORT_JS = """
() => {
  const vw = window.innerWidth;
  const round = (v) => Math.round(v * 100) / 100;
  const header = document.querySelector('[data-testid="space-header"]');
  const buttons = [];
  if (header) {
    for (const el of header.querySelectorAll('button')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') <= 0.01) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0.5 || r.height <= 0.5) continue;
      const label = el.getAttribute('data-testid') || el.getAttribute('aria-label') || (el.textContent || '').trim().slice(0, 28);
      buttons.push({ label, left: round(r.left), right: round(r.right), width: round(r.width), height: round(r.height) });
    }
  }
  const clipped = buttons.filter((b) => b.left < 0 || b.right > vw + 1);
  const scrollWidth = document.documentElement.scrollWidth;
  return {
    viewport: `${vw}x${window.innerHeight}`,
    innerWidth: vw,
    innerHeight: window.innerHeight,
    scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    overflowX: scrollWidth > vw + 1,
    headerFound: Boolean(header),
    visibleButtons: buttons.length,
    buttons,
    clipped,
    headerFits: Boolean(header) && buttons.length > 0 && clipped.length === 0,
    theme: document.documentElement.dataset.theme || 'light',
  };
}
"""


# ---------------------------------------------------------------------------
# Suite 1 — Multi-Viewport Overflow & TopBar Fit
# ---------------------------------------------------------------------------

def suite_multiviewport_fit(browser: Browser) -> Dict[str, Any]:
    viewports: List[Tuple[int, int]] = [(320, 844), (390, 844), (1280, 800), (1440, 900)]
    results: List[Dict[str, Any]] = []
    screenshots: Dict[str, Any] = {}

    for width, height in viewports:
        context = browser.new_context(
            viewport={"width": width, "height": height},
            permissions=["clipboard-read", "clipboard-write"],
        )
        try:
            context.add_init_script(INIT_JS)
            page = context.new_page()
            tracker = ConsoleTracker(ignore_quota=True)
            tracker.attach(page)
            page.goto(f"{FORMA_URL}/?lang=fr", wait_until="domcontentloaded")
            wait_home(page)

            metrics = page.evaluate(MEASURE_VIEWPORT_JS)
            metrics["console_errors"] = list(tracker.console_errors)
            metrics["ignored_console_errors"] = list(tracker.ignored_console_errors)
            metrics["page_errors"] = list(tracker.page_errors)
            metrics["ok"] = bool(
                not metrics["overflowX"]
                and metrics["headerFits"]
                and not tracker.console_errors
                and not tracker.page_errors
            )

            if (width, height) == (390, 844):
                if metrics.get("theme") != "light":
                    page.evaluate(
                        "() => { document.documentElement.dataset.theme = 'light'; "
                        "document.documentElement.classList.remove('dark'); }"
                    )
                page.wait_for_timeout(300)
                light_path = SHOTS_DIR / "chaos_home_390_light.png"
                page.screenshot(path=str(light_path))
                screenshots["light"] = {"path": str(light_path), "exists": light_path.is_file()}

                page.evaluate(
                    "() => { try { localStorage.setItem('forma-theme', 'dark'); } catch (e) {} }"
                )
                page.reload(wait_until="domcontentloaded")
                wait_home(page)
                page.wait_for_timeout(300)
                dark_metrics = page.evaluate(MEASURE_VIEWPORT_JS)
                dark_path = SHOTS_DIR / "chaos_home_390_dark.png"
                page.screenshot(path=str(dark_path))
                screenshots["dark"] = {
                    "path": str(dark_path),
                    "exists": dark_path.is_file(),
                    "theme": dark_metrics.get("theme"),
                }
                metrics["dark_after_reload"] = {
                    "theme": dark_metrics.get("theme"),
                    "scrollWidth": dark_metrics.get("scrollWidth"),
                    "overflowX": dark_metrics.get("overflowX"),
                    "clipped": dark_metrics.get("clipped"),
                    "headerFits": dark_metrics.get("headerFits"),
                }
                if dark_metrics.get("theme") != "dark" or dark_metrics.get("overflowX") or not dark_metrics.get("headerFits"):
                    metrics["ok"] = False

            results.append(metrics)
        finally:
            context.close()

    ok = all(bool(item.get("ok")) for item in results)
    if "light" in screenshots and not screenshots["light"].get("exists"):
        ok = False
    if "dark" in screenshots and (not screenshots["dark"].get("exists") or screenshots["dark"].get("theme") != "dark"):
        ok = False
    return {"ok": ok, "viewports": results, "screenshots": screenshots}


# ---------------------------------------------------------------------------
# Suite 2 — Home Popover & Theme Spam
# ---------------------------------------------------------------------------

def suite_home_popover_theme_spam(browser: Browser) -> Dict[str, Any]:
    context = browser.new_context(
        viewport={"width": 1280, "height": 800},
        permissions=["clipboard-read", "clipboard-write"],
    )
    try:
        context.add_init_script(INIT_JS)
        page = context.new_page()
        tracker = ConsoleTracker(ignore_quota=False)
        tracker.attach(page)
        page.goto(f"{FORMA_URL}/?lang=fr", wait_until="domcontentloaded")
        wait_home(page)

        git_trigger = page.locator('[data-testid="git-tools-trigger"]')
        more_trigger = page.locator('[data-testid="space-more"]')

        # Rapidly open/close Git tools popover 4x (8 clicks, 25ms apart).
        for _ in range(4):
            git_trigger.click()
            page.wait_for_timeout(25)
            git_trigger.click()
            page.wait_for_timeout(25)
        page.wait_for_timeout(400)
        git_popover_count = page.locator('[data-testid="git-tools-popover"]').count()
        git_expanded = git_trigger.get_attribute("aria-expanded")

        # Rapidly open/close Settings/More popover 4x.
        for _ in range(4):
            more_trigger.click()
            page.wait_for_timeout(25)
            more_trigger.click()
            page.wait_for_timeout(25)
        page.wait_for_timeout(400)
        space_menu_count = page.locator('[data-testid="space-menu"]').count()
        more_expanded = more_trigger.get_attribute("aria-expanded")

        # Toggle Light/Dark 6x via the real Settings menu toggle-theme item.
        theme_sequence: List[str] = []
        theme_expected: List[str] = []
        for index in range(6):
            more_trigger.click()
            toggle = page.locator('[data-testid="toggle-theme"]')
            toggle.wait_for(state="visible", timeout=3000)
            toggle.click()
            expected = "dark" if index % 2 == 0 else "light"
            theme_expected.append(expected)
            page.wait_for_function(
                "(expected) => document.documentElement.dataset.theme === expected",
                arg=expected,
                timeout=3500,
            )
            # Let the View Transition/Aurora wave clean up before the next toggle.
            try:
                page.wait_for_function(
                    "() => !document.documentElement.hasAttribute('data-forma-aurora') "
                    "&& !document.querySelector('.forma-theme-veil')",
                    timeout=3000,
                )
            except Exception:
                pass
            theme_sequence.append(page.evaluate("document.documentElement.dataset.theme || 'light'"))
            page.wait_for_timeout(40)

        page.keyboard.press("Escape")
        page.wait_for_timeout(420)

        git_popover_after_escape = page.locator('[data-testid="git-tools-popover"]').count()
        space_menu_after_escape = page.locator('[data-testid="space-menu"]').count()
        git_expanded_after = git_trigger.get_attribute("aria-expanded")
        more_expanded_after = more_trigger.get_attribute("aria-expanded")

        stuck = git_popover_count != 0 or space_menu_count != 0 or git_popover_after_escape != 0 or space_menu_after_escape != 0
        errors = tracker.summary()
        ok = bool(
            not stuck
            and git_expanded == "false"
            and more_expanded == "false"
            and git_expanded_after == "false"
            and more_expanded_after == "false"
            and theme_sequence == theme_expected
            and theme_sequence[-1] == "light"
            and not errors["console_errors"]
            and not errors["page_errors"]
        )
        return {
            "ok": ok,
            "git_tools_cycles": 4,
            "more_cycles": 4,
            "git_tools_popover_count_after_cycles": git_popover_count,
            "space_menu_count_after_cycles": space_menu_count,
            "git_tools_popover_count_after_escape": git_popover_after_escape,
            "space_menu_count_after_escape": space_menu_after_escape,
            "aria": {
                "git_tools_after_cycles": git_expanded,
                "more_after_cycles": more_expanded,
                "git_tools_after_escape": git_expanded_after,
                "more_after_escape": more_expanded_after,
            },
            "theme_expected": theme_expected,
            "theme_sequence": theme_sequence,
            "errors": errors,
        }
    finally:
        context.close()


# ---------------------------------------------------------------------------
# Suite 3 — Desktop Mode, GitCommitBox Spam & Creations Save/Reopen
# ---------------------------------------------------------------------------

READ_CREATIONS_JS = """
() => {
  const keys = %s;
  const out = {};
  for (const key of keys) {
    try {
      const raw = localStorage.getItem(key);
      let items = [];
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            items = parsed.map((it) => ({
              id: it && typeof it.id === 'string' ? it.id : null,
              title: it && typeof it.title === 'string' ? it.title : null,
              toolId: it && typeof it.toolId === 'string' ? it.toolId : null,
            }));
          }
        } catch (e) {}
      }
      out[key] = { rawLength: raw ? raw.length : 0, items };
    } catch (e) {
      out[key] = { rawLength: 0, items: [], error: String(e) };
    }
  }
  return out;
}
""" % json.dumps(CREATIONS_KEYS)

CLEANUP_CREATIONS_JS = """
(baselineIds) => {
  const keys = %s;
  const baseline = new Set(baselineIds || []);
  const result = {};
  for (const key of keys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) { result[key] = 'absent'; continue; }
      let parsed;
      try { parsed = JSON.parse(raw); } catch (e) { localStorage.removeItem(key); result[key] = 'invalid-json-cleared'; continue; }
      if (!Array.isArray(parsed)) { localStorage.removeItem(key); result[key] = 'non-array-cleared'; continue; }
      const kept = parsed.filter((it) => !(it && typeof it.id === 'string' && !baseline.has(it.id)));
      if (kept.length === 0) { localStorage.removeItem(key); result[key] = `removed ${parsed.length}, key cleared`; }
      else { localStorage.setItem(key, JSON.stringify(kept)); result[key] = `removed ${parsed.length - kept.length}, kept ${kept.length}`; }
    } catch (e) {
      result[key] = 'error: ' + String(e);
    }
  }
  return result;
}
""" % json.dumps(CREATIONS_KEYS)


def _measure_git_height(page: Page) -> Dict[str, Any]:
    data = page.evaluate(
        """() => {
          const frame = document.querySelector('.outil-frame[data-outil-id="git-commit"]');
          const card = document.querySelector('[data-testid="outil-git-commit"]');
          if (!frame || !card) return null;
          const fr = frame.getBoundingClientRect();
          const cr = card.getBoundingClientRect();
          const round = (v) => Math.round(v * 100) / 100;
          return {
            outer: round(fr.height),
            card: round(cr.height),
            width: round(fr.width),
            left: round(fr.left),
            top: round(fr.top),
          };
        }"""
    )
    if data is None:
        raise RuntimeError("GitCommitBox frame/card not found while measuring height")
    return data


def suite_desktop_git_spam(browser: Browser) -> Dict[str, Any]:
    context = browser.new_context(
        viewport={"width": 1280, "height": 800},
        permissions=["clipboard-read", "clipboard-write"],
    )
    context.add_init_script(INIT_JS)
    page = context.new_page()
    tracker = ConsoleTracker(ignore_quota=True)
    tracker.attach(page)

    baseline_ids: List[str] = []
    cleanup: Dict[str, Any] = {}
    result: Dict[str, Any] = {"ok": False}
    try:
        page.goto(f"{FORMA_URL}/?lang=fr", wait_until="domcontentloaded")
        wait_home(page)

        baseline = page.evaluate(READ_CREATIONS_JS)
        baseline_ids = sorted(
            {
                item.get("id")
                for entry in baseline.values()
                for item in entry.get("items", [])
                if item.get("id")
            }
        )
        result["baseline_saved_creations"] = baseline

        enter_desktop(page)

        # Spam open/close Creations folder 2x cleanly.
        folder_cycles: List[Dict[str, Any]] = []
        for cycle in range(2):
            page.locator('[data-testid="desktop-icon-creations"]').dblclick()
            modal = page.locator('[data-testid="saved-folder-modal"]')
            modal.wait_for(state="visible", timeout=4000)
            page.wait_for_timeout(140)
            page.locator('[data-testid="saved-folder-close"]').click()
            page.wait_for_function(
                "() => !document.querySelector('[data-testid=\"saved-folder-modal\"]')",
                timeout=3500,
            )
            folder_cycles.append({"cycle": cycle + 1, "closed_cleanly": True})
        modal_stuck_after_cycles = page.locator('[data-testid="saved-folder-modal"]').count()
        result["creations_folder_cycles"] = folder_cycles
        result["creations_modal_after_cycles"] = modal_stuck_after_cycles

        # Open Trait chat, ask for the Git commit box.
        page.locator('[data-testid="desktop-companion-orb"] .trait-hit').click(force=True)
        chat_input = page.locator(".wd-desktop-chat-slot textarea")
        chat_input.wait_for(state="visible", timeout=4000)
        chat_input.fill("boîte à commit git")
        chat_input.press("Enter")

        page.wait_for_selector('[data-testid="outil-git-commit"]', state="visible", timeout=25000)
        page.wait_for_function(
            "() => document.querySelector('.outil-frame[data-outil-id=\"git-commit\"]')?.getAttribute('data-draw-state') === 'drawn'",
            timeout=15000,
        )
        page.wait_for_function(
            "() => document.querySelectorAll('[data-testid=\"outil-git-commit\"] .gcm-file').length > 0",
            timeout=10000,
        )
        page.wait_for_timeout(900)

        gcm_count = page.locator('[data-testid="outil-git-commit"] .gcm-file').count()
        staged_before = page.locator('[data-testid="outil-git-commit"] .gcm-tray.is-staged .gcm-file').count()
        result["gcm_file_count"] = gcm_count
        result["staged_before_spam"] = staged_before

        # Install a rAF height sampler on the outer .outil-frame.
        page.evaluate(
            """() => {
              window.__chaosHeights = [];
              window.__chaosHeightStop = false;
              const frame = document.querySelector('.outil-frame[data-outil-id="git-commit"]');
              const tick = () => {
                if (window.__chaosHeightStop || !frame || !frame.isConnected) return;
                window.__chaosHeights.push(frame.getBoundingClientRect().height);
                window.requestAnimationFrame(tick);
              };
              window.requestAnimationFrame(tick);
            }"""
        )

        h0 = _measure_git_height(page)
        spam_started = time.perf_counter()
        name_clicks = 0
        move_clicks = 0
        for _ in range(6):
            page.locator('[data-testid="outil-git-commit"] .gcm-name').first.click(force=True, timeout=2500)
            name_clicks += 1
        for _ in range(4):
            page.locator('[data-testid="outil-git-commit"] .gcm-move').first.click(force=True, timeout=2500)
            move_clicks += 1
        h_immediate = _measure_git_height(page)
        page.wait_for_timeout(400)
        spam_ms = round((time.perf_counter() - spam_started) * 1000.0, 1)
        h_after = _measure_git_height(page)

        samples = page.evaluate(
            """() => {
              window.__chaosHeightStop = true;
              const s = window.__chaosHeights || [];
              return {
                count: s.length,
                min: s.length ? Math.min(...s) : null,
                max: s.length ? Math.max(...s) : null,
              };
            }"""
        )
        staged_after = page.locator('[data-testid="outil-git-commit"] .gcm-tray.is-staged .gcm-file').count()
        open_drawers = page.locator('[data-testid="outil-git-commit"] .gcm-file[data-open="true"]').count()
        delta_after = round(abs(h_after["outer"] - h0["outer"]), 3)
        delta_immediate = round(abs(h_immediate["outer"] - h0["outer"]), 3)
        height_ok = bool(delta_after <= 1.0 and delta_immediate <= 1.0)

        result["git_spam"] = {
            "name_clicks": name_clicks,
            "move_clicks": move_clicks,
            "spam_duration_ms": spam_ms,
            "h0": h0,
            "h_immediate": h_immediate,
            "h_after": h_after,
            "delta_after": delta_after,
            "delta_immediate": delta_immediate,
            "sampler": samples,
            "staged_after_spam": staged_after,
            "open_drawers_after_spam": open_drawers,
            "height_ok": height_ok,
        }

        # Right-click the outer frame -> Sauvegarder -> toast without Ouvrir button.
        frame_locator = page.locator('.outil-frame[data-outil-id="git-commit"]')
        frame_locator.click(button="right")
        ctx_menu = page.locator(".outil-ctx-menu")
        ctx_menu.wait_for(state="visible", timeout=3000)
        save_item = ctx_menu.locator('[data-testid="outil-ctx-save"]')
        if save_item.count() == 0:
            save_item = ctx_menu.get_by_role("menuitem", name="Sauvegarder")
        save_item.click()

        toast = page.locator('[data-testid="forma-toast"]')
        toast.wait_for(state="visible", timeout=5000)
        page.wait_for_timeout(150)
        toast_text = toast.inner_text()
        toast_button_texts = toast.locator("button").all_inner_texts()
        toast_button_labels = [
            toast.locator("button").nth(i).get_attribute("aria-label") or ""
            for i in range(toast.locator("button").count())
        ]
        toast_action_count = toast.locator('[data-testid="forma-toast-action"]').count()
        combined_toast = " | ".join([toast_text] + toast_button_texts + toast_button_labels).lower()
        toast_ok = bool(toast_text.strip() and "ouvrir" not in combined_toast and toast_action_count == 0)

        saved_after_save = page.evaluate(READ_CREATIONS_JS)
        baseline_set = set(baseline_ids)
        created_items: List[Dict[str, Any]] = []
        seen_ids = set()
        for entry in saved_after_save.values():
            for item in entry.get("items", []):
                item_id = item.get("id")
                if item_id and item_id not in baseline_set and item_id not in seen_ids:
                    seen_ids.add(item_id)
                    created_items.append(item)
        result["save"] = {
            "toast_text": toast_text,
            "toast_button_texts": toast_button_texts,
            "toast_button_labels": toast_button_labels,
            "toast_action_count": toast_action_count,
            "toast_ok": toast_ok,
            "saved_after_save": saved_after_save,
            "created_items": created_items,
        }

        # Capture light desktop screenshot with the saved creation and toast.
        page.wait_for_timeout(200)
        desktop_shot = SHOTS_DIR / "chaos_desktop_1280_light.png"
        page.screenshot(path=str(desktop_shot))
        result["desktop_screenshot"] = {
            "path": str(desktop_shot),
            "exists": desktop_shot.is_file(),
            "theme": page.evaluate("document.documentElement.dataset.theme || 'light'"),
        }

        # Reopen the saved creation from the Creations folder.
        reopen: Dict[str, Any] = {"ok": False}
        try:
            page.locator('[data-testid="desktop-icon-creations"]').dblclick()
            page.locator('[data-testid="saved-folder-modal"]').wait_for(state="visible", timeout=4000)
            grid = page.locator('[data-testid="saved-folder-grid"]')
            grid.wait_for(state="visible", timeout=3500)
            open_cards = page.locator('[data-testid^="creation-card-open-"]')
            card_count = open_cards.count()
            reopen["card_count"] = card_count
            if card_count > 0:
                open_cards.first.click()
                page.wait_for_function(
                    "() => !document.querySelector('[data-testid=\"saved-folder-modal\"]')",
                    timeout=3500,
                )
                page.wait_for_selector('[data-testid="outil-git-commit"]', state="visible", timeout=10000)
                page.wait_for_function(
                    "() => document.querySelector('.outil-frame[data-outil-id=\"git-commit\"]')?.getAttribute('data-restored') === 'true'",
                    timeout=6000,
                )
                page.wait_for_function(
                    "() => document.querySelectorAll('[data-testid=\"outil-git-commit\"] .gcm-file').length > 0",
                    timeout=6000,
                )
                reopen = {
                    "ok": True,
                    "card_count": card_count,
                    "restored": True,
                    "restored_gcm_files": page.locator('[data-testid="outil-git-commit"] .gcm-file').count(),
                }
        except Exception as exc:  # noqa: BLE001
            reopen["error"] = f"{type(exc).__name__}: {exc}"
        result["reopen"] = reopen

        errors = tracker.summary()
        result["errors"] = errors
        result["ok"] = bool(
            len(folder_cycles) == 2
            and modal_stuck_after_cycles == 0
            and gcm_count > 0
            and height_ok
            and name_clicks == 6
            and move_clicks == 4
            and open_drawers == 0
            and staged_after != staged_before
            and toast_ok
            and bool(created_items)
            and reopen.get("ok")
            and result["desktop_screenshot"]["exists"]
            and not errors["console_errors"]
            and not errors["page_errors"]
        )
    finally:
        # Always scrub the test-created saved creation(s) from localStorage.
        try:
            if not page.is_closed():
                cleanup = page.evaluate(CLEANUP_CREATIONS_JS, baseline_ids)
        except Exception as exc:  # noqa: BLE001
            cleanup = {"error": f"{type(exc).__name__}: {exc}"}
        result["cleanup"] = cleanup
        try:
            context.close()
        except Exception:
            pass

    return result


# ---------------------------------------------------------------------------
# Suite 4 — Linked-Window Chaos, Dual-Chat Lock & Mid-Stream Close
# ---------------------------------------------------------------------------

FIRST_STREAM_CHUNKS: List[Tuple[float, str]] = [
    (0.0, "VERDICT|ok|3 repères\n"),
    (0.03, "MARK|b1|point|info|Dossier maison|Tes fichiers sont rangés ici.|||\n"),
    (0.03, "MARK|b2|chiffre|ok|Quatre raccourcis|Les dossiers du bureau.|4||\n"),
    (0.03, "MARK|b3|faire|warn|Téléchargements|Un coup d'œil rapide.|||\n"),
]

SECOND_STREAM_CHUNKS: List[str] = [
    "VERDICT|ok|Réponse\n",
    "MARK|b1|reponse|info|Résumé du dossier|Voici ce que contient ton dossier.|||\n",
]


class _MockLiveState:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.calls = 0
        self.requests: List[Dict[str, Any]] = []
        self.aborted = 0


class _QuietLiveServer(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request: Any, client_address: Any) -> None:
        exc = sys.exc_info()[1]
        if isinstance(exc, (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError)):
            return
        super().handle_error(request, client_address)


def _make_mock_handler(state: _MockLiveState) -> type:
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt: str, *args: Any) -> None:
            return

        def _write_frame(self, event: str, payload: Dict[str, Any]) -> None:
            frame = f"event: {event}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
            self.wfile.write(frame.encode("utf-8"))
            self.wfile.flush()

        def _send_delta(self, delta: str) -> None:
            self._write_frame("delta", {"delta": delta})

        def _send_done(self) -> None:
            self._write_frame("done", {"ok": True})

        def do_POST(self) -> None:
            try:
                length = int(self.headers.get("Content-Length", "0") or 0)
                if length > 0:
                    self.rfile.read(length)
                with state.lock:
                    state.calls += 1
                    call = state.calls
                    state.requests.append(
                        {"call": call, "path": self.path, "at": round(time.monotonic(), 3)}
                    )
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream; charset=utf-8")
                self.send_header("Cache-Control", "no-cache, no-transform")
                self.send_header("X-Accel-Buffering", "no")
                self.send_header("Connection", "close")
                self.end_headers()
                self.close_connection = True

                if call == 1:
                    for delay, chunk in FIRST_STREAM_CHUNKS:
                        if delay:
                            time.sleep(delay)
                        self._send_delta(chunk)
                    self._send_done()
                else:
                    # Slow second reply: remains in-flight for 1.0s while the UI is closed mid-stream.
                    time.sleep(1.0)
                    for chunk in SECOND_STREAM_CHUNKS:
                        self._send_delta(chunk)
                        time.sleep(0.03)
                    self._send_done()
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                with state.lock:
                    state.aborted += 1
            except OSError:
                with state.lock:
                    state.aborted += 1

        def finish(self) -> None:
            try:
                super().finish()
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
                pass

    return Handler


def _start_mock_live(state: _MockLiveState) -> Tuple[ThreadingHTTPServer, threading.Thread, str]:
    server = _QuietLiveServer(("127.0.0.1", 0), _make_mock_handler(state))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, thread, f"http://127.0.0.1:{server.server_port}/api/live"


def _drag_trait_onto_window_bar(page: Page) -> Dict[str, Any]:
    hit = page.locator('[data-testid="desktop-companion-orb"] .trait-hit')
    hit_bb = hit.bounding_box()
    if not hit_bb:
        raise RuntimeError("Trait .trait-hit has no bounding box")
    win = page.locator('[data-link-window="explorer"]')
    win.wait_for(state="visible", timeout=5000)
    win_bb = win.bounding_box()
    if not win_bb:
        raise RuntimeError("Explorer window has no bounding box")

    start_x = hit_bb["x"] + hit_bb["width"] / 2.0
    start_y = hit_bb["y"] + hit_bb["height"] / 2.0
    # Aim inside the top bar strip, within the link controller's top-edge reach (<= 34px below top).
    target_x = win_bb["x"] + win_bb["width"] * 0.45
    target_y = win_bb["y"] + 18.0

    page.mouse.move(start_x, start_y)
    page.mouse.down()
    page.mouse.move(start_x + 8.0, start_y - 5.0, steps=3)
    page.wait_for_timeout(40)
    steps = 10
    for index in range(1, steps + 1):
        nx = start_x + (target_x - start_x) * (index / steps)
        ny = start_y + (target_y - start_y) * (index / steps)
        page.mouse.move(nx, ny)
        page.wait_for_timeout(14)
    page.wait_for_timeout(200)
    dragging_flag = page.evaluate(
        """() => ({
          draggingCompanion: document.querySelector('.wd-desktop-companion-bounds')?.dataset.draggingCompanion || '',
          linkState: document.querySelector('[data-link-window="explorer"]')?.dataset.linkState || '',
          linkActive: document.documentElement.dataset.linkActive || '',
        })"""
    )
    page.mouse.up()
    return {
        "start": [round(start_x, 1), round(start_y, 1)],
        "target": [round(target_x, 1), round(target_y, 1)],
        "window_box": {k: round(v, 1) for k, v in win_bb.items()},
        "before_release": dragging_flag,
    }


def _linked_dom_state(page: Page) -> Dict[str, Any]:
    return page.evaluate(
        """() => {
          const q = (sel) => document.querySelectorAll(sel).length;
          const slot = document.querySelector('[data-testid="desktop-companion-chat"]');
          const ta = document.querySelector('[data-testid="desktop-companion-chat"] textarea');
          const visible = (el) => {
            if (!el) return false;
            const cs = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            return cs.display !== 'none' && cs.visibility !== 'hidden'
              && Number(cs.opacity || '1') > 0.01 && r.width > 0.5 && r.height > 0.5;
          };
          const active = document.activeElement;
          return {
            pins: q('.rp-pin'),
            marks: q('.rp-mark'),
            dock: q('.rp-dock'),
            card: q('.rp-card'),
            linkActive: document.documentElement.dataset.linkActive || '',
            chatSlotPresent: Boolean(slot),
            chatTextareaPresent: Boolean(ta),
            chatTextareaVisible: visible(ta),
            activeInDock: Boolean(active && active.closest && active.closest('.rp-dock')),
            rpStatus: document.querySelector('.rp')?.getAttribute('data-status') || null,
            selectedPins: q('.rp-pin[aria-pressed="true"]'),
          };
        }"""
    )


def suite_linked_window_chaos(browser: Browser) -> Dict[str, Any]:
    state = _MockLiveState()
    mock_server, mock_thread, mock_url = _start_mock_live(state)
    context = browser.new_context(
        viewport={"width": 1280, "height": 800},
        permissions=["clipboard-read", "clipboard-write"],
    )
    result: Dict[str, Any] = {"ok": False}
    try:
        context.add_init_script(DARK_INIT_JS)
        page = context.new_page()
        tracker = ConsoleTracker(ignore_quota=True)
        tracker.attach(page)

        route_hits = {"count": 0}
        expected_suffix = mock_url

        def route_live(route: Any) -> None:
            if route.request.method == "POST":
                route_hits["count"] += 1
                route.continue_(url=expected_suffix)
            else:
                route.continue_()

        page.route("**/api/live", route_live)
        page.goto(f"{FORMA_URL}/?theme=dark&lang=fr", wait_until="domcontentloaded")
        wait_home(page)
        initial_theme = page.evaluate("document.documentElement.dataset.theme || 'light'")
        if initial_theme != "dark":
            raise AssertionError(f"Expected dark theme in suite 4, got {initial_theme!r}")

        enter_desktop(page)

        # Open Explorer, let its entrance settle, then drag Trait onto its top bar.
        page.locator('[data-testid="desktop-icon-explorer"]').dblclick()
        page.locator('[data-link-window="explorer"]').wait_for(state="visible", timeout=5000)
        page.wait_for_timeout(450)
        drag_info = _drag_trait_onto_window_bar(page)
        page.locator(".rp-dock").wait_for(state="visible", timeout=5000)

        # Pins are populated by the first deterministic 3-mark SSE stream. Current
        # useReperes only asks on demand (no auto-glance on link), so if the first
        # stream is not auto-triggered, ask once from the dock to pull the 3 pins.
        pins_trigger = "auto-glance"
        try:
            page.wait_for_function(
                "() => document.querySelectorAll('.rp-pin').length === 3",
                timeout=1200,
            )
        except Exception:
            pins_trigger = "dock-question"
            dock_input = page.locator(".rp-dock input")
            dock_input.wait_for(state="visible", timeout=3000)
            dock_input.fill("Montre-moi ce dossier")
            dock_input.press("Enter")
            page.wait_for_function(
                "() => document.querySelectorAll('.rp-pin').length === 3",
                timeout=8000,
            )
        pins_initial = page.locator(".rp-pin").count()
        # Let the spring pin entrance settle before stress-clicking and capturing.
        page.wait_for_timeout(450)

        # Spam-click pins 1, 2, 3 (6 clicks) rapidly.
        pin_sequence: List[int] = []
        for index in range(6):
            pin_index = index % 3
            page.locator(".rp-pin").nth(pin_index).click(force=True, timeout=2500)
            pin_sequence.append(pin_index)
            page.wait_for_timeout(20)
        pins_after_spam = page.locator(".rp-pin").count()
        selected_pin_index = page.evaluate(
            """() => {
              const pins = Array.from(document.querySelectorAll('.rp-pin'));
              return pins.findIndex((p) => p.getAttribute('aria-pressed') === 'true');
            }"""
        )

        # Click Trait while linked -> standalone chat must stay hidden (zero dual-chat).
        page.locator('[data-testid="desktop-companion-orb"] .trait-hit').click(force=True)
        page.wait_for_timeout(220)
        dual_chat_state = _linked_dom_state(page)

        # Capture dark desktop screenshot before asking the slow question.
        page.wait_for_timeout(180)
        dark_shot = SHOTS_DIR / "chaos_desktop_1280_dark.png"
        page.screenshot(path=str(dark_shot))
        dark_theme_at_shot = page.evaluate("document.documentElement.dataset.theme || 'light'")

        # Ask a second question (slow 1.0s SSE reply), wait 100ms, then close Explorer mid-stream.
        dock_input = page.locator(".rp-dock input")
        dock_input.wait_for(state="visible", timeout=3000)
        dock_input.fill("Résume ce dossier")
        dock_input.press("Enter")
        page.wait_for_timeout(100)
        mid_stream_before_close = _linked_dom_state(page)
        close_button = page.locator('[data-link-window="explorer"] .wd-cap-close')
        close_button.click(timeout=3000)

        page.wait_for_timeout(100)
        after_close_100ms = _linked_dom_state(page)
        page.wait_for_timeout(1200)
        after_close_1200ms = _linked_dom_state(page)

        errors = tracker.summary()
        with state.lock:
            mock_summary = {
                "calls": state.calls,
                "requests": list(state.requests),
                "aborted_handlers": state.aborted,
            }

        def clean_state(st: Dict[str, Any]) -> bool:
            return bool(
                st["pins"] == 0
                and st["marks"] == 0
                and st["dock"] == 0
                and st["card"] == 0
                and st["linkActive"] == ""
            )

        ok_100 = clean_state(after_close_100ms)
        ok_1200 = clean_state(after_close_1200ms)
        dual_chat_ok = bool(
            dual_chat_state["linkActive"] == "true"
            and not dual_chat_state["chatTextareaVisible"]
        )

        result.update(
            {
                "ok": bool(
                    initial_theme == "dark"
                    and pins_initial == 3
                    and pins_after_spam == 3
                    and selected_pin_index == 2
                    and dual_chat_ok
                    and mid_stream_before_close["rpStatus"] == "thinking"
                    and ok_100
                    and ok_1200
                    and dark_shot.is_file()
                    and dark_theme_at_shot == "dark"
                    and not errors["console_errors"]
                    and not errors["page_errors"]
                ),
                "initial_theme": initial_theme,
                "drag": drag_info,
                "pins_trigger": pins_trigger,
                "pins_initial": pins_initial,
                "pin_click_sequence": pin_sequence,
                "pins_after_spam": pins_after_spam,
                "selected_pin_index_after_spam": selected_pin_index,
                "dual_chat": dual_chat_ok,
                "dual_chat_state": dual_chat_state,
                "mid_stream_before_close": mid_stream_before_close,
                "after_close_100ms": after_close_100ms,
                "after_close_1200ms": after_close_1200ms,
                "after_close_100ms_clean": ok_100,
                "after_close_1200ms_clean": ok_1200,
                "dark_screenshot": {
                    "path": str(dark_shot),
                    "exists": dark_shot.is_file(),
                    "theme": dark_theme_at_shot,
                },
                "route_hits": route_hits["count"],
                "mock_live": mock_summary,
                "errors": errors,
            }
        )
    finally:
        try:
            context.close()
        except Exception:
            pass
        try:
            mock_server.shutdown()
            mock_server.server_close()
        except Exception:
            pass
        try:
            mock_thread.join(timeout=2)
        except Exception:
            pass
    return result


# ---------------------------------------------------------------------------
# Entrypoint
# ---------------------------------------------------------------------------

SUITE_KEYS = [
    "suite1_multiviewport_fit",
    "suite2_home_popover_theme_spam",
    "suite3_desktop_git_spam",
    "suite4_linked_window_chaos",
]


def main() -> int:
    SHOTS_DIR.mkdir(parents=True, exist_ok=True)
    report: Dict[str, Any] = {
        "url": FORMA_URL,
        "shots_dir": str(SHOTS_DIR),
    }
    suites: List[Tuple[str, Callable[[Browser], Dict[str, Any]]]] = [
        ("suite1_multiviewport_fit", suite_multiviewport_fit),
        ("suite2_home_popover_theme_spam", suite_home_popover_theme_spam),
        ("suite3_desktop_git_spam", suite_desktop_git_spam),
        ("suite4_linked_window_chaos", suite_linked_window_chaos),
    ]

    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True)
        try:
            for name, fn in suites:
                try:
                    report[name] = fn(browser)
                except Exception as exc:  # noqa: BLE001
                    report[name] = {
                        "ok": False,
                        "error": f"{type(exc).__name__}: {exc}",
                        "traceback": traceback.format_exc()[-2500:],
                    }
        finally:
            try:
                browser.close()
            except Exception:
                pass

    overall = all(bool(report.get(key, {}).get("ok")) for key in SUITE_KEYS)
    report["ok"] = overall
    print("CHAOS_REPORT: " + json.dumps(report, ensure_ascii=False))
    if overall:
        print("CHAOS_SPAM_PASS")
        return 0
    print("CHAOS_SPAM_FAIL")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
